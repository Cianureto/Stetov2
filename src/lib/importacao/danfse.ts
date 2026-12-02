// Leitura do PDF da DANFSe (Documento Auxiliar da NFS-e do emissor nacional, layout v2.0). O layout é o mesmo em
// todos os municípios: cada valor fica logo abaixo do seu rótulo, na mesma coluna. A extração do texto (pdf.js) fica
// em `pdf.ts`; aqui só a interpretação, para dar para testar sem PDF.
import { somenteDigitos } from "@/lib/mascaras";
import {
  bancoNoTexto, competencia, contribuicoesRetidas, emailDaNota, limparNome, monetario, montarEndereco, telefoneDaNota, nomeDoMedicoNoArquivo, nomeDoMedicoNoTexto, pareceEmpresa,
  repartirContribuicoes, type Contribuicao, type NotaXml,
} from "@/lib/importacao/nfse";

/** Pedaço de texto do PDF com a posição (x da esquerda, y de baixo para cima, como no PDF). */
export type ItemTexto = { texto: string; x: number; y: number };

const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

export function pareceDanfse(itens: ItemTexto[]) {
  const t = itens.map((i) => normalizar(i.texto));
  return t.some((x) => x.includes("DANFSE")) || (t.includes("CHAVE DE ACESSO DA NFS-E") && t.includes("TOMADOR / ADQUIRENTE"));
}

