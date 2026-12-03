// Migração Base44 → Stetov2 (Supabase).
//
//   Relatório (só leitura):  node --env-file=.env.local --env-file=.env.migracao.local scripts/migracao/base44.mjs
//   Gravar:                  ... scripts/migracao/base44.mjs --gravar
//
// Lê o JSON exportado pela função exportarDados (fora do repositório) e a chave service_role de .env.migracao.local.
// Ao gravar: apaga os dados de teste da empresa Steto, recria os usuários do Base44 (senha temporária, troca no 1º acesso)
// e copia tudo guardando o id antigo em legacy_id. Pode rodar de novo: grava por legacy_id (upsert).
// O gatilho de auditoria deve estar desligado durante a gravação (feito à parte, em SQL).
import { createClient } from "@supabase/supabase-js";
import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const ARQUIVO = process.env.BASE44_EXPORT ?? "/Users/angelo/steto/migracao-base44/base44-export.json";
const SENHAS = "/Users/angelo/steto/migracao-base44/senhas-temporarias.txt";
const GRAVAR = process.argv.includes("--gravar");
const INCLUIR_TESTE = process.argv.includes("--incluir-empresa-teste");
// Papel dos usuários migrados: segue o role do Base44 (admin → admin, qualquer outro → usuario).
// --papel=usuario cria todos como usuario (quem já existe no Stetov2 mantém o papel atual).
const PAPEL = (process.argv.find((a) => a.startsWith("--papel=")) ?? "--papel=auto").slice(8);
const papelDe = (u) => (PAPEL === "usuario" || u.role !== "admin" ? "usuario" : "admin");
// Usuários do Base44 que não serão criados (ex.: --sem-usuario=a@b.com,c@d.com); o que eles lançaram fica sem autor.
const SEM_USUARIO = new Set((process.argv.find((a) => a.startsWith("--sem-usuario=")) ?? "--sem-usuario=").slice(14).toLowerCase().split(",").filter(Boolean));

const url = process.env.VITE_SUPABASE_URL;
const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !chave) throw new Error("Faltam VITE_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY.");
const sb = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });

const { dados: D } = JSON.parse(readFileSync(ARQUIVO, "utf8"));
const avisos = [];
const avisar = (grupo, msg) => avisos.push([grupo, msg]);

