// Notas fiscais (NFS-e Nacional): clínicas emitentes, tomadores e notas. A emissão e o certificado
// passam pela Edge Function `nfse` (precisa do certificado A1, que nunca chega ao navegador); o PDF é desenhado no app.
import { z } from "zod";
import { erroHttp, rota } from "@/api/client";
import { contar } from "@/api/contagem";
import { nfse } from "@/api/funcoes";
import { lerConsulta, listarNoBanco, type Campos } from "@/api/listagem";
import { supabase } from "@/api/supabase";
import type { EmitenteNfse, ErroPortalNfse, FaturamentoNfse, ListaNotasNfse, NotaNfse, OpcaoApi, ResultadoEmissaoNfse, ResumoNotasNfse, TomadorNfse } from "@/api/types";
import { executarEmMassa, validar } from "@/api/validacao";
import type { DadosDanfse } from "@/lib/danfse-campos";
import type { Tables } from "@/lib/database.types";
import { formatarDocumento } from "@/lib/format";
import { cnpjValido, cpfValido, somenteDigitos } from "@/lib/mascaras";

// ── Emitentes ─────────────────────────────────────────────────────────────

const emitenteParaResposta = (e: Tables<"nfse_emitentes">): EmitenteNfse => ({
  id: e.id,
  cnpj: e.cnpj,
  razaoSocial: e.razao_social,
  nomeFantasia: e.nome_fantasia,
  inscricaoMunicipal: e.inscricao_municipal,
  email: e.email,
  telefone: e.telefone,
  cep: e.cep,
  logradouro: e.logradouro,
  numero: e.numero,
  complemento: e.complemento,
  bairro: e.bairro,
  codigoMunicipio: e.codigo_municipio,
  municipio: e.municipio,
  uf: e.uf,
  opSimples: e.op_simples as 1 | 2 | 3,
  regimeApuracaoSn: e.regime_apuracao_sn,
  regimeEspecial: e.regime_especial,
  codigoTributacaoNacional: e.codigo_tributacao_nacional,
  codigoTributacaoMunicipal: e.codigo_tributacao_municipal,
  codigoNbs: e.codigo_nbs,
  classificacaoIbsCbs: e.classificacao_ibs_cbs,
  indicadorOperacao: e.indicador_operacao,
  aliquotaSimples: e.aliquota_simples === null ? null : Number(e.aliquota_simples),
  tribFederal: e.trib_federal === null ? null : Number(e.trib_federal),
  tribEstadual: e.trib_estadual === null ? null : Number(e.trib_estadual),
  tribMunicipal: e.trib_municipal === null ? null : Number(e.trib_municipal),
  descricaoModelo: e.descricao_modelo,
  medicoPadrao: e.medico_padrao,
  crmPadrao: e.crm_padrao,
  medicos: e.medicos,
  ambiente: e.ambiente as EmitenteNfse["ambiente"],
  serieDps: e.serie_dps,
  certificado: e.certificado_validade ? { titular: e.certificado_titular, validade: e.certificado_validade, enviadoEm: e.certificado_enviado_em } : null,
  status: e.status as EmitenteNfse["status"],
});

const opcional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const digitosOpcionais = (re: RegExp, msg: string) =>
  z.string().nullish().transform((v) => (v ? somenteDigitos(v) : null)).refine((v) => v === null || re.test(v), msg);

