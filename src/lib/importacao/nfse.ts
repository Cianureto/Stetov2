// Leitura de NFSe em XML: padrão nacional (emissor nacional) e Ginfes/ABRASF e variantes, estas portadas do app antigo sem mudar as heurísticas:
// ignora namespaces, aceita tags alternativas, tira o nome do médico e os dados bancários da discriminação.
import { formatarDocumento } from "@/lib/format";
import { emailValido, formatarCep, formatarTelefone, somenteDigitos } from "@/lib/mascaras";

const nomeTag = (el: Element) => (el.localName || el.tagName || "").toLowerCase();

function textoTag(doc: Document, ...tags: string[]): string | null {
  const quero = tags.map((t) => t.toLowerCase());
  for (const el of Array.from(doc.getElementsByTagName("*"))) {
    if (!quero.includes(nomeTag(el))) continue;
    const t = el.textContent?.trim();
    if (t) return t;
  }
  return null;
}

/** Primeira tag (entre `tags`) que tenha algum ancestral em `pais`. */
function textoDentro(doc: Document, pais: string[], tags: string[], transformar = (t: string) => t): string | null {
  const ps = pais.map((p) => p.toLowerCase());
  const quero = tags.map((t) => t.toLowerCase());
  for (const el of Array.from(doc.getElementsByTagName("*"))) {
    if (!quero.includes(nomeTag(el))) continue;
    const t = transformar(el.textContent?.trim() ?? "");
    if (!t) continue;
    for (let p = el.parentElement; p; p = p.parentElement) if (ps.includes(nomeTag(p))) return t;
  }
  return null;
}

export function monetario(v: string | null): number {
  if (!v) return 0;
  const s = v.replace(/[^\d,.]/g, "");
  if (!s) return 0;
  return (s.includes(",") ? parseFloat(s.replace(/\./g, "").replace(",", ".")) : parseFloat(s)) || 0;
}

/** Competência → AAAA-MM-01. */
export function competencia(v: string | null): string {
  const s = (v ?? "").trim();
  let m = /^(\d{4})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-01`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-01`;
  m = /^(\d{2})\/(\d{4})$/.exec(s);
  if (m) return `${m[2]}-${m[1]}-01`;
  return "";
}

export const limparNome = (v: string | null | undefined) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .replace(/\b(CPF|CNPJ|CRM|UF)\b[:\s-]*/gi, "")
    .replace(/\b\d{2,}[A-Z/-]*\b/g, "")
    .trim()
    .replace(/[-,:;]+$/, "")
    .trim();

export const pareceEmpresa = (v: string) => {
  const t = limparNome(v).toUpperCase();
  return !!t && [" LTDA", " EIRELI", " S/A", " SA ", " SERVICOS", " CLINICA", " HOSPITAL", " CONSULTORIA", " EMPRESA", " SOCIEDADE", " ASSOCIADOS", " CENTRO MEDICO"].some((x) => t.includes(x));
};

const asciiMaiusculo = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** `primeiraLinha`: sem padrão reconhecido, usa a primeira linha do texto (serve na discriminação curta do XML; não na DANFSe). */
export function nomeDoMedicoNoTexto(texto: string | null, primeiraLinha = true): string {
  if (!texto?.trim()) return "";
  const ascii = asciiMaiusculo(texto);
  // O nome termina antes de "CRM", "CPF", "DATA"... mesmo com um separador no meio ("DRA. FULANA / CRM: 123").
  const fim = "(?=\\s*[/,;|-]?\\s+(?:DADOS|BANCARIOS|CPF|CRM|BANCO|PIX|AGENCIA|CONTA|DATA)\\b|\\s*$)";
  const nome = `([A-Z][A-Z\\s]{3,}?)${fim}`;
  const padroes = [
    new RegExp(`SERVICOS?\\s+MEDICOS?\\s+PRESTADOS?\\s+${nome}`),
    new RegExp(`PRESTADOS?\\s+POR\\s*:?\\s*${nome}`),
    new RegExp(`(?:MEDICO|MEDICA|PRESTADOR|PROFISSIONAL)\\s*[:\\-]\\s*${nome}`),
    new RegExp(`(?:DRA?|DOUTORA?)\\s*\\.?\\s*${nome}`),
  ];
  for (const p of padroes) {
    // Sem o título ("DR JOAO" → "JOAO").
    const c = (ascii.match(p)?.[1] ?? "").trim().replace(/\s+/g, " ").replace(/^(?:DRA?|DOUTORA?)\.?\s+/, "");
    if (c.length >= 4 && !pareceEmpresa(c)) return c;
  }
  if (!primeiraLinha) return "";
  const primeira = texto.split(/\r?\n|;/).map(limparNome).find(Boolean) ?? "";
  return primeira && !pareceEmpresa(primeira) ? primeira : "";
}

