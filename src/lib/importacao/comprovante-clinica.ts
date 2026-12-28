// Lê o comprovante de inscrição da prefeitura (ex.: CPBS de Fortaleza) ou o cartão CNPJ da Receita, em PDF,
// para preencher o cadastro da clínica emitente. Nos dois, cada rótulo tem o valor logo abaixo dele.
import type { ItemTexto } from "@/lib/importacao/danfse";

export type DadosComprovante = {
  cnpj?: string;
  razaoSocial?: string;
  nomeFantasia?: string;
  inscricaoMunicipal?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cep?: string;
  municipio?: string;
  uf?: string;
  /** opSimpNac: 1 = não optante, 2 = MEI, 3 = ME/EPP (só quando o documento informa). */
  opSimples?: 1 | 2 | 3;
  /** Atividade principal (CNAE com descrição), para sugerir o código de tributação. */
  atividade?: string;
};

const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

const ROTULOS = {
  inscricao: ["NUMERO DE INSCRICAO"],
  documento: ["CPF/CNPJ", "CNPJ"],
  razao: ["NOME / RAZAO SOCIAL", "NOME EMPRESARIAL", "RAZAO SOCIAL"],
  fantasia: ["NOME DE FANTASIA", "TITULO DO ESTABELECIMENTO (NOME DE FANTASIA)"],
  atividade: ["CODIGO E DESCRICAO DA ATIVIDADE ECONOMICA PRINCIPAL / OCUPACAO", "CODIGO E DESCRICAO DA ATIVIDADE ECONOMICA PRINCIPAL"],
  logradouro: ["LOGRADOURO"],
  numero: ["NUMERO"],
  complemento: ["COMPLEMENTO"],
  bairro: ["BAIRRO", "BAIRRO/DISTRITO"],
  cep: ["CEP"],
  municipio: ["MUNICIPIO"],
  uf: ["UF"],
  simei: ["OPTANTE DO SIMEI", "OPTANTE PELO MEI"],
  simples: ["OPTANTE DO SIMPLES NACIONAL", "OPTANTE PELO SIMPLES"],
} as const;
const TODOS = new Set(Object.values(ROTULOS).flat());

export function lerComprovanteClinica(itens: ItemTexto[]): DadosComprovante {
  const rotulos = itens.filter((i) => TODOS.has(norm(i.texto) as never));
  const valores = itens.filter((i) => !TODOS.has(norm(i.texto) as never));
  /** Valor = o texto mais próximo na linha logo abaixo do rótulo (rótulos alinhados à esquerda ou à direita). */
  const valor = (chave: keyof typeof ROTULOS): string | undefined => {
    // O mesmo rótulo pode aparecer mais de uma vez ("DATA INÍCIO ATIVIDADE NO / MUNICÍPIO"): data nunca é o valor.
    for (const r of rotulos.filter((i) => (ROTULOS[chave] as readonly string[]).includes(norm(i.texto)))) {
      const abaixo = valores.filter((v) => v.y < r.y - 3 && v.y > r.y - 18);
      abaixo.sort((a, b) => Math.abs(a.x - r.x) - Math.abs(b.x - r.x));
      const v = abaixo[0];
      if (v && Math.abs(v.x - r.x) < 90 && !/^\d{2}\/\d{2}\/\d{4}$/.test(v.texto.trim())) return v.texto.replace(/\s+/g, " ").trim();
    }
    return undefined;
  };

  const d: DadosComprovante = {};
  const doc = [valor("documento"), valor("inscricao")].map((v) => v?.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/)?.[0]).find(Boolean);
  if (doc) d.cnpj = doc.replace(/\D/g, "");
  const insc = valor("inscricao");
  if (insc && !/\d{2}\.\d{3}\.\d{3}\/\d{4}/.test(insc)) d.inscricaoMunicipal = insc;
  d.razaoSocial = valor("razao");
  const fantasia = valor("fantasia");
  if (fantasia && !/^\*+$/.test(fantasia)) d.nomeFantasia = fantasia;
  d.atividade = valor("atividade");

  let lgr = valor("logradouro");
  let numero = valor("numero");
  // A prefeitura junta o número no logradouro: "AV BEZERRA DE MENEZES, 1351".
  const junto = lgr?.match(/^(.*?),\s*(\d+[A-Z]?|S\/?N)$/i);
  if (junto && !numero) [lgr, numero] = [junto[1], junto[2]];
  d.logradouro = lgr;
  d.numero = numero;
  const compl = valor("complemento")?.replace(/_/g, " ");
  if (compl && !/^\*+$/.test(compl)) d.complemento = compl;
  d.bairro = valor("bairro");
  const cep = valor("cep")?.replace(/\D/g, "");
  if (cep?.length === 8) d.cep = cep;
  d.municipio = valor("municipio");
  const uf = valor("uf");
  if (uf && /^[A-Z]{2}$/.test(uf)) d.uf = uf;

  const sim = (v?: string) => (v ? /^SIM/.test(norm(v)) : undefined);
  const mei = sim(valor("simei")), simples = sim(valor("simples"));
  if (mei) d.opSimples = 2;
  else if (simples) d.opSimples = 3;
  else if (mei === false && simples === false) d.opSimples = 1;

  for (const k of Object.keys(d) as (keyof DadosComprovante)[]) if (d[k] === undefined) delete d[k];
  return d;
}

/** Código de tributação nacional sugerido pela atividade (só os casos comuns da Steto). */
export function tributacaoSugerida(atividade?: string): string | undefined {
  const a = norm(atividade ?? "");
  if (/ODONTOLOG/.test(a)) return "041201"; // LC 116, item 4.12 — Odontologia
  if (/MEDIC/.test(a)) return "040301";
  return undefined;
}