const emitenteSchema = z.object({
  cnpj: z.string().max(18).transform(somenteDigitos).refine(cnpjValido, "CNPJ inválido. Confira os números."),
  razaoSocial: z.string().trim().min(2, "Informe a razão social.").max(200),
  nomeFantasia: opcional(200),
  inscricaoMunicipal: opcional(15),
  email: opcional(200),
  telefone: opcional(20),
  cep: digitosOpcionais(/^\d{8}$/, "CEP inválido."),
  logradouro: opcional(200),
  numero: opcional(20),
  complemento: opcional(100),
  bairro: opcional(100),
  codigoMunicipio: z.string().transform(somenteDigitos).refine((v) => /^\d{7}$/.test(v), "Código IBGE do município inválido (7 dígitos). Preencha pelo CEP."),
  municipio: z.string().trim().min(2, "Informe o município.").max(100),
  uf: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "UF inválida."),
  opSimples: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  regimeApuracaoSn: z.number().int().min(1).max(3).nullable(),
  regimeEspecial: z.number().int(),
  codigoTributacaoNacional: z.string().transform(somenteDigitos).refine((v) => /^\d{6}$/.test(v), "Código de tributação nacional: 6 dígitos (ex.: 040301)."),
  codigoTributacaoMunicipal: digitosOpcionais(/^\d{3}$/, "Código de tributação municipal: 3 dígitos."),
  codigoNbs: digitosOpcionais(/^\d{9}$/, "Código NBS: 9 dígitos."),
  classificacaoIbsCbs: digitosOpcionais(/^\d{6}$/, "Classificação tributária do IBS/CBS: 6 dígitos (ex.: 200029)."),
  indicadorOperacao: digitosOpcionais(/^\d{6}$/, "Indicador da operação: 6 dígitos (ex.: 030101)."),
  aliquotaSimples: z.number().min(0).max(99.99).nullable(),
  tribFederal: z.number().min(0).max(99.99).nullable(),
  tribEstadual: z.number().min(0).max(99.99).nullable(),
  tribMunicipal: z.number().min(0).max(99.99).nullable(),
  descricaoModelo: z.string().trim().min(5, "Informe o modelo da descrição.").max(1000),
  medicoPadrao: opcional(200),
  crmPadrao: opcional(30),
  medicos: opcional(5000),
  ambiente: z.enum(["homologacao", "producao"]),
  serieDps: z.number().int().min(1).max(49999),
  status: z.enum(["ativo", "inativo"]),
}).superRefine((d, ctx) => {
  if (d.opSimples === 3 && !d.regimeApuracaoSn) ctx.addIssue({ code: "custom", message: "Informe o regime de apuração do Simples Nacional." });
  if (d.opSimples === 3 && d.aliquotaSimples === null) ctx.addIssue({ code: "custom", message: "Informe a alíquota do Simples (%): vai em toda nota de ME/EPP." });
  if (d.opSimples === 1 && (d.tribFederal === null || d.tribEstadual === null || d.tribMunicipal === null))
    ctx.addIssue({ code: "custom", message: "Clínica fora do Simples: informe os tributos aproximados (%) federal, estadual e municipal (use 0 se não houver)." });
  if (!d.classificacaoIbsCbs !== !d.indicadorOperacao) ctx.addIssue({ code: "custom", message: "IBS/CBS: informe a classificação tributária e o indicador da operação juntos." });
  else if (d.classificacaoIbsCbs && !d.codigoNbs) ctx.addIssue({ code: "custom", message: "IBS/CBS: informe também o código NBS." });
  else if (d.opSimples === 1 && !d.classificacaoIbsCbs) ctx.addIssue({ code: "custom", message: "Clínica fora do Simples: informe a classificação tributária e o indicador da operação do IBS/CBS." });
});

const emitenteParaBanco = (d: z.infer<typeof emitenteSchema>) => ({
  cnpj: d.cnpj, razao_social: d.razaoSocial, nome_fantasia: d.nomeFantasia, inscricao_municipal: d.inscricaoMunicipal, email: d.email, telefone: d.telefone,
  cep: d.cep, logradouro: d.logradouro, numero: d.numero, complemento: d.complemento, bairro: d.bairro, codigo_municipio: d.codigoMunicipio,
  municipio: d.municipio, uf: d.uf, op_simples: d.opSimples, regime_apuracao_sn: d.opSimples === 3 ? d.regimeApuracaoSn : null,
  regime_especial: d.regimeEspecial, codigo_tributacao_nacional: d.codigoTributacaoNacional, codigo_tributacao_municipal: d.codigoTributacaoMunicipal,
  codigo_nbs: d.codigoNbs, classificacao_ibs_cbs: d.classificacaoIbsCbs, indicador_operacao: d.indicadorOperacao, aliquota_simples: d.opSimples === 3 ? d.aliquotaSimples : null,
  trib_federal: d.opSimples === 1 ? d.tribFederal : null, trib_estadual: d.opSimples === 1 ? d.tribEstadual : null, trib_municipal: d.opSimples === 1 ? d.tribMunicipal : null, descricao_modelo: d.descricaoModelo, medico_padrao: d.medicoPadrao, crm_padrao: d.crmPadrao, medicos: d.medicos,
  ambiente: d.ambiente, serie_dps: d.serieDps, status: d.status,
});

