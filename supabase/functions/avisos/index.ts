// Edge Function: resumo diário por e-mail (Resend) para os administradores da Steto.
// Chamada pelo pg_cron todo dia às 8h de Brasília (migration 20261228180000), autenticada pelo segredo do Vault.
// Corpo opcional: { previa: true } devolve só os títulos do resumo, sem enviar; { forcar: true } envia mesmo
// sem nada a avisar (para testar).
// Variáveis da função: RESEND_API_KEY (obrigatória para enviar); AVISOS_PARA (opcional, e-mails separados por
// vírgula no lugar dos administradores: no modo de teste do Resend só o dono da conta recebe); AVISOS_DE
// (remetente; padrão onboarding@resend.dev até o domínio ser verificado no Resend); APP_URL.
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { montarEmail, type Secao } from "./email.ts";

const APP = Deno.env.get("APP_URL") ?? "https://steto-seven.vercel.app";
const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

function iguais(a: string, b: string) {
  if (!b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const hojeBR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const somarDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const moeda = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const nomeClinica = (e: { razao_social?: string | null; nome_fantasia?: string | null } | null) => e?.nome_fantasia || e?.razao_social || "—";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { erro: "Método não permitido." });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: esperado } = await db.rpc("avisos_segredo");
  if (!iguais(req.headers.get("x-avisos-segredo") ?? "", String(esperado ?? ""))) return json(401, { erro: "Não autorizado." });
  const pedido = (await req.json().catch(() => ({}))) as { previa?: boolean; forcar?: boolean };

  try {
    const hoje = hojeBR();
    const secoes: Secao[] = [];

    // 1) Contas a pagar e receber vencidas ou vencendo nos próximos 3 dias.
    const { data: contas, error: e1 } = await db.from("contas").select("descricao, valor, data_vencimento, tipo")
      .in("status", ["pendente", "vencido"]).lte("data_vencimento", somarDias(hoje, 3)).order("data_vencimento").limit(500);
    if (e1) throw e1;
    for (const [titulo, lista, tom] of [
      ["Contas vencidas", (contas ?? []).filter((c) => c.data_vencimento < hoje), "perigo"],
      ["Contas que vencem nos próximos 3 dias", (contas ?? []).filter((c) => c.data_vencimento >= hoje), "aviso"],
    ] as const) {
      if (!lista.length) continue;
      const soma = (t: string) => lista.filter((c) => c.tipo === t).reduce((s, c) => s + Number(c.valor), 0);
      secoes.push({
        titulo, tom, link: `${APP}/contas`, rotuloLink: "Abrir contas",
        resumo: `${plural(lista.length, "conta", "contas")} · a pagar ${moeda(soma("pagar"))} · a receber ${moeda(soma("receber"))}`,
        colunas: ["Vencimento", "Conta", "Tipo", "Valor"],
        linhas: lista.slice(0, 10).map((c) => [dataBR(c.data_vencimento), c.descricao, c.tipo === "pagar" ? "A pagar" : "A receber", moeda(Number(c.valor))]),
        mais: lista.length - 10,
      });
    }

    // 2) Certificados A1 das clínicas vencendo em até 30 dias (ou já vencidos).
    const { data: certs, error: e2 } = await db.from("nfse_emitentes").select("id, razao_social, nome_fantasia, certificado_validade")
      .eq("status", "ativo").not("certificado_validade", "is", null).lte("certificado_validade", new Date(Date.now() + 30 * 86400_000).toISOString())
      .order("certificado_validade");
    if (e2) throw e2;
    if (certs?.length) {
      secoes.push({
        titulo: "Certificados digitais vencendo", tom: "perigo", link: `${APP}/notas-fiscais/clinicas`, rotuloLink: "Abrir clínicas",
        resumo: `${plural(certs.length, "clínica", "clínicas")}: sem certificado válido a emissão de notas para.`,
        colunas: ["Clínica", "Validade", "Situação"],
        linhas: certs.map((c) => {
          const dias = Math.ceil((new Date(c.certificado_validade!).getTime() - Date.now()) / 86400_000);
          return [nomeClinica(c), dataBR(c.certificado_validade!), dias < 0 ? "Vencido" : dias === 0 ? "Vence hoje" : `Vence em ${plural(dias, "dia", "dias")}`];
        }),
      });
    }

    // 3) Pendências de clientes (cadastros provisórios) abertas há mais de 3 dias.
    const { data: pend, count: totalPend, error: e3 } = await db.from("clientes").select("razao_social, created_at", { count: "exact" })
      .eq("status", "provisorio").lt("created_at", new Date(Date.now() - 3 * 86400_000).toISOString()).order("created_at").limit(10);
    if (e3) throw e3;
    if (totalPend) {
      secoes.push({
        titulo: "Pendências de clientes paradas", tom: "aviso", link: `${APP}/pendencias`, rotuloLink: "Abrir pendências",
        resumo: `${plural(totalPend, "cadastro provisório aberto", "cadastros provisórios abertos")} há mais de 3 dias. Os mais antigos:`,
        colunas: ["Cliente", "Desde"],
        linhas: (pend ?? []).map((c) => [c.razao_social, dataBR(c.created_at)]),
        mais: totalPend - (pend?.length ?? 0),
      });
    }

    // 4) Notas fiscais recusadas, prontas há mais de 1 dia sem emitir ou presas em "enviando".
    const umDia = new Date(Date.now() - 86400_000).toISOString();
    const umaHora = new Date(Date.now() - 3600_000).toISOString();
    const { data: notas, error: e4 } = await db.from("nfse_notas")
      .select("tomador_nome, valor, status, updated_at, emitente:nfse_emitentes(razao_social, nome_fantasia)")
      .or(`status.eq.recusada,and(status.eq.pronta,updated_at.lt."${umDia}"),and(status.eq.enviando,updated_at.lt."${umaHora}")`)
      .order("updated_at").limit(500);
    if (e4) throw e4;
    if (notas?.length) {
      const conta = (s: string) => notas.filter((n) => n.status === s).length;
      const partes = [conta("recusada") && plural(conta("recusada"), "recusada", "recusadas"), conta("pronta") && plural(conta("pronta"), "pronta sem emitir", "prontas sem emitir"), conta("enviando") && plural(conta("enviando"), "presa enviando", "presas enviando")].filter(Boolean);
      const situacao = { recusada: "Recusada", pronta: "Pronta há mais de 1 dia", enviando: "Presa em \"enviando\"" } as Record<string, string>;
      secoes.push({
        titulo: "Notas fiscais que precisam de atenção", tom: conta("recusada") ? "perigo" : "aviso",
        link: `${APP}/notas-fiscais?aba=${conta("recusada") ? "recusada" : "pronta"}`, rotuloLink: "Abrir notas fiscais",
        resumo: partes.join(" · "),
        colunas: ["Clínica", "Quem paga", "Valor", "Situação"],
        linhas: notas.slice(0, 10).map((n) => [nomeClinica(n.emitente as { razao_social?: string; nome_fantasia?: string } | null), n.tomador_nome, moeda(Number(n.valor)), situacao[n.status] ?? n.status]),
        mais: notas.length - 10,
      });
    }

    if (pedido.previa) return json(200, { previa: true, secoes: secoes.map((s) => ({ titulo: s.titulo, resumo: s.resumo })) });
    if (!secoes.length && !pedido.forcar) return json(200, { enviado: false, motivo: "Nada a avisar hoje." });

    const chave = Deno.env.get("RESEND_API_KEY");
    if (!chave) return json(500, { erro: "RESEND_API_KEY não configurada." });
    let para = (Deno.env.get("AVISOS_PARA") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!para.length) {
      const { data: admins, error: e5 } = await db.from("perfis").select("email, empresa:empresas!inner(is_steto)").eq("papel", "admin").eq("ativo", true).eq("empresa.is_steto", true);
      if (e5) throw e5;
      para = [...new Set((admins ?? []).map((a) => a.email).filter(Boolean))];
    }
    if (!para.length) return json(500, { erro: "Nenhum administrador da Steto com e-mail." });

    const { assunto, html, texto } = montarEmail(secoes, { data: dataBR(hoje), app: APP });
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: Deno.env.get("AVISOS_DE") ?? "Steto <onboarding@resend.dev>", to: para, subject: assunto, html, text: texto }),
    });
    const resposta = await r.json().catch(() => null) as { id?: string; message?: string } | null;
    if (!r.ok) return json(502, { erro: `O Resend recusou o envio (${r.status}): ${resposta?.message ?? "sem detalhe"}` });
    return json(200, { enviado: true, id: resposta?.id, destinatarios: para.length, avisos: secoes.length });
  } catch (e) {
    return json(500, { erro: (e as { message?: string }).message ?? "Erro ao montar o resumo." });
  }
});
