// Montagem da DPS (Declaração de Prestação de Serviço) do Sistema Nacional NFS-e, leiaute 1.01.
// Funções puras: testadas fora do Supabase (scripts/nfse/testar-dps.mjs) e usadas pela Edge Function.
//
// Regras do Anexo I aplicadas aqui (código do erro do portal entre parênteses):
//  - Id: "DPS" + cLocEmi(7) + tpInsc(1: 1=CPF, 2=CNPJ) + inscrição(14) + série(5) + nDPS(15) (E0004)
//  - série 1–49999 = aplicativo próprio (E0010); o site do Emissor Nacional usa outra faixa
//  - regApTribSN só para ME/EPP (E0162/E0166); regEspTrib 0 para MEI e ME/EPP pelo SN (E0174/E0175)
//  - pAliq: ME/EPP sem retenção não informa (E0625); MEI nunca (E0600)
//  - totTrib: ME/EPP usa pTotTribSN; MEI indTotTrib=0; não optante informa pTotTrib (Fed/Est/Mun) (E0710–E0713)
//  - IBSCBS (leiaute 1.01, NT 004/007): exige NBS (E0322); CST = 3 primeiros dígitos do cClassTrib; optante do
//    Simples só é obrigado em 2027. indFinal (uso pessoal, art. 57 da LC 214) é opcional e não vai.
//  - tribFed: com tomador pessoa física, não optante e ME/EPP que informa IBS/CBS declaram "0 - PIS/COFINS/CSLL Não
//    Retidos" (CST 00, sem valores, como no site do Emissor Nacional). MEI não pode (E0676). Tomador CNPJ pode reter: o grupo não vai.
//  - dCompet ≤ dhEmi (E0015); texto só Latin-1 (TSString)

export const NS_NFSE = "http://www.sped.fazenda.gov.br/nfse";
export const VERSAO_LEIAUTE = "1.01";
export const VER_APLIC = "Steto-NFSe-1.0";

export type Emitente = {
  cnpj: string;
  inscricaoMunicipal?: string | null;
  codigoMunicipio: string;
  opSimples: 1 | 2 | 3;
  regimeApuracaoSn?: number | null;
  regimeEspecial?: number | null;
  codigoTributacaoNacional: string;
  codigoTributacaoMunicipal?: string | null;
  codigoNbs?: string | null;
  aliquotaSimples?: number | null;
  /** cClassTrib (6 dígitos) e cIndOp (6 dígitos) do IBS/CBS. Sem eles, o grupo IBSCBS não vai. */
  classificacaoIbsCbs?: string | null;
  indicadorOperacao?: string | null;
  /** Só não optante: % aproximado dos tributos (Lei 12.741). */
  tributos?: { federal: number | null; estadual: number | null; municipal: number | null } | null;
};

export type Tomador = {
  documento: string;
  nome: string;
  email?: string | null;
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  codigoMunicipio?: string | null;
};

export type EntradaDps = {
  tpAmb: 1 | 2;
  dhEmi: Date;
  serie: number;
  numero: number;
  competencia: string; // AAAA-MM-DD
  emitente: Emitente;
  tomador: Tomador;
  valor: number;
  descricao: string;
};

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

const TROCAS: Record<string, string> = { "–": "-", "—": "-", "−": "-", "•": "-", "“": '"', "”": '"', "‘": "'", "’": "'", "…": "...", " ": " ", "€": "EUR" };

/** Texto aceito pelo leiaute: só Latin-1; quebras de linha viram espaço (ou ficam, se `quebras`). */
export function paraLatin1(s: unknown, quebras = false): string {
  let out = "";
  for (const ch of String(s ?? "")) {
    if (TROCAS[ch] !== undefined) { out += TROCAS[ch]; continue; }
    const cp = ch.codePointAt(0)!;
    if (ch === "\n" || ch === "\r" || ch === "\t") { out += quebras && ch === "\n" ? "\n" : " "; continue; }
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) continue;
    if (cp <= 0xff) { out += ch; continue; }
    const base = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    if (base && [...base].every((c) => c.codePointAt(0)! <= 0xff)) out += base;
  }
  out = quebras ? out.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n") : out.replace(/\s+/g, " ");
  return out.trim();
}

/** Escape de texto igual ao da canonicalização C14N (assim o texto já sai canônico). */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const tag = (n: string, v: string | number) => `<${n}>${esc(String(v))}</${n}>`;
const opt = (n: string, v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "" : tag(n, v));
const dinheiro = (v: number) => (Math.round(Number(v) * 100) / 100).toFixed(2);

/** Data/hora no fuso de Brasília (UTC−3, sem horário de verão desde 2019): AAAA-MM-DDThh:mm:ss-03:00. */
export function dataHoraBrasilia(d: Date): string {
  const b = new Date(d.getTime() - 3 * 3600_000);
  return b.toISOString().slice(0, 19) + "-03:00";
}