async function carregarEmitente(id: string) {
  const { data, error } = await supabase.from("nfse_emitentes").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw erroHttp(404, "Clínica não encontrada.");
  return emitenteParaResposta(data);
}

const traduzirErroBanco = (error: { code?: string; message?: string }) => {
  if (error.code === "23505") return erroHttp(409, "Já existe uma clínica com este CNPJ.");
  if (error.code === "22023") return erroHttp(400, error.message ?? "Dados inválidos.");
  return error;
};

rota("GET", "/nfse/emitentes", async (): Promise<EmitenteNfse[]> => {
  const { data, error } = await supabase.from("nfse_emitentes").select("*").order("razao_social");
  if (error) throw error;
  return data.map(emitenteParaResposta);
});

rota("GET", "/nfse/emitentes/opcoes", async (): Promise<OpcaoApi[]> => {
  const { data, error } = await supabase.from("nfse_emitentes").select("id, razao_social, nome_fantasia, cnpj").eq("status", "ativo").order("razao_social");
  if (error) throw error;
  return data.map((e) => ({ valor: e.id, rotulo: e.nome_fantasia || e.razao_social, descricao: formatarDocumento(e.cnpj) }));
});

rota("GET", "/nfse/emitentes/:id", ({ params }) => carregarEmitente(params.id));

/** Faturamento por mês (NFS-e emitidas em produção). O banco recusa quem não é administrador. */
rota("GET", "/nfse/faturamento", async ({ query }): Promise<FaturamentoNfse> => {
  const ano = validar(z.coerce.number().int().min(2020).max(2100), query.get("ano") ?? new Date().getFullYear(), "Ano inválido.");
  const emitente = query.get("emitente");
  const [{ data: linhas, error }, { data: emitentes, error: e2 }] = await Promise.all([
    supabase.rpc("nfse_faturamento", { p_ano: ano }),
    supabase.from("nfse_emitentes").select("id, razao_social, nome_fantasia, aliquota_simples").order("razao_social"),
  ]);
  if (error) throw error.code === "42501" ? erroHttp(403, "Só administradores veem o faturamento.") : error;
  if (e2) throw e2;
  const aliquota = new Map(emitentes.map((e) => [e.id, e.aliquota_simples === null ? null : Number(e.aliquota_simples)]));
  const doRecorte = (linhas ?? []).filter((l) => !emitente || l.emitente_id === emitente);
  const simples = (id: string, total: number) => Math.round(total * (aliquota.get(id) ?? 0)) / 100;
  const meses = Array.from({ length: 12 }, (_, i) => {
    const doMes = doRecorte.filter((l) => l.mes === i + 1);
    return {
      mes: i + 1,
      quantidade: doMes.reduce((s, l) => s + Number(l.quantidade), 0),
      total: doMes.reduce((s, l) => s + Number(l.total), 0),
      simplesEstimado: doMes.reduce((s, l) => s + simples(l.emitente_id, Number(l.total)), 0),
    };
  });
  const clinicas = emitentes
    .filter((e) => !emitente || e.id === emitente)
    .map((e) => {
      const dela = doRecorte.filter((l) => l.emitente_id === e.id);
      const total = dela.reduce((s, l) => s + Number(l.total), 0);
      return {
        emitenteId: e.id, nome: e.nome_fantasia || e.razao_social, aliquotaSimples: aliquota.get(e.id) ?? null,
        quantidade: dela.reduce((s, l) => s + Number(l.quantidade), 0), total, simplesEstimado: simples(e.id, total),
      };
    })
    .sort((a, b) => b.total - a.total);
  return { ano, meses, clinicas };
});

rota("POST", "/nfse/emitentes", async ({ corpo }) => {
  const d = validar(emitenteSchema, corpo);
  if (d.ambiente === "producao") throw erroHttp(400, "Cadastre a clínica em homologação, envie o certificado e teste antes de passar para produção.");
  const { data, error } = await supabase.from("nfse_emitentes").insert(emitenteParaBanco(d)).select("*").single();
  if (error) throw traduzirErroBanco(error);
  return emitenteParaResposta(data);
});

