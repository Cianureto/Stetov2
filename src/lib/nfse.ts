// NFS-e: leitura do pedido colado do WhatsApp, linhas da planilha modelo e montagem da descrição do serviço.
import { normalizarBusca } from "@/lib/busca";
import { lerNumeroBR } from "@/lib/format";
import { cnpjValido, cpfValido, formatarCpf, somenteDigitos } from "@/lib/mascaras";

/** O que um pedido de nota traz (do WhatsApp ou de uma linha da planilha). Campos ausentes ficam vazios. */
export type PedidoNota = {
  data: string; // AAAA-MM-DD ou ""
  valor: number;
  nome: string;
  cpf: string; // só dígitos
  cep: string; // só dígitos
  numero: string;
  complemento: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  email: string;
  medico: string;
  /** Quem foi atendido, quando a nota sai no nome de outra pessoa. */
  paciente: string;
  cpfPaciente: string;
  local: string;
  observacao: string;
};

export const PEDIDO_VAZIO: PedidoNota = {
  data: "", valor: 0, nome: "", cpf: "", cep: "", numero: "", complemento: "", logradouro: "", bairro: "", cidade: "", uf: "", email: "", medico: "", paciente: "", cpfPaciente: "", local: "", observacao: "",
};

type Campo = keyof PedidoNota | "numeroComplemento";

/** Rótulos aceitos (sem acento, minúsculos), do mais específico ao mais genérico. */
const ROTULOS: [RegExp, Campo][] = [
  [/^data( da consulta| do atendimento| do atend\.?| do servico)?$/, "data"],
  [/^(valor|total)( \(r\$\)| da consulta| do servico| total| r\$)?$/, "valor"],
  [/^(nome( de quem paga| do paciente| do tomador| do cliente| completo)?|paciente|tomador|cliente)$/, "nome"],
  [/^(cpf|cnpj|cpf\/cnpj)( de quem paga| do paciente| do tomador)?$/, "cpf"],
  [/^cep$/, "cep"],
  [/^numero e complemento$/, "numeroComplemento"],
  [/^(numero|n)$/, "numero"],
  [/^complemento$/, "complemento"],
  [/^(rua|logradouro|endereco)$/, "logradouro"],
  [/^bairro$/, "bairro"],
  [/^(cidade|municipio)$/, "cidade"],
  [/^(uf|estado)$/, "uf"],
  [/^e-?mail( do paciente| de quem paga)?$/, "email"],
  [/^(medic[oa]|medico\(a\)|dr\(a\)|profissional)( que atendeu)?/, "medico"],
  [/^local( do atendimento| do atend\.?)?$/, "local"],
  [/^(observacao|observacoes|obs)$/, "observacao"],
];

function campoDoRotulo(rotulo: string): Campo | null {
  const r = normalizarBusca(rotulo).replace(/[*_]/g, "").replace(/\s*\(opcional\)\s*/g, " ").replace(/\s+/g, " ").trim();
  if (!r) return null;
  for (const [re, campo] of ROTULOS) if (re.test(r)) return campo;
  return null;
}