export function bancoNoTexto(texto: string | null) {
  if (!texto) return {} as { banco?: string; agencia?: string; conta?: string; chavePix?: string };
  const a = asciiMaiusculo(texto);
  const r: { banco?: string; agencia?: string; conta?: string; chavePix?: string } = {};
  const b = a.match(/BANCO\s*[:-]?\s*([A-Z0-9][A-Z0-9\s]+?)(?:\s*-\s*(\d{3,4}))?(?=\s+(?:AGENCIA|AG|CONTA)|\s*$)/);
  if (b) r.banco = b[2] ? `${b[1].trim()} - ${b[2]}` : b[1].trim();
  const ag = a.match(/(?:AGENCIA|AG)[.:\s]+(\d{1,6}(?:[-/]\d{1,2})?)/);
  if (ag) r.agencia = ag[1];
  const ct = a.match(/(?:CONTA(?:\s+CORRENTE)?|CC)\s*[:\s]+(\d[\d.-]+\d)/);
  if (ct) r.conta = ct[1];
  // A chave PIX sai do texto original (e-mail e chave aleatória não podem mudar de caixa).
  const pix = texto.match(/(?:CHAVE\s+PIX|PIX)\s*[:\s]+([^\s,;]+)/i);
  if (pix) r.chavePix = pix[1];
  return r;
}

/**
 * Nome do médico no nome do arquivo, quando a nota não traz (ex.: "NFS 01 - DR. DEAN - HEALTHDOC.pdf" → "DEAN"):
 * o trecho entre hífens que começa com DR/DRA/DOUTOR(A).
 */
export function nomeDoMedicoNoArquivo(nomeArquivo: string): string {
  const base = nomeArquivo.replace(/\.[a-z0-9]+$/i, "");
  for (const trecho of base.split(/\s+-\s+|_/)) {
    const m = asciiMaiusculo(trecho.trim()).match(/^(?:DRA?|DOUTORA?)\.?\s+([A-Z][A-Z\s.]{2,})$/);
    const nome = m?.[1]?.replace(/\./g, " ").replace(/\s+/g, " ").trim() ?? "";
    if (nome.length >= 3 && !pareceEmpresa(nome)) return nome;
  }
  return "";
}

// ---- Contato e endereço do tomador (cliente) ----

const limpo = (v: string | null | undefined) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t === "-" ? "" : t;
};

/** Endereço numa linha: "Rua X, 50, Sala 2 — Bairro — Cidade/UF — CEP 00000-000" (o que faltar fica de fora). */
export function montarEndereco(p: { logradouro?: string | null; numero?: string | null; complemento?: string | null; bairro?: string | null; municipio?: string | null; uf?: string | null; cep?: string | null }): string {
  const rua = [p.logradouro, p.numero, p.complemento].map(limpo).filter(Boolean).join(", ");
  // Município só por nome (o XML às vezes traz só o código do IBGE, que não serve no endereço).
  const municipio = /^\d+$/.test(limpo(p.municipio)) ? "" : limpo(p.municipio);
  const cidade = [municipio, limpo(p.uf).toUpperCase()].filter(Boolean).join("/");
  const cep = somenteDigitos(p.cep ?? "");
  return [rua, limpo(p.bairro), cidade, cep.length === 8 && !/^0+$/.test(cep) ? `CEP ${formatarCep(cep)}` : ""].filter(Boolean).join(" — ");
}