rota("PATCH", "/nfse/emitentes/:id", async ({ params, corpo }) => {
  const d = validar(emitenteSchema, corpo);
  const { data, error } = await supabase.from("nfse_emitentes").update(emitenteParaBanco(d)).eq("id", params.id).select("*").maybeSingle();
  if (error) throw traduzirErroBanco(error);
  if (!data) throw erroHttp(404, "Clínica não encontrada.");
  return emitenteParaResposta(data);
});

rota("POST", "/nfse/emitentes/:id/certificado", async ({ params, corpo }) => {
  const d = validar(z.object({ pfxBase64: z.string().min(10).max(200_000), senha: z.string().max(200) }), corpo, "Arquivo do certificado inválido.");
  return nfse<{ titular: string; validade: string }>({ acao: "certificado", emitenteId: params.id, ...d });
});

rota("POST", "/nfse/emitentes/:id/testar", ({ params }) => nfse<{ ok: boolean; mensagem: string; detalhe?: ErroPortalNfse[] }>({ acao: "testar", emitenteId: params.id }));

// ── Tomadores ─────────────────────────────────────────────────────────────

const tomadorParaResposta = (t: Tables<"nfse_tomadores">): TomadorNfse => ({
  id: t.id, documento: t.documento, nome: t.nome, email: t.email, cep: t.cep, logradouro: t.logradouro, numero: t.numero,
  complemento: t.complemento, bairro: t.bairro, codigoMunicipio: t.codigo_municipio, municipio: t.municipio, uf: t.uf,
});

/** Tomador já atendido pela clínica (para preencher o resto ao digitar o CPF). */
rota("GET", "/nfse/tomadores/busca", async ({ query }): Promise<TomadorNfse | null> => {
  const emitente = validar(z.uuid(), query.get("emitente"), "Clínica inválida.");
  const documento = somenteDigitos(query.get("documento") ?? "");
  if (![11, 14].includes(documento.length)) return null;
  const { data, error } = await supabase.from("nfse_tomadores").select("*").eq("emitente_id", emitente).eq("documento", documento).maybeSingle();
  if (error) throw error;
  return data ? tomadorParaResposta(data) : null;
});

// ── Notas ─────────────────────────────────────────────────────────────────

type LinhaNota = Tables<"nfse_notas"> & { emitente: { razao_social: string; nome_fantasia: string | null; cnpj: string } | null };
const SELECT_NOTA = "*, emitente:nfse_emitentes(razao_social, nome_fantasia, cnpj)";

const notaParaResposta = (n: LinhaNota): NotaNfse => ({
  id: n.id,
  emitenteId: n.emitente_id,
  emitente: n.emitente ? { razaoSocial: n.emitente.razao_social, nomeFantasia: n.emitente.nome_fantasia, cnpj: n.emitente.cnpj } : null,
  tomador: {
    id: n.tomador_id, documento: n.tomador_documento, nome: n.tomador_nome, email: n.tomador_email, cep: n.tomador_cep, logradouro: n.tomador_logradouro,
    numero: n.tomador_numero, complemento: n.tomador_complemento, bairro: n.tomador_bairro, codigoMunicipio: n.tomador_codigo_municipio,
    municipio: n.tomador_municipio, uf: n.tomador_uf,
  },
  dataServico: n.data_servico,
  competencia: n.competencia,
  valor: Number(n.valor),
  descricao: n.descricao,
  observacao: n.observacao,
  origem: n.origem as NotaNfse["origem"],
  status: n.status as NotaNfse["status"],
  ambiente: n.ambiente as NotaNfse["ambiente"],
  numeroDps: n.numero_dps,
  chaveAcesso: n.chave_acesso,
  numeroNfse: n.numero_nfse,
  emitidaEm: n.emitida_em,
  erros: (n.erros as ErroPortalNfse[] | null) ?? null,
  criadoEm: n.created_at,
});