/** "18/12/2026", "18/12/26", "18/12" (ano atual), "2026-12-18" → AAAA-MM-DD; inválida → "". */
export function lerData(v: string, hoje = new Date()): string {
  const s = v.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?:\s|$)/.exec(s);
  if (!m) return "";
  const ano = m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : String(hoje.getFullYear());
  const [d, mes] = [Number(m[1]), Number(m[2])];
  if (d < 1 || d > 31 || mes < 1 || mes > 12 || ano.length !== 4) return "";
  const iso = `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(`${iso}T12:00:00`);
  return dt.getDate() === d ? iso : "";
}

/** "123 apto 4" → número 123, complemento "apto 4"; "s/n" vira "S/N". */
export function separarNumero(v: string): { numero: string; complemento: string } {
  const s = v.trim().replace(/\s+/g, " ");
  const m = /^(s\/?n|\d+[a-z]?)\b[\s,;-]*(.*)$/i.exec(s);
  if (!m) return { numero: "", complemento: s };
  return { numero: /^s/i.test(m[1]) ? "S/N" : m[1].toUpperCase(), complemento: m[2].trim() };
}

function atribuir(p: PedidoNota, campo: Campo, valor: string) {
  const v = valor.trim();
  if (!v) return;
  switch (campo) {
    case "data": p.data = lerData(v); break;
    case "valor": { const n = lerNumeroBR(v); p.valor = Number.isNaN(n) ? 0 : n; break; }
    case "cpf": p.cpf = somenteDigitos(v); break;
    case "cep": p.cep = somenteDigitos(v); break;
    case "uf": p.uf = v.toUpperCase().slice(0, 2); break;
    case "numeroComplemento": { const s = separarNumero(v); p.numero = s.numero; p.complemento = s.complemento; break; }
    case "numero": { const s = separarNumero(v); p.numero = s.numero || v; if (s.complemento && !p.complemento) p.complemento = s.complemento; break; }
    default: p[campo] = v;
  }
}

/** "Emitir (a) nota no nome de: Fulano" — quem paga não é o paciente. */
const EMITIR_NO_NOME = /emitir\b.*?\bnome\b(\s+de\b\s*:?|\s*:)?\s*(.*)$/i;

/** "RUA TAL, 770 - APTO 902" → rua, número e complemento. Sem número reconhecível, fica tudo na rua. */
function separarEndereco(p: PedidoNota) {
  const m = /^(.+?),\s*(\d+[a-z]?|s\/?n)\b[\s,;-]*(.*)$/i.exec(p.logradouro);
  if (p.numero || !m) return;
  p.logradouro = m[1].trim();
  p.numero = /^s/i.test(m[2]) ? "S/N" : m[2].toUpperCase();
  p.complemento ||= m[3].trim();
}

/**
 * Lê o pedido colado do WhatsApp (modelo "Rótulo: valor", uma informação por linha). Aceita a linha com o
 * prefixo da conversa copiada ("[10:13, 18/12/2026] Clínica: Valor: 350"), asteriscos e rótulos parecidos.
 * Devolve só o que reconheceu e quantos campos achou.
 */
export function lerPedidoWhatsApp(textoColado: string): { pedido: PedidoNota; reconhecidos: number } {
  const pedido = { ...PEDIDO_VAZIO };
  let reconhecidos = 0;
  let nomeNovo = false; // chegou um nome depois do último CPF?
  let nasObservacoes = false;
  const observacoes: string[] = [];
  /** O nome lido até aqui é o do paciente; quem paga ainda vai ser informado. */
  const trocarPagador = (nome: string) => {
    if (!pedido.paciente) {
      pedido.paciente = pedido.nome;
      pedido.cpfPaciente = pedido.cpf;
    }
    pedido.nome = nome;
    pedido.cpf = "";
    nomeNovo = !!nome;
  };
  for (const bruta of textoColado.split(/\r?\n/)) {
    const linha = bruta.replace(/^\s*\[[^\]]*\]\s*/, "").replace(/\*/g, "").trim();
    const outro = EMITIR_NO_NOME.exec(linha);
    if (outro) {
      const resto = outro[2].trim();
      if (!resto) continue;
      // Sem "de" ou ":" ("em nome da filha"), não dá para saber o nome: fica faltando, para a pessoa conferir.
      const m = /^(.*?)[\s,;:-]*(?:cpf[\s:]*)?(\d{3}\.?\d{3}\.?\d{3}[.-]?\d{2})?\s*$/i.exec(resto);
      trocarPagador(outro[1] ? (m?.[1] ?? resto).trim() : "");
      if (outro[1] && m?.[2]) pedido.cpf = somenteDigitos(m[2]);
      if (!outro[1]) observacoes.push(linha);
      reconhecidos++;
      continue;
    }
    if (/^observac(ao|oes)\s*:?$/.test(normalizarBusca(linha))) {
      nasObservacoes = true;
      continue;
    }
    const partes = linha.split(":");
    if (nasObservacoes && linha && !partes.slice(0, -1).some(campoDoRotulo)) observacoes.push(linha);
    if (partes.length < 2) continue;
    // "Rótulo: valor" ou "Remetente: Rótulo: valor".
    for (const i of [0, 1]) {
      if (partes.length < i + 2) break;
      const campo = campoDoRotulo(partes[i]);
      if (!campo) continue;
      const valor = partes.slice(i + 1).join(":");
      if (valor.trim()) {
        // Segundo CPF sem outro nome: é de outra pessoa, e o nome lido não pode sair com ele.
        if (campo === "cpf" && pedido.cpf && pedido.cpf !== somenteDigitos(valor) && !nomeNovo) trocarPagador("");
        atribuir(pedido, campo, valor);
        if (campo === "nome") nomeNovo = true;
        if (campo === "cpf") nomeNovo = false;
        reconhecidos++;
      }
      break;
    }
  }
  separarEndereco(pedido);
  pedido.observacao = [
    pedido.paciente && `Paciente: ${pedido.paciente}${pedido.cpfPaciente ? ` (CPF ${pedido.cpfPaciente})` : ""}`,
    pedido.local && `Local: ${pedido.local}`,
    pedido.observacao,
    ...observacoes,
  ].filter(Boolean).join(" · ");
  return { pedido, reconhecidos };
}

/** Uma linha da planilha modelo (cabeçalho → valor) vira pedido. Data do Excel chega como Date. */
export function pedidoDaLinha(linha: Record<string, unknown>): PedidoNota {
  const pedido = { ...PEDIDO_VAZIO };
  for (const [cabecalho, bruto] of Object.entries(linha)) {
    const campo = campoDoRotulo(cabecalho);
    if (!campo || bruto == null || bruto === "") continue;
    if (bruto instanceof Date) {
      if (campo === "data" && !Number.isNaN(bruto.getTime())) pedido.data = bruto.toISOString().slice(0, 10);
      continue;
    }
    if (typeof bruto === "number" && campo === "valor") {
      pedido.valor = bruto;
      continue;
    }
    atribuir(pedido, campo, String(bruto));
  }
  // CPF digitado na mesma célula do nome ("MARIA SOUZA 111.444.777-35") e coluna do CPF vazia.
  if (!pedido.cpf) {
    const m = /^(.*?)[\s,;:-]*(\d{3}\.?\d{3}\.?\d{3}-?\d{2}|\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})\s*$/.exec(pedido.nome);
    if (m) {
      pedido.nome = m[1].trim();
      pedido.cpf = somenteDigitos(m[2]);
    }
  }
  pedido.nome = pedido.nome.replace(/\s+/g, " ").trim();
  return pedido;
}

/** Linha "TOTAL" no fim da planilha (soma dos valores), que não é nota. */
export const ehLinhaDeTotal = (p: PedidoNota) => !p.cpf && /^(total|soma|subtotal)\b/.test(normalizarBusca(p.nome));

/** Linhas copiadas do Excel e coladas (colunas separadas por tabulação, cabeçalho na primeira linha). */
export function matrizColada(texto: string): string[][] {
  return texto.split(/\r?\n/).map((l) => l.split("\t"));
}

/** Problemas que impedem criar a nota a partir do pedido (para avisar antes de salvar). */
export function faltasDoPedido(p: PedidoNota): string[] {
  const f: string[] = [];
  if (!p.data) f.push("data");
  if (!(p.valor > 0)) f.push("valor");
  if (p.nome.trim().length < 2) f.push("nome");
  if (![11, 14].includes(p.cpf.length)) f.push("CPF");
  else if (p.cpf.length === 11 ? !cpfValido(p.cpf) : !cnpjValido(p.cpf)) f.push(p.cpf.length === 11 ? "CPF válido" : "CNPJ válido");
  return f;
}

const dataBR = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

/** Paciente e local guardados na observação pela leitura do pedido (para gerar a descrição de novo). */
export function pacienteDaObservacao(obs: string): { paciente: string; cpfPaciente: string; local: string } {
  const m = /(?:^| · )Paciente: (.+?)(?: \(CPF (\d{11})\))?(?= · |$)/.exec(obs);
  return { paciente: m?.[1] ?? "", cpfPaciente: m?.[2] ?? "", local: /(?:^| · )Local: (.+?)(?= · |$)/.exec(obs)?.[1] ?? "" };
}

/** Médico da lista da clínica (um por linha: "Dra. Nome Completo, CRM 0000-CE") pelo nome curto; null se nenhum ou mais de um servir. */
export function acharMedico(lista: string | null, nome: string): { nome: string; crm: string } | null {
  const palavras = (s: string) => normalizarBusca(s).split(/[^a-z]+/).filter((p) => p && !/^(dra?|a)$/.test(p));
  const procurado = palavras(nome);
  if (!procurado.length) return null;
  const achados = (lista ?? "").split(/\r?\n/).flatMap((linha) => {
    const m = /^(.+?)[\s,;/|-]*\bCRM\b[\s:-]*(.+)$/i.exec(linha.trim());
    const medico = { nome: (m?.[1] ?? linha).trim(), crm: m?.[2].trim() ?? "" };
    const dele = palavras(medico.nome);
    return procurado.every((p) => dele.includes(p)) ? [medico] : [];
  });
  return achados.length === 1 ? achados[0] : null;
}

type DadosDescricao = { medico: string; crm: string; data: string; local?: string; paciente?: string; cpfPaciente?: string };

/** Preenche o modelo de descrição da clínica: {medico}, {crm}, {data} (DD/MM/AAAA), {local}, {paciente} e {cpf_paciente}. Tudo em maiúsculas. */
export function montarDescricao(modelo: string, { medico, crm, data, local = "", paciente = "", cpfPaciente = "" }: DadosDescricao): string {
  // Sem o dado, sai o trecho inteiro (não fica "CRM:" vazio na nota).
  let base = crm.trim() ? modelo : modelo.replace(/\s*[/|,-]?\s*CRM\s*:?\s*\{crm\}/gi, "");
  if (!local.trim()) base = base.replace(/(\s*em ambiente)?\s*\{local\}/gi, "");
  if (!paciente.trim()) base = base.replace(/\s*(paciente\s*:?\s*)?\{paciente\}/gi, "");
  if (!cpfPaciente.trim()) base = base.replace(/\s*(CPF\s*:?\s*)?\{cpf_paciente\}/gi, "");
  // "pelo/pela {medico}" acompanha o Dr./Dra.
  const titulo = /^dr(a?)\b/i.exec(medico.trim());
  if (titulo) base = base.replace(/\bpel[oa]\s+\{medico\}/gi, `pel${titulo[1] ? "a" : "o"} {medico}`);
  return base
    .replace(/\{local\}/gi, local.trim())
    .replace(/\{paciente\}/gi, () => paciente.trim())
    .replace(/\{cpf_paciente\}/gi, cpfPaciente.length === 11 ? formatarCpf(cpfPaciente) : cpfPaciente)
    .replace(/\{medico\}/gi, medico.trim())
    .replace(/\{crm\}/gi, crm.trim())
    .replace(/\{data\}/gi, dataBR(data))
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

// Regime tributário da clínica: tela da clínica e prévia da nota.
export const OPCOES_SIMPLES = [
  { valor: "3", rotulo: "Simples Nacional — ME/EPP" },
  { valor: "2", rotulo: "Simples Nacional — MEI" },
  { valor: "1", rotulo: "Não optante (Lucro Presumido/Real)" },
];
/** Padrões de IBS/CBS conferidos em notas emitidas no site do Emissor Nacional. */
export const PADRAO_IBS_SAUDE = { classificacao: "200029", indicador: "030101" };
export const OPCOES_IBS_CBS = [
  { valor: "nenhum", rotulo: "Não informar na nota", descricao: "Só para o Simples Nacional" },
  { valor: "saude", rotulo: "Saúde e odontologia", descricao: "Redução de 60% (200029 / 030101)" },
  { valor: "outro", rotulo: "Outro (digitar os códigos)" },
];
export const OPCOES_APURACAO = [
  { valor: "1", rotulo: "Federais e ISS pelo Simples Nacional" },
  { valor: "2", rotulo: "Federais pelo Simples; ISS fora do Simples" },
  { valor: "3", rotulo: "Federais e ISS fora do Simples" },
];
export const OPCOES_REGIME_ESPECIAL = [
  { valor: "0", rotulo: "Nenhum" },
  { valor: "1", rotulo: "Ato cooperado (cooperativa)" },
  { valor: "2", rotulo: "Estimativa" },
  { valor: "3", rotulo: "Microempresa municipal" },
  { valor: "4", rotulo: "Notário ou registrador" },
  { valor: "5", rotulo: "Profissional autônomo" },
  { valor: "6", rotulo: "Sociedade de profissionais" },
];

/** Confirmação de "Marcar como cancelada" (lista e tela da nota). */
export const AVISO_CANCELADA = "Use só se a nota já foi cancelada direto no Portal Nacional: aqui muda apenas a situação no Steto. Ela sai do faturamento, e não dá para desfazer.";

/** Endereço pelo CEP (ViaCEP). null se o CEP não existir ou o serviço falhar. */
export async function buscarCep(cep: string): Promise<{ logradouro: string; bairro: string; cidade: string; uf: string; codigoMunicipio: string } | null> {
  const d = somenteDigitos(cep);
  if (d.length !== 8) return null;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string; ibge?: string };
    if (j.erro || !j.ibge) return null;
    return { logradouro: j.logradouro ?? "", bairro: j.bairro ?? "", cidade: j.localidade ?? "", uf: j.uf ?? "", codigoMunicipio: j.ibge };
  } catch {
    return null;
  }
}

export const SITUACOES_NOTA = {
  rascunho: "Rascunho",
  pronta: "Pronta para emitir",
  enviando: "Enviando",
  emitida: "Emitida",
  recusada: "Recusada",
  cancelada: "Cancelada",
} as const;
export type SituacaoNota = keyof typeof SITUACOES_NOTA;