// ── Conversões ──────────────────────────────────────────────────────────
const digitos = (v) => (v ?? "").replace(/\D/g, "");
const texto = (v) => {
  const t = (v ?? "").toString().trim();
  return t && t !== "null" ? t : null;
};
const centavos = (v) => Math.round(((v || 0) + Number.EPSILON) * 100) / 100;
const pct = (v) => Math.round(((v || 0) + Number.EPSILON) * 1000) / 1000;
const sem = (s) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** "DD/MM/AAAA" → "AAAA-MM-DD". Corrige ano digitado com 3 dígitos (026/206/0265 → 2026). */
function data(v, onde) {
  const t = texto(v);
  if (!t) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{3,4})$/.exec(t);
  if (!m) return avisar("Datas", `${onde}: "${t}" não é uma data; ficou vazia`), null;
  let [, dia, mes, ano] = m;
  if (!/^20\d\d$/.test(ano)) {
    const corrigido = ["026", "206", "0265"].includes(ano) ? "2026" : null;
    if (!corrigido) return avisar("Datas", `${onde}: ano "${ano}" inválido; ficou vazia`), null;
    avisar("Datas", `${onde}: "${t}" corrigida para ${dia}/${mes}/${corrigido}`);
    ano = corrigido;
  }
  const d = new Date(`${ano}-${mes}-${dia}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(dia)) return avisar("Datas", `${onde}: "${dia}/${mes}/${ano}" não existe; ficou vazia`), null;
  return `${ano}-${mes}-${dia}`;
}

/** Competência "MM/AAAA" ou "DD/MM/AAAA" → "AAAA-MM-01". */
function competencia(v) {
  const m = /^(?:\d{2}\/)?(\d{2})\/(\d{4})$/.exec((v ?? "").trim());
  return m ? `${m[2]}-${m[1]}-01` : null;
}

const BANCOS = {
  "001": "Banco do Brasil", "104": "Caixa Econômica Federal", "237": "Bradesco", "341": "Itaú", "033": "Santander",
  "260": "Nubank", "077": "Banco Inter", "336": "C6 Bank", "102": "XP Investimentos", "323": "Mercado Pago",
  "748": "Sicredi", "403": "Banco Cora", "070": "Banco de Brasília (BRB)",
};
const APELIDOS = {
  brasil: "001", "banco do brasil": "001", "bnaco do brasil": "001", "banco c6 s.a": "336", nubank: "260",
  "caixa economica": "104", "caixa economica federal": "104", "banco regional de brasilia": "070", bradesco: "237",
  itau: "341", "banco xp": "102", "mercado pago": "323", sicred: "748", bansicred: "748", sicredi: "748",
  santander: "033", "cora - 403": "403", "cora 403": "403",
};
/** Nome livre do banco → "341 · Itaú" (o formato do Stetov2). Desconhecido fica como veio. */
function banco(v, onde) {
  const t = texto(v);
  if (!t) return null;
  const cod = APELIDOS[sem(t)];
  if (!cod) return avisar("Bancos", `${onde}: banco "${t}" não reconhecido; ficou como veio`), t;
  return `${cod} · ${BANCOS[cod]}`;
}

const REGIME = { "Simples Nacional": "simples_nacional", "Lucro Presumido": "lucro_presumido", "Lucro Real": "lucro_real" };
const STATUS_CLIENTE = { Ativo: "ativo", Inativo: "inativo", "Provisório": "provisorio", Provisorio: "provisorio" };
const STATUS_ATIVO = { Ativo: "ativo", Ativa: "ativo", Inativo: "inativo", Inativa: "inativo" };
const TIPO_HIST = { "Registros Financeiros": "registros_financeiros", "Clientes (Hospitais)": "clientes", "Prestadores (Médicos)": "prestadores", "Empresas Contábeis": "empresas_contabeis" };
const enumOu = (mapa, v, grupo, onde) => {
  if (v == null) return null;
  if (mapa[v]) return mapa[v];
  avisar(grupo, `${onde}: valor "${v}" desconhecido`);
  return undefined;
};
const datas = (r) => ({ created_at: r.created_date, updated_at: r.updated_date ?? r.created_date });

// ── Escopo: empresas ────────────────────────────────────────────────────
const { data: steto, error: e1 } = await sb.from("empresas").select("id, nome, legacy_id").eq("is_steto", true).single();
if (e1) throw e1;
const principal = D.Empresa.find((e) => sem(e.nome).startsWith("steto"));
const teste = D.Empresa.filter((e) => e !== principal);
const fora = new Set(INCLUIR_TESTE ? [] : teste.map((e) => e.id));
const naEmpresa = (r) => !fora.has(r.empresaId); // empresaId vazio = da principal
const EMP = steto.id;

// ── Usuários ────────────────────────────────────────────────────────────
// Usuário só entra se for da empresa principal (ou sem empresa); empresa desconhecida fica de fora,
// para ninguém virar administrador da Steto por engano.
const usuarioDaPrincipal = (u) => !u.empresaId || u.empresaId === principal?.id || (INCLUIR_TESTE && D.Empresa.some((e) => e.id === u.empresaId));
const usuarios = D.User.filter((u) => usuarioDaPrincipal(u) && !SEM_USUARIO.has(u.email.toLowerCase()));
const semEmpresaConhecida = D.User.filter((u) => u.empresaId && !D.Empresa.some((e) => e.id === u.empresaId));
if (semEmpresaConhecida.length) console.warn(`⚠ ${semEmpresaConhecida.length} usuário(s) do Base44 com empresa desconhecida ficaram de fora: ${semEmpresaConhecida.map((u) => u.email).join(", ")}`);
const { data: perfis, error: e2 } = await sb.from("perfis").select("id, email, nome, papel, legacy_id");
if (e2) throw e2;
const perfilPorEmail = new Map(perfis.map((p) => [p.email.toLowerCase(), p]));
const emailsBase44 = new Set(usuarios.map((u) => u.email.toLowerCase()));
const perfisDeTeste = perfis.filter((p) => !emailsBase44.has(p.email.toLowerCase()));

// id antigo e e-mail → id novo (preenchido ao gravar; no relatório usa um marcador)
const novoUsuario = new Map();
const autorAntigo = (r) => {
  const u = D.User.find((x) => x.id === r.created_by_id) ?? D.User.find((x) => x.email.toLowerCase() === (r.created_by ?? "").toLowerCase());
  return u ? novoUsuario.get(u.id) ?? null : null;
};

// ── Cadastros ───────────────────────────────────────────────────────────
const ids = (n) => new Set(D[n].map((r) => r.id));
const cliIds = ids("Cliente"), preIds = ids("Prestador"), ecIds = ids("EmpresaContabil");

const clientes = D.Cliente.filter(naEmpresa).map((c) => {
  const doc = digitos(c.cnpj);
  const tipo = c.tipoPessoa ?? (doc.length === 11 ? "PF" : "PJ");
  if (c.tipoPessoa && doc && (doc.length === 11) !== (c.tipoPessoa === "PF")) avisar("Clientes", `"${c.razaoSocial}": tipo ${c.tipoPessoa} mas o documento tem ${doc.length} dígitos (mantido ${c.tipoPessoa})`);
  return {
    legacy_id: c.id, empresa_id: EMP, razao_social: c.razaoSocial.trim(), tipo_pessoa: tipo, documento: doc,
    email: texto(c.email), telefone: digitos(c.telefone) || null, endereco: texto(c.endereco),
    regime_tributario: enumOu(REGIME, c.regimeTributario, "Clientes", c.razaoSocial),
    aliquota_pis: pct(c.tributosPIS), aliquota_cofins: pct(c.tributosCOFINS), aliquota_csll: pct(c.tributosCSLL),
    aliquota_ir: pct(c.tributosIR), aliquota_iss: pct(c.tributosISS), desconto_padrao_percent: pct(c.descontoPadraoPercent),
    status: enumOu(STATUS_CLIENTE, c.status, "Clientes", c.razaoSocial), origem_importacao: texto(c.origemImportacao), ...datas(c),
  };
});

const prestadores = D.Prestador.filter(naEmpresa).map((p) => ({
  legacy_id: p.id, empresa_id: EMP, nome_completo: p.nomeCompleto.trim(), cpf: digitos(p.cpf), crm: texto(p.crm),
  telefone: digitos(p.telefone) || null, email: texto(p.email), regime_tributario: null,
  desconto_padrao_percent: pct(p.descontoPadraoPercent), banco: banco(p.banco, `Médico "${p.nomeCompleto}"`),
  agencia: texto(p.agencia), conta: texto(p.contaCorrente), tipo_conta: p.tipoConta ? "corrente" : null,
  chave_pix: texto(p.chavePix), status: enumOu(STATUS_ATIVO, p.status, "Médicos", p.nomeCompleto), ...datas(p),
}));

const empresasContabeis = D.EmpresaContabil.filter(naEmpresa).map((e) => ({
  legacy_id: e.id, empresa_id: EMP, cnpj: digitos(e.cnpj), razao_social: e.razaoSocial.trim(), nome_fantasia: texto(e.nomeFantasia),
  status: enumOu(STATUS_ATIVO, e.status, "Empresas contábeis", e.razaoSocial), ...datas(e),
}));

// ── Registros cujo cliente/médico/empresa contábil foi apagado no Base44 ─
const clientePorNome = new Map();
for (const c of D.Cliente) clientePorNome.set(sem(c.razaoSocial), clientePorNome.has(sem(c.razaoSocial)) ? null : c.id);
const ecsDoPrestador = {};
for (const l of D.PrestadorEmpresaContabil) (ecsDoPrestador[l.prestadorId] ??= []).push(l.empresaContabilId);
const ecRemovida = { legacy_id: "base44-empresa-contabil-removida", empresa_id: EMP, cnpj: "", razao_social: "Empresa contábil excluída no sistema antigo", nome_fantasia: null, status: "inativo" };
let usaEcRemovida = false;
const orfaos = { clientePorNome: 0, clienteRecriado: new Map(), prestadorRecriado: new Map(), ecDoMedico: 0, ecRemovida: 0 };

const registrosBase = D.RegistroFinanceiro.filter(naEmpresa).map((r) => {
  let clienteId = r.clienteId, prestadorId = r.prestadorId, ecId = r.empresaContabilId;
  if (!cliIds.has(clienteId)) {
    const porNome = clientePorNome.get(sem(r.clienteNome));
    if (porNome) (clienteId = porNome), orfaos.clientePorNome++;
    else orfaos.clienteRecriado.set(clienteId, r.clienteNome);
  }
  if (!preIds.has(prestadorId)) orfaos.prestadorRecriado.set(prestadorId, r.prestadorNome);
  if (!ecIds.has(ecId)) {
    const doMedico = ecsDoPrestador[prestadorId];
    if (doMedico?.length === 1) (ecId = doMedico[0]), orfaos.ecDoMedico++;
    else (ecId = ecRemovida.legacy_id), (usaEcRemovida = true), orfaos.ecRemovida++;
  }
  return { r, clienteId, prestadorId, ecId };
});
for (const [id, nome] of orfaos.clienteRecriado)
  clientes.push({ legacy_id: id, empresa_id: EMP, razao_social: (nome || "Cliente sem nome").trim(), tipo_pessoa: "PJ", documento: "", status: "provisorio", origem_importacao: "Base44 (cadastro excluído)" });
for (const [id, nome] of orfaos.prestadorRecriado)
  prestadores.push({ legacy_id: id, empresa_id: EMP, nome_completo: (nome || "Médico sem nome").trim(), cpf: "", status: "inativo" });
if (usaEcRemovida) empresasContabeis.push(ecRemovida);

// ── Vínculos ────────────────────────────────────────────────────────────
const cliOk = new Set(clientes.map((c) => c.legacy_id)), preOk = new Set(prestadores.map((p) => p.legacy_id)), ecOk = new Set(empresasContabeis.map((e) => e.legacy_id));
function vinculos(lista, chaveB, okB) {
  const vistos = new Set(); let orfa = 0, dup = 0;
  const linhas = [];
  for (const l of lista) {
    if (!preOk.has(l.prestadorId) || !okB.has(l[chaveB])) { orfa++; continue; }
    const k = l.prestadorId + l[chaveB];
    if (vistos.has(k)) { dup++; continue; }
    vistos.add(k);
    linhas.push({ prestador: l.prestadorId, outro: l[chaveB], ativo: l.ativo !== false, created_at: l.created_date });
  }
  return { linhas, orfa, dup };
}
const pc = vinculos(D.PrestadorCliente, "clienteId", cliOk);
const pec = vinculos(D.PrestadorEmpresaContabil, "empresaContabilId", ecOk);

// ── Contas a pagar ──────────────────────────────────────────────────────
const categorias = D.CategoriaContas.filter(naEmpresa).map((c) => ({ legacy_id: c.id, empresa_id: EMP, nome: c.nome.trim(), ativo: c.ativo !== false, ...datas(c) }));
const subcategorias = D.SubcategoriaContas.filter(naEmpresa).map((s) => ({ legacy_id: s.id, empresa_id: EMP, categoria: s.categoriaId, nome: s.nome.trim(), ativo: s.ativo !== false, ...datas(s) }));
const contas = D.Conta.filter(naEmpresa).map((c) => {
  const onde = `Conta "${c.descricao}"`;
  const cod = texto(c.bancoPagamentoCodigo), nomeBanco = texto(c.bancoPagamentoNome);
  return {
    legacy_id: c.id, empresa_id: EMP, descricao: c.descricao.trim(), tipo: c.tipo === "Receber" ? "receber" : "pagar",
    categoria: texto(c.categoriaId), subcategoria: texto(c.subcategoriaId), ec: texto(c.empresaContabilId),
    valor_base: centavos(c.valorBase ?? c.valor), valor: centavos(c.valor), ajustes: c.ajustes ?? [],
    data_vencimento: data(c.dataVencimento, `${onde}, vencimento`), data_pagamento: data(c.dataPagamento, `${onde}, pagamento`),
    status: c.status === "Pago" ? "pago" : "pendente",
    banco_pagamento_nome: cod && nomeBanco ? `${cod} · ${nomeBanco}` : nomeBanco, banco_pagamento_codigo: cod,
    observacao: texto(c.observacao), recorrente: !!c.recorrente, ...datas(c),
  };
});
for (const c of contas) {
  if (c.data_vencimento) continue;
  c.data_vencimento = c.data_pagamento ?? c.created_at.slice(0, 10);
  avisar("Contas", `"${c.descricao}": vencimento inválido; usado ${c.data_pagamento ? "o dia do pagamento" : "o dia em que foi lançada"} (${c.data_vencimento.split("-").reverse().join("/")})`);
}

// ── Registros financeiros ───────────────────────────────────────────────
const TRIB = [["pis", "tributosPIS"], ["cofins", "tributosCOFINS"], ["csll", "tributosCSLL"], ["ir", "tributosIR"], ["iss", "tributosISS"]];
let difTributos = 0, difRepasse = 0, compDiaMes = 0;
const registros = registrosBase.map(({ r, clienteId, prestadorId, ecId }) => {
  const onde = `Nota ${r.numeroNFS || "s/n"} de ${r.prestadorNome}`;
  const nf = centavos(r.valorNF);
  const aliq = Object.fromEntries(TRIB.map(([t, k]) => [t, pct(r[k])]));
  const val = Object.fromEntries(TRIB.map(([t]) => [t, centavos((nf * aliq[t]) / 100)]));
  const total = centavos(Object.values(val).reduce((s, v) => s + v, 0));
  if (Math.abs(total - centavos(r.valorTotalTributos)) > 0.02) difTributos++;
  const desc = centavos(r.descontoPadraoAplicado);
  const final = centavos(r.valorFinalRepasse);
  if (Math.abs(centavos(nf - desc - (r.descontoAdicional || 0) + (r.acrescimo || 0)) - final) > 0.02) difRepasse++;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(r.mesAno)) compDiaMes++;
  const comp = competencia(r.mesAno);
  if (!comp) avisar("Registros", `${onde}: competência "${r.mesAno}" inválida; não será migrado`);
  return {
    legacy_id: r.id, empresa_id: EMP, cliente: clienteId, prestador: prestadorId, ec: ecId,
    numero_nfs: texto(r.numeroNFS), competencia: comp, data_pagamento: data(r.dataPagamento, `${onde}, pagamento`),
    situacao: r.situacao.toLowerCase(), tipo_pagamento: r.tipoPagamento ? r.tipoPagamento.toLowerCase() : null, setor: texto(r.setor),
    valor_nf: nf, ...Object.fromEntries(TRIB.map(([t]) => [`valor_${t}`, val[t]])), valor_total_tributos: total,
    ...Object.fromEntries(TRIB.map(([t]) => [`aliquota_${t}`, aliq[t]])),
    aplicar_desconto: r.aplicarDesconto !== false, desconto_padrao_aplicado: desc,
    desconto_padrao_percent: nf > 0 ? pct((desc / nf) * 100) : 0,
    desconto_adicional: centavos(r.descontoAdicional), desconto_adicional_percent: pct(r.descontoAdicionalPercent),
    desconto_total_percent: pct(r.descontoTotalPercent), descontos: r.listaDescontos ?? [], acrescimo: centavos(r.acrescimo),
    valor_ted: centavos(r.valorTED), valor_antecipacao: centavos(r.valorAntecipacao), valor_devolucao: centavos(r.valorDevolucao),
    valor_final_repasse: final, banco: banco(r.banco, onde), agencia: texto(r.agencia), conta: texto(r.conta),
    tipo_conta: r.tipoConta ? "corrente" : null, chave_pix: texto(r.chavePix), autor: r, ...datas(r),
  };
});

const historico = D.HistoricoImportacao.map((h) => ({
  legacy_id: h.id, empresa_id: EMP, tipo: enumOu(TIPO_HIST, h.tipo, "Histórico", h.nomeArquivo), nome_arquivo: h.nomeArquivo || "(sem nome)",
  total_linhas: h.totalLinhas ?? 0, importadas: h.importadas ?? 0, falhadas: h.falhadas ?? 0, novos_cadastros: h.novosCadastros ?? 0,
  relatorio_erros: texto(h.relatorioErros), status: h.status.toLowerCase(), autor: h, created_at: h.created_date,
}));

// ── O que será apagado no Stetov2 (dados de teste) ──────────────────────
const TABELAS_TESTE = ["registros_financeiros", "contas", "subcategorias_contas", "categorias_contas", "prestador_clientes", "prestador_empresas_contabeis", "prestadores", "clientes", "empresas_contabeis", "historico_importacoes", "auditoria"];
const apagar = {};
for (const t of TABELAS_TESTE) {
  const { count, error } = await sb.from(t).select("*", { count: "exact", head: true });
  if (error) throw error;
  apagar[t] = count;
}

// ── Relatório ───────────────────────────────────────────────────────────
const linha = (r, n) => console.log(`  ${r.padEnd(34)} ${String(n).padStart(6)}`);
console.log(`\n=== Migração Base44 → Stetov2 ${GRAVAR ? "(GRAVANDO)" : "(só leitura)"} ===`);
console.log(`Empresa Base44 "${principal.nome}" → Stetov2 "${steto.nome}"`);
if (teste.length) console.log(`Empresa Base44 ${teste.map((e) => `"${e.nome}"`).join(", ")}: ${INCLUIR_TESTE ? "INCLUÍDA" : "FORA"} (${D.Conta.filter((c) => fora.has(c.empresaId)).length} contas, ${D.Cliente.filter((c) => fora.has(c.empresaId)).length} cliente, ${D.Prestador.filter((c) => fora.has(c.empresaId)).length} médico, ${D.User.filter((c) => fora.has(c.empresaId)).length} usuário)`);
console.log("\nApaga do Stetov2 (teste):");
for (const t of TABELAS_TESTE) linha(t, apagar[t]);
console.log(`  usuários de teste: ${perfisDeTeste.filter((p) => p.email.toLowerCase() !== "angeloenzzo@gmail.com").map((p) => p.email).join(", ") || "nenhum"}`);
console.log("\nUsuários:");
for (const u of usuarios) {
  const p = perfilPorEmail.get(u.email.toLowerCase());
  console.log(`  ${u.email.padEnd(34)} ${p ? "já existe no Stetov2 (mantém senha e papel)" : `novo, papel ${papelDe(u)}, senha temporária`}`);
}
console.log("\nEntra no Stetov2:");
linha("empresas contábeis", empresasContabeis.length);
linha("clientes", clientes.length);
linha("médicos", prestadores.length);
linha("médico ↔ cliente", pc.linhas.length);
linha("médico ↔ empresa contábil", pec.linhas.length);
linha("categorias", categorias.length);
linha("subcategorias", subcategorias.length);
linha("contas", contas.filter((c) => c.data_vencimento).length);
linha("registros financeiros", registros.filter((r) => r.competencia).length);
linha("histórico de importações", historico.length);
console.log("\nAjustes feitos na conversão:");
console.log(`  Registros com cliente apagado no Base44: ${orfaos.clientePorNome} achados pelo nome, ${orfaos.clienteRecriado.size} clientes recriados como provisórios`);
console.log(`  Registros com médico apagado: ${orfaos.prestadorRecriado.size} médico recriado como inativo`);
console.log(`  Registros com empresa contábil apagada: ${orfaos.ecDoMedico} usam a única empresa do médico, ${orfaos.ecRemovida} vão para "Empresa contábil excluída no sistema antigo"`);
console.log(`  Vínculos descartados: ${pc.orfa + pec.orfa} apontavam para cadastros apagados, ${pc.dup + pec.dup} repetidos`);
console.log(`  Competência gravada como dia/mês/ano: ${compDiaMes} (vale o mês/ano)`);
console.log(`  Total de tributos recalculado em centavos: ${difTributos} registros mudam mais de 2 centavos`);
console.log(`  Repasse diferente da conta NF − descontos + acréscimo: ${difRepasse} (fica o valor do Base44)`);
const grupos = {};
for (const [g, m] of avisos) (grupos[g] ??= []).push(m);
for (const [g, ms] of Object.entries(grupos)) {
  const unicos = [...new Set(ms)];
  console.log(`\n${g} (${unicos.length}):`);
  for (const m of unicos.slice(0, 12)) console.log(`  - ${m}`);
  if (unicos.length > 12) console.log(`  … e mais ${unicos.length - 12}`);
}

if (!GRAVAR) {
  console.log("\nNada foi gravado. Para gravar: --gravar");
  process.exit(0);
}

// ── Gravação ────────────────────────────────────────────────────────────
const falhar = (onde, error) => { if (error) throw new Error(`${onde}: ${error.message}`); };
// Num lote, coluna que falta numa linha vai como null: completa com o padrão da tabela (linhas recriadas têm menos campos).
const AGORA = new Date().toISOString();
const PADRAO = { created_at: AGORA, updated_at: AGORA, desconto_padrao_percent: 0, aliquota_pis: 0, aliquota_cofins: 0, aliquota_csll: 0, aliquota_ir: 0, aliquota_iss: 0, ativo: true };
async function emLotes(tabela, todas, conflito = "legacy_id") {
  const colunas = [...new Set(todas.flatMap(Object.keys))];
  const linhas = todas.map((l) => Object.fromEntries(colunas.map((c) => [c, l[c] !== undefined ? l[c] : PADRAO[c] ?? null])));
  for (let i = 0; i < linhas.length; i += 400) {
    const { error } = await sb.from(tabela).upsert(linhas.slice(i, i + 400), { onConflict: conflito });
    falhar(tabela, error);
  }
  console.log(`  ${tabela}: ${linhas.length}`);
}
async function mapa(tabela) {
  const m = new Map();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(tabela).select("id, legacy_id").not("legacy_id", "is", null).range(de, de + 999);
    falhar(tabela, error);
    for (const r of data) m.set(r.legacy_id, r.id);
    if (data.length < 1000) return m;
  }
}

// Trava: depois que o Stetov2 entra em uso, rodar de novo apagaria trabalho real (lançado direto nele, sem legacy_id).
for (const t of ["registros_financeiros", "contas", "clientes", "prestadores"]) {
  const { count, error } = await sb.from(t).select("id", { count: "exact", head: true }).is("legacy_id", null);
  falhar(t, error);
  if (count && !process.argv.includes("--apagar-dados-do-stetov2"))
    throw new Error(`${t} tem ${count} linhas criadas no próprio Stetov2. Rodar apagaria esse trabalho; se for mesmo isso, use --apagar-dados-do-stetov2.`);
}

console.log("\n1) Apagando dados de teste…");
for (const t of TABELAS_TESTE) {
  const coluna = t.startsWith("prestador_") ? "prestador_id" : "created_at";
  const { error } = await sb.from(t).delete().not(coluna, "is", null);
  falhar(`apagar ${t}`, error);
}
for (const p of perfisDeTeste) {
  if (p.email.toLowerCase() === "angeloenzzo@gmail.com") continue;
  const { error } = await sb.auth.admin.deleteUser(p.id);
  falhar(`apagar usuário ${p.email}`, error);
}

console.log("2) Usuários…");
const senhas = [];
const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
for (const u of usuarios) {
  const email = u.email.toLowerCase();
  let p = perfilPorEmail.get(email);
  if (!p) {
    const senha = Array.from({ length: 14 }, () => letras[randomInt(letras.length)]).join("");
    const { data: criado, error } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome: u.full_name } });
    falhar(`criar ${email}`, error);
    const { error: e } = await sb.from("perfis").insert({ id: criado.user.id, empresa_id: EMP, email, nome: u.full_name?.trim() || null, papel: papelDe(u), trocar_senha: true, legacy_id: u.id, created_at: u.created_date });
    falhar(`perfil ${email}`, e);
    p = { id: criado.user.id };
    senhas.push(`${email}\t${senha}`);
  } else {
    const { error } = await sb.from("perfis").update({ legacy_id: u.id }).eq("id", p.id);
    falhar(`perfil ${email}`, error);
  }
  novoUsuario.set(u.id, p.id);
}
if (senhas.length) {
  writeFileSync(SENHAS, `# Senhas temporárias (troca obrigatória no 1º acesso). Apague este arquivo depois de repassar.\n${senhas.join("\n")}\n`, { mode: 0o600 });
  console.log(`  ${senhas.length} senhas em ${SENHAS}`);
}
await sb.from("empresas").update({ legacy_id: principal.id }).eq("id", EMP);