export const CAMPOS_NOTAS_NFSE: Campos = {
  tomadorNome: { coluna: "tomador_nome", tipo: "texto", busca: "texto" },
  tomadorDocumento: { coluna: "tomador_documento", tipo: "texto", busca: "digitos" },
  numeroNfse: { coluna: "numero_nfse", tipo: "texto", busca: "texto" },
  descricao: { coluna: "descricao", tipo: "texto" },
  dataServico: { coluna: "data_servico", tipo: "data" },
  valor: { coluna: "valor", tipo: "moeda" },
  status: { coluna: "status", tipo: "opcoes" },
  origem: { coluna: "origem", tipo: "opcoes" },
  emitidaEm: { coluna: "emitida_em", tipo: "data", instante: true },
  criadoEm: { coluna: "created_at", tipo: "data", instante: true },
};

const RECORTES = ["rascunho", "pronta", "emitida", "recusada"] as const;

rota("GET", "/nfse/notas", async ({ query }): Promise<ListaNotasNfse> => {
  const consulta = lerConsulta(query, CAMPOS_NOTAS_NFSE, "-criadoEm");
  const recorte = validar(z.enum(RECORTES).optional(), query.get("recorte") ?? undefined, "Recorte inválido.");
  const emitente = validar(z.uuid().optional(), query.get("emitente") ?? undefined, "Clínica inválida.");
  const { itens, meta } = await listarNoBanco<LinhaNota>(() => {
    let q = supabase.from("nfse_notas").select(SELECT_NOTA, { count: "exact" });
    if (recorte === "pronta") q = q.in("status", ["pronta", "enviando"]);
    else if (recorte) q = q.eq("status", recorte);
    if (emitente) q = q.eq("emitente_id", emitente);
    return q as never;
  }, consulta);
  return { notas: itens.map(notaParaResposta), meta };
});

/** Totais do cabeçalho e das abas; com `?emitente=`, só os daquela clínica. */
rota("GET", "/nfse/notas/resumo", async ({ query }): Promise<ResumoNotasNfse> => {
  const emitente = validar(z.uuid().optional(), query.get("emitente") ?? undefined, "Clínica inválida.");
  const daClinica = (q: any) => (emitente ? q.eq("emitente_id", emitente) : q);
  const status = (s: string) => (q: any) => daClinica(q).eq("status", s);
  const inicioMes = new Date();
  inicioMes.setDate(1);
  const mes = inicioMes.toISOString().slice(0, 7);
  let emitidasNoMes = supabase.from("nfse_notas").select("valor").eq("status", "emitida").gte("emitida_em", `${mes}-01T03:00:00Z`);
  if (emitente) emitidasNoMes = emitidasNoMes.eq("emitente_id", emitente);
  const [total, rascunho, pronta, enviando, emitida, recusada, emitidasMes] = await Promise.all([
    contar("nfse_notas", daClinica), contar("nfse_notas", status("rascunho")), contar("nfse_notas", status("pronta")), contar("nfse_notas", status("enviando")),
    contar("nfse_notas", status("emitida")), contar("nfse_notas", status("recusada")),
    emitidasNoMes.limit(5000),
  ]);
  if (emitidasMes.error) throw emitidasMes.error;
  const valorEmitidoMes = emitidasMes.data.reduce((s, n) => s + Number(n.valor), 0);
  return { total, rascunho, pronta: pronta + enviando, enviando, emitida, recusada, valorEmitidoMes };
});

rota("GET", "/nfse/notas/:id", async ({ params }) => {
  const { data, error } = await supabase.from("nfse_notas").select(SELECT_NOTA).eq("id", params.id).maybeSingle();
  if (error) throw error;
  if (!data) throw erroHttp(404, "Nota não encontrada.");
  return notaParaResposta(data as LinhaNota);
});