/** Telefone formatado quando tem DDD (10 ou 11 dígitos); senão, como veio. */
export function telefoneDaNota(v: string | null | undefined): string {
  const t = limpo(v);
  const d = somenteDigitos(t).replace(/^55(?=\d{10,11}$)/, "");
  return d.length === 10 || d.length === 11 ? formatarTelefone(d) : t;
}

/** E-mail em minúsculas; vazio se não parece e-mail. */
export const emailDaNota = (v: string | null | undefined) => {
  const t = limpo(v).toLowerCase();
  return emailValido(t) ? t : "";
};

/** UF pelo código do IBGE do município (os 2 primeiros dígitos são o estado). */
const UF_IBGE: Record<string, string> = {
  "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE", "24": "RN",
  "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP", "41": "PR", "42": "SC",
  "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF",
};
export const ufDoIbge = (codigo: string) => UF_IBGE[somenteDigitos(codigo).slice(0, 2)] ?? "";

/** Primeiro descendente "folha" (sem filhos) com um dos nomes — "Endereco" é ao mesmo tempo o grupo e a rua no ABRASF. */
function folha(el: Element | null | undefined, ...nomes: string[]): string {
  if (!el) return "";
  const quero = nomes.map((n) => n.toLowerCase());
  for (const f of Array.from(el.getElementsByTagName("*"))) {
    if (f.children.length === 0 && quero.includes(nomeTag(f))) {
      const t = f.textContent?.trim();
      if (t) return t;
    }
  }
  return "";
}

/** Contato e endereço do tomador dentro do elemento dele (ABRASF/Ginfes e padrão nacional usam nomes diferentes). */
function contatoDoTomador(tomador: Element | null | undefined) {
  return {
    clienteEmail: emailDaNota(folha(tomador, "Email", "email", "EmailTomador")),
    clienteTelefone: telefoneDaNota(folha(tomador, "Telefone", "fone", "TelefoneTomador")),
    clienteEndereco: montarEndereco({
      logradouro: folha(tomador, "Endereco", "Logradouro", "xLgr"),
      numero: folha(tomador, "Numero", "nro"),
      complemento: folha(tomador, "Complemento", "xCpl"),
      bairro: folha(tomador, "Bairro", "xBairro"),
      municipio: folha(tomador, "Municipio", "Cidade", "xMun", "xCidade", "NomeMunicipio"),
      uf: folha(tomador, "Uf", "UF", "Estado"),
      cep: folha(tomador, "Cep", "CEP", "cEndPost"),
    }),
  };
}

/** Nota lida de um XML de NFSe ou do PDF da DANFSe (mesmo formato para a importação). */
export type NotaXml = {
  nomeArquivo: string;
  numeroNfs: string;
  competencia: string;
  clienteNome: string;
  clienteDocumento: string;
  /** Contato e endereço do tomador, quando a nota traz (vazio se não). */
  clienteEmail: string;
  clienteTelefone: string;
  clienteEndereco: string;
  prestadorNome: string;
  prestadorCpf: string;
  empresaContabilNome: string;
  empresaContabilCnpj: string;
  valorNf: number;
  /** Percentuais tirados dos valores retidos na nota (sobre a base de cálculo). */
  aliquotas: { pis: number; cofins: number; csll: number; ir: number; iss: number };
  situacao: "pendente" | "pago" | "cancelado";
  banco: string;
  agencia: string;
  conta: string;
  chavePix: string;
};

// ---- Contribuições sociais retidas (PIS/COFINS/CSLL) no padrão nacional ----

export type Contribuicao = "pis" | "cofins" | "csll";
/** Pesos de cada contribuição na CSRF (PIS 0,65% + COFINS 3% + CSLL 1% = 4,65%), para repartir um total retido. */
const PESOS_CSRF: Record<Contribuicao, number> = { pis: 0.65, cofins: 3, csll: 1 };