export function idDps(cLocEmi: string, cnpj: string, serie: number, numero: number) {
  return `DPS${digitos(cLocEmi)}2${digitos(cnpj).padStart(14, "0")}${String(serie).padStart(5, "0")}${String(numero).padStart(15, "0")}`;
}

export function cpfValido(v: string) {
  const d = digitos(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(d[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(d[t])) return false;
  }
  return true;
}

export function cnpjValido(v: string) {
  const d = digitos(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((t, p, i) => t + Number(d[i]) * p, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

/** Pendências em português (vazia = pode montar). */
export function validar(e: EntradaDps): string[] {
  const p: string[] = [];
  const em = e.emitente;
  if (!cnpjValido(em.cnpj)) p.push("CNPJ da clínica inválido.");
  if (!/^\d{7}$/.test(digitos(em.codigoMunicipio))) p.push("Código IBGE do município da clínica deve ter 7 dígitos.");
  if (![1, 2, 3].includes(em.opSimples)) p.push("Situação no Simples Nacional não definida.");
  if (em.opSimples === 3 && ![1, 2, 3].includes(Number(em.regimeApuracaoSn))) p.push("ME/EPP do Simples: informe o regime de apuração.");
  if (em.opSimples === 3 && !(Number(em.aliquotaSimples) >= 0 && em.aliquotaSimples !== null && em.aliquotaSimples !== undefined)) p.push("ME/EPP do Simples: informe a alíquota aproximada do Simples (%).");
  const pct = (v: unknown) => v !== null && v !== undefined && Number(v) >= 0 && Number(v) < 100;
  if (em.opSimples === 1 && !(pct(em.tributos?.federal) && pct(em.tributos?.estadual) && pct(em.tributos?.municipal)))
    p.push("Clínica fora do Simples: informe os tributos aproximados (%) federal, estadual e municipal.");
  if (!/^\d{6}$/.test(em.codigoTributacaoNacional)) p.push("Código de tributação nacional deve ter 6 dígitos.");
  if (em.codigoNbs && !/^\d{9}$/.test(em.codigoNbs)) p.push("Código NBS deve ter 9 dígitos.");
  if (em.classificacaoIbsCbs || em.indicadorOperacao) {
    if (!/^\d{6}$/.test(em.classificacaoIbsCbs ?? "") || !/^\d{6}$/.test(em.indicadorOperacao ?? "")) p.push("IBS/CBS: informe a classificação tributária e o indicador da operação, com 6 dígitos cada.");
    if (!em.codigoNbs) p.push("IBS/CBS: informe o código NBS da clínica.");
  } else if (em.opSimples === 1) p.push("Clínica fora do Simples: informe a classificação tributária e o indicador da operação do IBS/CBS.");
  if (!(e.serie >= 1 && e.serie <= 49999)) p.push("Série da DPS fora da faixa 1–49999.");
  if (!(Number.isInteger(e.numero) && e.numero >= 1)) p.push("Número da DPS inválido.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.competencia)) p.push("Competência inválida.");
  else if (e.competencia > dataHoraBrasilia(e.dhEmi).slice(0, 10)) p.push("A competência não pode ser depois de hoje.");
  if (!(e.valor > 0)) p.push("Valor deve ser maior que zero.");
  const desc = paraLatin1(e.descricao, true);
  if (!desc) p.push("Descrição do serviço obrigatória.");
  if (desc.length > 2000) p.push("Descrição com mais de 2000 caracteres.");
  const doc = digitos(e.tomador.documento);
  if (doc.length === 11 ? !cpfValido(doc) : doc.length === 14 ? !cnpjValido(doc) : true) p.push("CPF/CNPJ do tomador inválido.");
  if (!paraLatin1(e.tomador.nome)) p.push("Nome do tomador obrigatório.");
  return p;
}

function enderecoTomador(t: Tomador) {
  const cMun = digitos(t.codigoMunicipio), cep = digitos(t.cep);
  const lgr = paraLatin1(t.logradouro).slice(0, 255), nro = paraLatin1(t.numero).slice(0, 60), bairro = paraLatin1(t.bairro).slice(0, 60);
  // O endereço é opcional no leiaute: só vai completo.
  if (!/^\d{7}$/.test(cMun) || !/^\d{8}$/.test(cep) || !lgr || !nro || !bairro) return "";
  return `<end><endNac>${tag("cMun", cMun)}${tag("CEP", cep)}</endNac>${tag("xLgr", lgr)}${tag("nro", nro)}${opt("xCpl", paraLatin1(t.complemento).slice(0, 156))}${tag("xBairro", bairro)}</end>`;
}

function totTrib(em: Emitente) {
  if (em.opSimples === 3) return `<totTrib>${tag("pTotTribSN", dinheiro(Number(em.aliquotaSimples)))}</totTrib>`;
  if (em.opSimples === 1) {
    const t = em.tributos!;
    return `<totTrib><pTotTrib>${tag("pTotTribFed", dinheiro(Number(t.federal)))}${tag("pTotTribEst", dinheiro(Number(t.estadual)))}${tag("pTotTribMun", dinheiro(Number(t.municipal)))}</pTotTrib></totTrib>`;
  }
  return "<totTrib><indTotTrib>0</indTotTrib></totTrib>"; // MEI
}

/** Tributos federais: pessoa física não retém PIS/COFINS/CSLL. */
function tribFed(em: Emitente, docTomador: string) {
  const declara = em.opSimples === 1 || (em.opSimples === 3 && !!em.classificacaoIbsCbs);
  if (!declara || docTomador.length !== 11) return "";
  return `<tribFed><piscofins>${tag("CST", "00")}${tag("tpRetPisCofins", 0)}</piscofins></tribFed>`;
}

/** IBS/CBS: finalidade regular (0) e destinatário = o próprio tomador (0). Os valores quem calcula é o portal. */
function ibsCbs(em: Emitente) {
  if (!em.classificacaoIbsCbs || !em.indicadorOperacao) return "";
  return `<IBSCBS>${tag("finNFSe", 0)}${tag("cIndOp", em.indicadorOperacao)}${tag("indDest", 0)}` +
    `<valores><trib><gIBSCBS>${tag("CST", em.classificacaoIbsCbs.slice(0, 3))}${tag("cClassTrib", em.classificacaoIbsCbs)}</gIBSCBS></trib></valores></IBSCBS>`;
}

/**
 * O número da DPS já tem NFS-e no portal: é esta mesma nota (envio anterior que chegou lá), de outro sistema que usa
 * a mesma série, ou do Steto mas com outro tomador ou valor (alguém precisa conferir)?
 */
export function conferirOcupante(xmlNfse: string, nota: { documento: string; valor: number }): "esta" | "outro" | "divergente" {
  if (!xmlNfse.includes(`<verAplic>${VER_APLIC}</verAplic>`)) return "outro";
  const toma = /<toma>([\s\S]*?)<\/toma>/.exec(xmlNfse)?.[1] ?? "";
  const documento = /<(?:CPF|CNPJ)>(\d+)</.exec(toma)?.[1];
  const valor = /<vServ>([\d.]+)</.exec(xmlNfse)?.[1];
  return documento === digitos(nota.documento) && valor !== undefined && dinheiro(Number(valor)) === dinheiro(nota.valor) ? "esta" : "divergente";
}

/** DPS sem assinatura. Lança erro com as pendências se os dados não servem. */
export function montarDps(e: EntradaDps): { xml: string; id: string } {
  const pend = validar(e);
  if (pend.length) throw new Error(pend.join(" "));
  const em = e.emitente;
  const id = idDps(em.codigoMunicipio, em.cnpj, e.serie, e.numero);
  const doc = digitos(e.tomador.documento);
  const email = paraLatin1(e.tomador.email);
  const xml =
    `<DPS xmlns="${NS_NFSE}" versao="${VERSAO_LEIAUTE}"><infDPS Id="${id}">` +
    tag("tpAmb", e.tpAmb) + tag("dhEmi", dataHoraBrasilia(e.dhEmi)) + tag("verAplic", VER_APLIC) +
    tag("serie", e.serie) + tag("nDPS", e.numero) + tag("dCompet", e.competencia) + tag("tpEmit", 1) + tag("cLocEmi", digitos(em.codigoMunicipio)) +
    // A inscrição municipal não vai: as notas feitas no site do Emissor Nacional saem sem ela, e informá-la
    // faz o portal conferir com o cadastro da prefeitura (fonte comum de recusa).
    `<prest>${tag("CNPJ", digitos(em.cnpj))}` +
    `<regTrib>${tag("opSimpNac", em.opSimples)}${em.opSimples === 3 ? tag("regApTribSN", Number(em.regimeApuracaoSn)) : ""}${tag("regEspTrib", Number(em.regimeEspecial ?? 0))}</regTrib></prest>` +
    `<toma>${doc.length === 14 ? tag("CNPJ", doc) : tag("CPF", doc)}${tag("xNome", paraLatin1(e.tomador.nome).slice(0, 300))}${enderecoTomador(e.tomador)}${/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 80 ? tag("email", email) : ""}</toma>` +
    `<serv><locPrest>${tag("cLocPrestacao", digitos(em.codigoMunicipio))}</locPrest>` +
    `<cServ>${tag("cTribNac", em.codigoTributacaoNacional)}${opt("cTribMun", em.codigoTributacaoMunicipal)}${tag("xDescServ", paraLatin1(e.descricao, true))}${opt("cNBS", em.codigoNbs)}</cServ></serv>` +
    `<valores><vServPrest>${tag("vServ", dinheiro(e.valor))}</vServPrest>` +
    `<trib><tribMun>${tag("tribISSQN", 1)}${tag("tpRetISSQN", 1)}</tribMun>${tribFed(em, doc)}${totTrib(em)}</trib></valores>` +
    ibsCbs(em) +
    `</infDPS></DPS>`;
  return { xml, id };
}