console.log("3) Cadastros…");
await emLotes("empresas_contabeis", empresasContabeis);
await emLotes("clientes", clientes);
await emLotes("prestadores", prestadores.map(({ ...p }) => p));
const mCli = await mapa("clientes"), mPre = await mapa("prestadores"), mEc = await mapa("empresas_contabeis");
await emLotes("prestador_clientes", pc.linhas.map((l) => ({ prestador_id: mPre.get(l.prestador), cliente_id: mCli.get(l.outro), empresa_id: EMP, ativo: l.ativo, created_at: l.created_at })), "prestador_id,cliente_id");
await emLotes("prestador_empresas_contabeis", pec.linhas.map((l) => ({ prestador_id: mPre.get(l.prestador), empresa_contabil_id: mEc.get(l.outro), empresa_id: EMP, ativo: l.ativo, created_at: l.created_at })), "prestador_id,empresa_contabil_id");

console.log("4) Contas a pagar…");
await emLotes("categorias_contas", categorias);
const mCat = await mapa("categorias_contas");
await emLotes("subcategorias_contas", subcategorias.map(({ categoria, ...s }) => ({ ...s, categoria_id: mCat.get(categoria) })));
const mSub = await mapa("subcategorias_contas");
await emLotes("contas", contas.filter((c) => c.data_vencimento).map(({ categoria, subcategoria, ec, ...c }) => ({
  ...c, categoria_id: categoria ? mCat.get(categoria) ?? null : null, subcategoria_id: subcategoria ? mSub.get(subcategoria) ?? null : null, empresa_contabil_id: ec ? mEc.get(ec) ?? null : null,
})));

console.log("5) Registros financeiros e histórico…");
await emLotes("registros_financeiros", registros.filter((r) => r.competencia).map(({ cliente, prestador, ec, autor, ...r }) => ({
  ...r, cliente_id: mCli.get(cliente), prestador_id: mPre.get(prestador), empresa_contabil_id: mEc.get(ec), criado_por: autorAntigo(autor),
})));
await emLotes("historico_importacoes", historico.map(({ autor, ...h }) => ({ ...h, criado_por: autorAntigo(autor) })));

console.log("\nPronto.");