/**
 * Quais contribuições o código `tpRetPisCofins` do padrão nacional diz que foram retidas (o mesmo número aparece na
 * DANFSe, ex.: "3 - PIS/COFINS/CSLL Retidos"). Código desconhecido → null.
 */
export function contribuicoesRetidas(codigo: string | null | undefined): Contribuicao[] | null {
  const mapa: Record<string, Contribuicao[]> = {
    "0": [], "3": ["pis", "cofins", "csll"], "4": ["pis", "cofins"], "5": ["pis"], "6": ["cofins"],
    "7": ["cofins", "csll"], "8": ["csll"], "9": ["pis", "csll"],
  };
  return mapa[(codigo ?? "").trim()] ?? null;
}

/** Reparte o total retido (em R$) entre as contribuições, na proporção dos pesos da CSRF. */
export function repartirContribuicoes(total: number, quais: Contribuicao[]): Record<Contribuicao, number> {
  const r: Record<Contribuicao, number> = { pis: 0, cofins: 0, csll: 0 };
  if (!total || !quais.length) return r;
  const soma = quais.reduce((t, k) => t + PESOS_CSRF[k], 0);
  for (const k of quais) r[k] = (total * PESOS_CSRF[k]) / soma;
  return r;
}

/** Total retido parece a CSRF inteira (4,65% da base)? */
const pareceCsrfCheia = (total: number, base: number) => base > 0 && Math.abs((total / base) * 100 - 4.65) < 0.05;

const PRESTADOR = ["PrestadorServico", "Prestador", "DadosPrestador"];
const TOMADOR = ["TomadorServico", "Tomador", "DadosTomador"];
const docDentro = (doc: Document, pais: string[]) => somenteDigitos(textoDentro(doc, pais, ["Cnpj", "Cpf", "CpfCnpj"], somenteDigitos) ?? "");