const notaSchema = z.object({
  emitenteId: z.uuid("Escolha a clínica."),
  tomador: z.object({
    documento: z.string().transform(somenteDigitos).refine((v) => (v.length === 11 ? cpfValido(v) : v.length === 14 && cnpjValido(v)), "CPF/CNPJ de quem paga inválido."),
    nome: z.string().trim().min(2, "Informe o nome de quem paga.").max(300),
    email: opcional(200),
    cep: digitosOpcionais(/^\d{8}$/, "CEP inválido."),
    logradouro: opcional(200),
    numero: opcional(20),
    complemento: opcional(100),
    bairro: opcional(100),
    codigoMunicipio: digitosOpcionais(/^\d{7}$/, "Código do município inválido."),
    municipio: opcional(100),
    uf: z.string().trim().toUpperCase().nullish().transform((v) => v || null).refine((v) => v === null || /^[A-Z]{2}$/.test(v), "UF inválida."),
  }),
  dataServico: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da consulta."),
  valor: z.number().positive("Informe o valor.").max(999_999_999),
  descricao: z.string().trim().min(1, "Informe a descrição do serviço.").max(2000),
  observacao: opcional(1000),
  origem: z.enum(["manual", "whatsapp", "planilha"]).default("manual"),
  status: z.enum(["rascunho", "pronta"]),
}).refine((d) => d.dataServico <= new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10), "A data da consulta não pode ser no futuro.");

type DadosNota = z.infer<typeof notaSchema>;

/** Guarda (ou atualiza) o tomador da clínica para a próxima nota já vir preenchida. */
async function guardarTomador(d: DadosNota): Promise<string | null> {
  const t = d.tomador;
  const { data, error } = await supabase
    .from("nfse_tomadores")
    .upsert({
      emitente_id: d.emitenteId, documento: t.documento, nome: t.nome,
      // Pedido sem e-mail ou sem CEP não apaga o que já estava guardado.
      ...(t.email && { email: t.email }),
      ...(t.cep && {
        cep: t.cep, logradouro: t.logradouro, numero: t.numero, complemento: t.complemento, bairro: t.bairro,
        codigo_municipio: t.codigoMunicipio, municipio: t.municipio, uf: t.uf,
      }),
    }, { onConflict: "emitente_id,documento" })
    .select("id")
    .single();
  // O cadastro do tomador é conveniência: se falhar, a nota segue com os dados copiados nela.
  return error ? null : data.id;
}

const notaParaBanco = (d: DadosNota, tomadorId: string | null) => ({
  emitente_id: d.emitenteId, tomador_id: tomadorId, tomador_documento: d.tomador.documento, tomador_nome: d.tomador.nome, tomador_email: d.tomador.email,
  tomador_cep: d.tomador.cep, tomador_logradouro: d.tomador.logradouro, tomador_numero: d.tomador.numero, tomador_complemento: d.tomador.complemento,
  tomador_bairro: d.tomador.bairro, tomador_codigo_municipio: d.tomador.codigoMunicipio, tomador_municipio: d.tomador.municipio, tomador_uf: d.tomador.uf,
  data_servico: d.dataServico, competencia: d.dataServico, valor: d.valor, descricao: d.descricao, observacao: d.observacao, origem: d.origem, status: d.status,
});

const traduzirErroNota = (error: { code?: string; message?: string }) =>
  error.code === "22023" || error.code === "23503" ? erroHttp(400, error.message ?? "Dados inválidos.") : error;

async function criarNota(corpo: unknown) {
  const d = validar(notaSchema, corpo);
  const tomadorId = await guardarTomador(d);
  const { data, error } = await supabase.from("nfse_notas").insert(notaParaBanco(d, tomadorId)).select(SELECT_NOTA).single();
  if (error) throw traduzirErroNota(error);
  return notaParaResposta(data as LinhaNota);
}

rota("POST", "/nfse/notas", ({ corpo }) => criarNota(corpo));

/** Várias notas de uma vez (planilha). Cada uma é validada sozinha; as com problema voltam em `falhas`. */
rota("POST", "/nfse/notas/lote", async ({ corpo }) => {
  const { notas } = validar(z.object({ notas: z.array(z.unknown()).min(1, "Nenhuma nota.").max(500, "No máximo 500 notas por vez.") }), corpo);
  const falhas: { linha: number; erro: string }[] = [];
  const ids: string[] = [];
  for (let i = 0; i < notas.length; i++) {
    try {
      ids.push((await criarNota(notas[i])).id);
    } catch (e) {
      falhas.push({ linha: i, erro: e instanceof Error ? e.message : "Erro desconhecido." });
    }
  }
  return { feitas: ids.length, ids, falhas };
});