export function lerDanfse(itens: ItemTexto[], nomeArquivo = ""): NotaXml {
  if (!itens.length) throw new Error("PDF sem texto (parece escaneado). Use o PDF original da nota ou o XML.");
  if (!pareceDanfse(itens)) throw new Error("Este PDF não é uma DANFSe (nota do emissor nacional). Use o XML da nota.");

  const rotulos = itens.map((i) => ({ ...i, chave: normalizar(i.texto) }));
  const yDe = (rotulo: string) => rotulos.find((i) => i.chave === normalizar(rotulo))?.y;

  /** Valor logo abaixo do rótulo (mesma coluna, até ~12 pontos abaixo); `entre` limita a seção (y de cima e de baixo). */
  function valor(rotulo: string, entre?: [number | undefined, number | undefined]): string {
    const alvo = normalizar(rotulo);
    const [topo, fundo] = entre ?? [undefined, undefined];
    const r = rotulos.find((i) => i.chave === alvo && (topo === undefined || i.y <= topo + 1) && (fundo === undefined || i.y > fundo));
    if (!r) return "";
    const abaixo = itens
      .filter((i) => Math.abs(i.x - r.x) <= 3 && i.y < r.y - 2 && i.y >= r.y - 12)
      .sort((a, b) => b.y - a.y)[0];
    const t = abaixo?.texto.trim() ?? "";
    return t === "-" ? "" : t;
  }

  // Seções (de cima para baixo): prestador → tomador → serviço → tributação municipal.
  const yPrestador = yDe("PRESTADOR / FORNECEDOR");
  const yTomador = yDe("TOMADOR / ADQUIRENTE");
  const yServico = yDe("SERVIÇO PRESTADO");
  const yDescricao = yDe("Descrição do Serviço");
  const yIssqn = yDe("TRIBUTAÇÃO MUNICIPAL (ISSQN)");

  const docPrestador = somenteDigitos(valor("CNPJ / CPF / NIF", [yPrestador, yTomador]));
  const nomePrestador = limparNome(valor("Nome / Nome Empresarial", [yPrestador, yTomador]));
  const docTomador = somenteDigitos(valor("CNPJ / CPF / NIF", [yTomador, yServico]));
  const nomeTomador = valor("Nome / Nome Empresarial", [yTomador, yServico]);
  // Contato do tomador: "Município / Sigla UF" = "Barueri / SP"; "Código IBGE / CEP" = "35.05708 / 06.404-301".
  const secaoTomador: [number | undefined, number | undefined] = [yTomador, yServico];
  const [municipioTomador, ufTomador] = valor("Município / Sigla UF", secaoTomador).split("/").map((t) => t.trim());
  const cepTomador = valor("Código IBGE / CEP", secaoTomador).split("/")[1] ?? "";

  // Descrição do serviço: as linhas entre o rótulo e a tributação municipal (pode quebrar em várias).
  const descricao =
    yDescricao === undefined
      ? ""
      : itens
          .filter((i) => i.y < yDescricao - 2 && (yIssqn === undefined || i.y > yIssqn + 1) && i.x < 40)
          .sort((a, b) => b.y - a.y || a.x - b.x)
          .map((i) => i.texto.trim())
          .join(" ");

  const valorServico = monetario(valor("VALOR DA OPERAÇÃO / SERVIÇO"));
  const base = monetario(valor("BC ISSQN")) || valorServico;
  const valorNf = base || monetario(valor("VALOR LÍQUIDO DA NFS-e"));
  const pct = (v: number) => (v && base ? Number(((v / base) * 100).toFixed(4)) : 0);

  // ISS: mesma regra do XML (retido → 0; não retido → a alíquota aplicada).
  const retencaoIss = normalizar(valor("Retenção do ISSQN"));
  const issRetido = retencaoIss.includes("RETIDO") && !retencaoIss.includes("NAO");
  const aliquotaIss = monetario(valor("Alíquota Aplicada").replace("%", ""));

  // Contribuições sociais retidas vêm somadas; a descrição começa com o código de quais são (ex.: "3 - PIS/COFINS/CSLL
  // Retidos", o mesmo tpRetPisCofins do XML). Sem código, vale o que estiver escrito como retido.
  const totalCsrf = monetario(valor("Contribuições Sociais - Retidas"));
  const descContrib = normalizar(valor("Descrição Contrib. Sociais - Retidas"));
  const porTexto = (["pis", "cofins", "csll"] as Contribuicao[]).filter((k) => descContrib.split(/RETID/)[0].includes(k.toUpperCase()));
  const quais = contribuicoesRetidas(descContrib.match(/^(\d)\b/)?.[1]) ?? (porTexto.length ? porTexto : (["pis", "cofins", "csll"] as Contribuicao[]));
  const contrib = repartirContribuicoes(totalCsrf, quais);
  const parte = (k: Contribuicao) => pct(contrib[k]);

  const situacaoTxt = normalizar(valor("SITUAÇÃO DA NFS-e"));
  const doTexto = bancoNoTexto(descricao);
  const prestadorNome =
    nomeDoMedicoNoTexto(descricao, false) || (docPrestador.length === 11 && !pareceEmpresa(nomePrestador) ? nomePrestador : "") || nomeDoMedicoNoArquivo(nomeArquivo);

  return {
    nomeArquivo,
    numeroNfs: valor("NÚMERO DA NFS-e"),
    competencia: competencia(valor("COMPETÊNCIA DA NFS-e")),
    clienteNome: nomeTomador,
    clienteDocumento: docTomador,
    clienteEmail: emailDaNota(valor("E-mail", secaoTomador)),
    clienteTelefone: telefoneDaNota(valor("Telefone", secaoTomador)),
    clienteEndereco: montarEndereco({ logradouro: valor("Endereço", secaoTomador), municipio: municipioTomador, uf: ufTomador, cep: cepTomador }),
    prestadorNome,
    prestadorCpf: docPrestador.length === 11 ? docPrestador : "",
    empresaContabilNome: nomePrestador,
    empresaContabilCnpj: docPrestador.length === 14 ? docPrestador : "",
    valorNf,
    aliquotas: {
      pis: parte("pis"),
      cofins: parte("cofins"),
      csll: parte("csll"),
      ir: pct(monetario(valor("IRRF"))),
      iss: issRetido ? 0 : aliquotaIss,
    },
    situacao: situacaoTxt.includes("CANCELAD") ? "cancelado" : "pendente",
    banco: doTexto.banco ?? "",
    agencia: doTexto.agencia ?? "",
    conta: doTexto.conta ?? "",
    chavePix: doTexto.chavePix ?? "",
  };
}