export function lerNfse(xml: string, nomeArquivo = ""): NotaXml {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror")[0]) throw new Error(`XML inválido: ${nomeArquivo}`);
  if (doc.getElementsByTagNameNS("*", "infNFSe")[0]) return lerNfseNacional(doc, nomeArquivo);

  const discriminacao = textoTag(doc, "Discriminacao", "DiscriminacaoServico", "Descricao", "DescricaoServico", "DescricaoServicos");
  const razaoPrestador = textoDentro(doc, PRESTADOR, ["RazaoSocial"]) ?? textoTag(doc, "RazaoSocialPrestador");
  const docPrestador = docDentro(doc, PRESTADOR) || somenteDigitos(textoTag(doc, "CnpjPrestador", "CpfPrestador", "DocumentoPrestador", "CnpjCpfPrestador", "CpfCnpjPrestador") ?? "");
  const TAGS_NOME = ["NomePrestador", "NomeFantasiaPrestador", "NomeProfissional", "NomeMedico", "Medico", "MedicoResponsavel", "Profissional", "ProfissionalSaude", "ResponsavelTecnico", "NomeResponsavel"];
  const nomeExplicito = textoDentro(doc, PRESTADOR, TAGS_NOME) ?? textoTag(doc, ...TAGS_NOME);
  const cpfExplicito = somenteDigitos(textoDentro(doc, PRESTADOR, ["CpfPrestador", "CpfProfissional", "CpfMedico", "DocumentoProfissional", "CpfResponsavel"]) ?? textoTag(doc, "CpfProfissional", "CpfMedico", "DocumentoProfissional", "CpfResponsavel") ?? "");

  const explicito = limparNome(nomeExplicito);
  const prestadorNome = explicito && !pareceEmpresa(explicito)
    ? explicito
    : nomeDoMedicoNoTexto(discriminacao) || (docPrestador.length === 11 ? limparNome(razaoPrestador) : "") || nomeDoMedicoNoArquivo(nomeArquivo);
  const prestadorCpf = cpfExplicito.length === 11 ? cpfExplicito : docPrestador.length === 11 ? docPrestador : "";

  const valorServicos = textoTag(doc, "ValorServicos", "ValorBrutoNfse", "ValorTotalBruto", "ValorServicosPrestados");
  const valorLiquidoTxt = textoTag(doc, "ValorLiquidoNfse", "ValorNfse", "ValorTotalNfse", "ValorNota", "ValorTotal");
  const baseTxt = textoTag(doc, "BaseCalculo", "BaseDeCalculo");
  const bruto = monetario(valorServicos ?? valorLiquidoTxt);
  const liquido = monetario(valorLiquidoTxt);
  const baseLida = monetario(baseTxt);
  const valorNf = baseLida > 0 ? baseLida : liquido > 0 ? liquido : bruto;
  const base = baseLida || bruto || valorNf;
  const pct = (v: number) => (v && base ? Number(((v / base) * 100).toFixed(4)) : 0);

  // ABRASF: IssRetido é indicador (1 = retido, 2 = não retido). O app antigo lia o "2" como valor em reais e
  // zerava o ISS de toda nota não retida; aqui o indicador e o valor retido são lidos separadamente.
  const issRetido =
    ["1", "true", "sim", "s"].includes((textoTag(doc, "IssRetido", "ISSRetido") ?? "").toLowerCase().trim()) ||
    monetario(textoTag(doc, "ValorISSRetido", "ValorIssRetido")) > 0;
  const aliquotaIssTxt = textoTag(doc, "Aliquota", "AliquotaIss", "AliquotaISS");
  const aliquotas = {
    pis: pct(monetario(textoTag(doc, "ValorPis", "ValorPIS", "Pis", "PIS", "ValorDedPis", "ValorPisRetido"))),
    cofins: pct(monetario(textoTag(doc, "ValorCofins", "ValorCOFINS", "Cofins", "COFINS", "ValorDedCofins", "ValorCofinsRetido"))),
    csll: pct(monetario(textoTag(doc, "ValorCsll", "ValorCSLL", "Csll", "CSLL", "ValorDedCsll", "ValorCsllRetido"))),
    ir: pct(monetario(textoTag(doc, "ValorIr", "ValorIR", "Ir", "IR", "ValorDedIr", "ValorIrpj", "ValorIRRF", "ValorIrrf", "ValorIrRetido", "ValorRetIRRF"))),
    iss: issRetido ? 0 : aliquotaIssTxt ? monetario(aliquotaIssTxt) : pct(monetario(textoTag(doc, "ValorIss", "ValorISS", "ValorIssqn", "ValorIssQN", "Issqn", "ISSQN"))),
  };

  const situacaoTxt = (textoTag(doc, "SituacaoAdn", "Situacao", "SituacaoNfse", "Status") ?? "1").toUpperCase();
  const situacao = ["2", "C", "CANCELADO", "CANCELADA"].includes(situacaoTxt) ? "cancelado" : ["4", "P", "PAGO", "PAGA"].includes(situacaoTxt) ? "pago" : "pendente";

  const doTexto = bancoNoTexto(discriminacao);
  const contaBase = textoTag(doc, "NumeroConta", "Conta", "ContaCorrente", "ContaBancaria", "NumConta", "NumeroDaConta", "CC", "NumeroContaCorrente", "ContaNumero") ?? "";
  const dvConta = textoTag(doc, "DigitoConta", "DvConta", "DVConta", "ContaDv", "DigitoVerificadorConta", "DVContaCorrente", "DvContaCorrente") ?? "";
  const agenciaTag = textoTag(doc, "Agencia", "NumeroAgencia", "AgenciaPrestador", "AgenciaConta", "CodigoAgencia", "AgenciaNumero", "Ag", "NumAg", "NumeroAg") ?? "";
  const dvAgencia = textoTag(doc, "DigitoAgencia", "DvAgencia", "DVAgencia", "AgenciaDv", "DigitoVerificadorAgencia", "DVAg") ?? "";

  return {
    nomeArquivo,
    numeroNfs: textoTag(doc, "Numero", "NumeroNfse", "NfsNumero", "NumeroRps", "NumeroNFSe", "NumeroNFS") ?? "",
    competencia: competencia(textoTag(doc, "Competencia", "DataEmissao", "DataCompetencia")),
    clienteNome: textoDentro(doc, TOMADOR, ["RazaoSocial"]) ?? textoTag(doc, "RazaoSocialTomador", "NomeFantasiaTomador", "NomeTomador") ?? "",
    clienteDocumento: docDentro(doc, TOMADOR) || somenteDigitos(textoTag(doc, "CnpjTomador", "CpfTomador", "DocumentoTomador", "CnpjCpfTomador", "CpfCnpjTomador") ?? ""),
    ...contatoDoTomador(Array.from(doc.getElementsByTagName("*")).find((el) => TOMADOR.map((t) => t.toLowerCase()).includes(nomeTag(el)))),
    prestadorNome,
    prestadorCpf,
    empresaContabilNome: limparNome(razaoPrestador),
    empresaContabilCnpj: docPrestador.length === 14 ? docPrestador : "",
    valorNf,
    aliquotas,
    situacao,
    banco: textoTag(doc, "NomeBanco", "Banco", "CodigoBanco", "NumeroBanco", "BancoNome", "DescricaoBanco", "InstituicaoFinanceira", "NomeInstituicao", "BancoCodigo", "CodigoInstituicao", "NumeroInstituicaoFinanceira", "CodigoIF") || doTexto.banco || "",
    agencia: (dvAgencia ? `${agenciaTag}-${dvAgencia}` : agenciaTag) || doTexto.agencia || "",
    conta: (contaBase ? (dvConta ? `${contaBase}-${dvConta}` : contaBase) : "") || doTexto.conta || "",
    chavePix: textoTag(doc, "ChavePix", "Pix", "ChavePIX", "PIX", "ChavePixPrestador", "ChaveDeContribuinte", "ChavePIXPrestador") || doTexto.chavePix || "",
  };
}