rota("PATCH", "/nfse/notas/:id", async ({ params, corpo }) => {
  const d = validar(notaSchema, corpo);
  const tomadorId = await guardarTomador(d);
  const { data, error } = await supabase.from("nfse_notas").update(notaParaBanco(d, tomadorId)).eq("id", params.id).select(SELECT_NOTA).maybeSingle();
  if (error) throw traduzirErroNota(error);
  if (!data) throw erroHttp(404, "Nota não encontrada.");
  return notaParaResposta(data as LinhaNota);
});

async function mudarSituacao(id: string, status: "rascunho" | "pronta") {
  const { error, count } = await supabase.from("nfse_notas").update({ status }, { count: "exact" }).eq("id", id).in("status", ["rascunho", "pronta", "recusada"]);
  if (error) throw traduzirErroNota(error);
  if (!count) throw erroHttp(409, "Esta nota já foi enviada ao portal.");
}

async function excluirNota(id: string) {
  const { error, count } = await supabase.from("nfse_notas").delete({ count: "exact" }).eq("id", id);
  if (error) throw traduzirErroNota(error);
  if (!count) throw erroHttp(404, "Nota não encontrada.");
}

/** A nota já foi cancelada no Portal Nacional: aqui só muda a situação no Steto. */
async function marcarCancelada(id: string) {
  const { error } = await supabase.rpc("nfse_marcar_cancelada", { p_nota: id });
  if (error) throw traduzirErroNota(error);
}

const emMassaSchema = z.object({
  acao: z.enum(["pronta", "rascunho", "excluir", "cancelada"]),
  ids: z.array(z.uuid()).min(1, "Selecione ao menos uma nota.").max(500, "No máximo 500 por vez."),
});

rota("POST", "/nfse/notas/em-massa", async ({ corpo }) => {
  const { acao, ids } = validar(emMassaSchema, corpo);
  return executarEmMassa(ids, (id) => (acao === "excluir" ? excluirNota(id) : acao === "cancelada" ? marcarCancelada(id) : mudarSituacao(id, acao)));
});

/** Emite no portal (até 20 por chamada; a tela chama em lotes). */
rota("POST", "/nfse/notas/emitir", async ({ corpo }): Promise<ResultadoEmissaoNfse> => {
  const { ids } = validar(z.object({ ids: z.array(z.uuid()).min(1, "Selecione ao menos uma nota.").max(20) }), corpo);
  return nfse<ResultadoEmissaoNfse>({ acao: "emitir", notaIds: ids });
});

/** Cancela a nota na Receita (não tem volta). O portal pode recusar: prazo e regras são de cada prefeitura. */
rota("POST", "/nfse/notas/:id/cancelar", async ({ params, corpo }) => {
  const d = validar(z.object({
    motivo: z.union([z.literal(1), z.literal(2), z.literal(9)], "Escolha o motivo do cancelamento."),
    justificativa: z.string().trim().min(15, "Escreva a justificativa com pelo menos 15 letras.").max(255, "A justificativa pode ter até 255 letras."),
  }), corpo);
  return nfse<{ status: "cancelada" }>({ acao: "cancelar", notaId: params.id, ...d });
});

/** O que o PDF (DANFSe) precisa: o XML devolvido pelo portal e guardado na emissão. O desenho é feito no navegador. */
rota("GET", "/nfse/notas/:id/danfse", async ({ params }): Promise<DadosDanfse> => {
  const { data, error } = await supabase.from("nfse_notas")
    .select("status, tomador_codigo_municipio, tomador_municipio, documentos:nfse_documentos(xml_nfse)").eq("id", params.id).maybeSingle();
  if (error) throw traduzirErroNota(error);
  if (!data) throw erroHttp(404, "Nota não encontrada.");
  const doc = data.documentos as unknown as { xml_nfse: string | null } | { xml_nfse: string | null }[] | null;
  const xml = (Array.isArray(doc) ? doc[0] : doc)?.xml_nfse;
  if (!xml) throw erroHttp(404, "O arquivo desta nota não está guardado no Steto. Baixe o PDF no Portal Nacional.");
  return { xml, cancelada: data.status === "cancelada", tomador: { codigoMunicipio: data.tomador_codigo_municipio, municipio: data.tomador_municipio } };
});