// ---- Padrão nacional (emissor nacional / SPED, <NFSe xmlns="http://www.sped.fazenda.gov.br/nfse">) ----

/** Filho direto (pelo nome local, sem namespace) seguindo o caminho. */
function filho(el: Element | null | undefined, ...caminho: string[]): Element | null {
  let atual: Element | null = el ?? null;
  for (const nome of caminho) {
    if (!atual) return null;
    const n = nome.toLowerCase();
    atual = Array.from(atual.children).find((c) => nomeTag(c) === n) ?? null;
  }
  return atual;
}
const texto = (el: Element | null | undefined, ...caminho: string[]) => filho(el, ...caminho)?.textContent?.trim() ?? "";

function lerNfseNacional(doc: Document, nomeArquivo: string): NotaXml {
  const inf = doc.getElementsByTagNameNS("*", "infNFSe")[0];
  const dps = doc.getElementsByTagNameNS("*", "infDPS")[0] ?? null;
  const emit = filho(inf, "emit");
  const prest = filho(dps, "prest");
  const toma = filho(dps, "toma");

  // O tomador vem só com o código IBGE do município: a UF sai do código e o nome, da própria nota quando o
  // código é o mesmo do local de incidência, de prestação ou de emissão (que vêm com nome).
  function contatoDoTomadorNacional() {
    const base = contatoDoTomador(toma);
    const cMun = texto(toma, "end", "endNac", "cMun");
    if (!cMun || !base.clienteEndereco) return base;
    const locais: [string, string][] = [
      [texto(inf, "cLocIncid"), texto(inf, "xLocIncid")],
      [texto(dps, "serv", "locPrest", "cLocPrestacao"), texto(inf, "xLocPrestacao")],
      [texto(dps, "cLocEmi"), texto(inf, "xLocEmi")],
    ];
    const municipio = locais.find(([c, nome]) => c === cMun && nome)?.[1] ?? "";
    const end = filho(toma, "end");
    return {
      ...base,
      clienteEndereco: montarEndereco({
        logradouro: texto(end, "xLgr"), numero: texto(end, "nro"), complemento: texto(end, "xCpl"), bairro: texto(end, "xBairro"),
        municipio, uf: ufDoIbge(cMun), cep: texto(end, "endNac", "CEP"),
      }),
    };
  }
  const docDe = (el: Element | null) => somenteDigitos(texto(el, "CNPJ") || texto(el, "CPF"));

  const docPrestador = docDe(emit) || docDe(prest);
  const nomePrestador = limparNome(texto(emit, "xNome") || texto(prest, "xNome"));
  const descricao = texto(dps, "serv", "cServ", "xDescServ");

  const base = monetario(texto(inf, "valores", "vBC")) || monetario(texto(dps, "valores", "vServPrest", "vServ"));
  const pct = (v: number) => (v && base ? Number(((v / base) * 100).toFixed(4)) : 0);

  // ISS: tpRetISSQN 1 = não retido; 2 = retido pelo tomador; 3 = retido pelo intermediário (retido → 0, como no ABRASF).
  const trib = filho(dps, "valores", "trib");
  const issRetido = ["2", "3"].includes(texto(trib, "tribMun", "tpRetISSQN"));
  const aliquotaIss = monetario(texto(inf, "valores", "pAliqAplic")) || pct(monetario(texto(inf, "valores", "vISSQN")));

  // Federais: vRetCSLL traz o total das contribuições retidas (PIS+COFINS+CSLL) e tpRetPisCofins diz quais são.
  const fed = filho(trib, "tribFed");
  const totalContrib = monetario(texto(fed, "vRetCSLL"));
  const codigo = texto(fed, "piscofins", "tpRetPisCofins");
  const vPis = monetario(texto(fed, "piscofins", "vPis"));
  const vCofins = monetario(texto(fed, "piscofins", "vCofins"));
  let contrib: Record<Contribuicao, number>;
  const quais = contribuicoesRetidas(codigo);
  if (quais) contrib = repartirContribuicoes(totalContrib, quais.length ? quais : ["csll"]);
  else if (codigo === "1" || vPis || vCofins)
    // Versão antiga do leiaute: 1 = PIS/COFINS retidos (valores próprios); vRetCSLL é só a CSLL.
    contrib = codigo === "2" ? { pis: 0, cofins: 0, csll: totalContrib } : { pis: vPis, cofins: vCofins, csll: totalContrib };
  else contrib = repartirContribuicoes(totalContrib, pareceCsrfCheia(totalContrib, base) ? ["pis", "cofins", "csll"] : ["csll"]);

  const doTexto = bancoNoTexto(descricao);
  return {
    nomeArquivo,
    numeroNfs: texto(inf, "nNFSe"),
    competencia: competencia(texto(dps, "dCompet") || texto(dps, "dhEmi")),
    clienteNome: texto(toma, "xNome"),
    clienteDocumento: docDe(toma),
    ...contatoDoTomadorNacional(),
    prestadorNome:
      nomeDoMedicoNoTexto(descricao, false) || (docPrestador.length === 11 && !pareceEmpresa(nomePrestador) ? nomePrestador : "") || nomeDoMedicoNoArquivo(nomeArquivo),
    prestadorCpf: docPrestador.length === 11 ? docPrestador : "",
    empresaContabilNome: nomePrestador,
    empresaContabilCnpj: docPrestador.length === 14 ? docPrestador : "",
    valorNf: base || monetario(texto(inf, "valores", "vLiq")),
    aliquotas: {
      pis: pct(contrib.pis),
      cofins: pct(contrib.cofins),
      csll: pct(contrib.csll),
      ir: pct(monetario(texto(fed, "vRetIRRF"))),
      iss: issRetido ? 0 : aliquotaIss,
    },
    situacao: "pendente",
    banco: doTexto.banco ?? "",
    agencia: doTexto.agencia ?? "",
    conta: doTexto.conta ?? "",
    chavePix: doTexto.chavePix ?? "",
  };
}

export const resumoNota = (n: NotaXml) => `${n.numeroNfs || "sem número"} · ${formatarDocumento(n.clienteDocumento) || n.clienteNome}`;
