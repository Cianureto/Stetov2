// Edge Function: emissão de NFS-e pelo Sistema Nacional (API do Emissor Nacional / Sefin Nacional).
//  - certificado: (admin) recebe o .pfx + senha, confere titular e validade, guarda no Vault;
//  - testar:      abre conexão com o portal usando o certificado (consulta uma DPS inexistente);
//  - emitir:      monta, assina e envia as notas "prontas"; grava o resultado (emitida/recusada);
//  - cancelar:    registra no portal o cancelamento de uma nota emitida (evento e101101) e guarda o comprovante;
//  - danfse:      baixa o PDF da nota emitida.
// Quem chama precisa ser usuário ativo da empresa da clínica. Tudo que mexe no certificado ou na situação
// final da nota acontece só aqui, com a chave de serviço (o banco recusa o resto pelo navegador).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { conferirOcupante, montarDps, type Emitente } from "./dps.ts";
import { cancelaANota, montarCancelamento, MOTIVOS, TIPO_CANCELAMENTO, type Motivo } from "./cancelamento.ts";
import { abrirPfx, assinar, certificadoDoCnpj, gunzipB64, gzipB64, type Certificado } from "./assinatura.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const erro = (status: number, mensagem: string) => resposta(status, { erro: mensagem });

const PORTAL = {
  homologacao: { tpAmb: 2 as const, sefin: "https://sefin.producaorestrita.nfse.gov.br/SefinNacional", adn: "https://adn.producaorestrita.nfse.gov.br" },
  producao: { tpAmb: 1 as const, sefin: "https://sefin.nfse.gov.br/SefinNacional", adn: "https://adn.nfse.gov.br" },
};
type Ambiente = keyof typeof PORTAL;

type LinhaEmitente = {
  id: string; empresa_id: string; cnpj: string; razao_social: string; codigo_municipio: string; op_simples: 1 | 2 | 3;
  regime_apuracao_sn: number | null; regime_especial: number; codigo_tributacao_nacional: string; codigo_tributacao_municipal: string | null;
  codigo_nbs: string | null; classificacao_ibs_cbs: string | null; indicador_operacao: string | null; aliquota_simples: number | null;
  trib_federal: number | null; trib_estadual: number | null; trib_municipal: number | null; ambiente: Ambiente; serie_dps: number; certificado_secret_id: string | null;
  certificado_validade: string | null; status: string;
};

// ── Conexão com o portal (mTLS: o certificado da clínica autentica a conexão) ──
// O portal pede o certificado numa renegociação TLS, que o Deno não faz: a conexão passa pela ponte em Node na
// Vercel (api/nfse-portal.ts), autenticada pelo segredo guardado no Vault.
const PONTE_URL = Deno.env.get("PONTE_NFSE_URL") ?? "https://steto-seven.vercel.app/api/nfse-portal";
let segredoPonte: string | null = null;

type RespostaPortal = { status: number; json: Record<string, unknown> | null; texto: string; bytes: Uint8Array; contentType: string };

async function chamarPortal(db: SupabaseClient, cert: Certificado, url: string, init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string } = {}): Promise<RespostaPortal> {
  if (!segredoPonte) {
    const { data, error } = await db.rpc("nfse_segredo_ponte");
    if (error || !data) throw new Error("A ponte com o portal não está configurada.");
    segredoPonte = String(data);
  }
  const r = await fetch(PONTE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-ponte-segredo": segredoPonte },
    body: JSON.stringify({ url, metodo: init.method ?? "GET", cabecalhos: init.headers ?? {}, corpo: init.body ?? null, cert: cert.certPem, chave: cert.chavePem }),
    signal: AbortSignal.timeout(55_000),
  });
  const p = await r.json().catch(() => null) as { status?: number; contentType?: string; corpoBase64?: string; erro?: string } | null;
  if (!r.ok || !p || typeof p.status !== "number") throw new Error(p?.erro ?? `A ponte com o portal respondeu ${r.status}.`);
  const bin = atob(p.corpoBase64 ?? "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const texto = new TextDecoder().decode(bytes);
  let json: Record<string, unknown> | null = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  return { status: p.status, json, texto, bytes, contentType: p.contentType ?? "" };
}

type MsgPortal = { codigo: string | null; descricao: string | null; complemento: string | null };
function mensagensPortal(json: Record<string, unknown> | null): MsgPortal[] {
  if (!json) return [];
  let lista = (json.erros ?? json.Erros ?? json.erro ?? json.Erro) as unknown;
  if (!lista) return [];
  if (!Array.isArray(lista)) lista = [lista];
  return (lista as Record<string, unknown>[]).filter(Boolean).map((m) => ({
    codigo: String(m.codigo ?? m.Codigo ?? "") || null,
    descricao: String(m.descricao ?? m.Descricao ?? "") || null,
    complemento: String(m.complemento ?? m.Complemento ?? "") || null,
  }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return erro(405, "Método não permitido.");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const { data: quem } = await admin.auth.getUser(token);
  if (!quem.user) return erro(401, "Sua sessão terminou. Entre de novo para continuar.");
  const { data: perfil } = await admin.from("perfis").select("papel, ativo, empresa_id, email, empresa:empresas(is_steto)").eq("id", quem.user.id).maybeSingle();
  if (!perfil || !perfil.ativo) return erro(403, "Usuário sem acesso.");
  const souSteto = !!(perfil.empresa as { is_steto?: boolean } | null)?.is_steto && perfil.papel === "admin";

  let corpo: Record<string, unknown>;
  try { corpo = await req.json(); } catch { return erro(400, "Requisição inválida."); }

  async function carregarEmitente(id: unknown): Promise<LinhaEmitente | null> {
    if (typeof id !== "string") return null;
    const { data } = await admin.from("nfse_emitentes").select("*").eq("id", id).maybeSingle();
    if (!data || (data.empresa_id !== perfil!.empresa_id && !souSteto)) return null;
    return data as LinhaEmitente;
  }

  async function certificadoDe(em: LinhaEmitente): Promise<Certificado> {
    if (!em.certificado_secret_id) throw new Error("Esta clínica ainda não tem certificado. Envie o arquivo .pfx na tela da clínica.");
    const { data, error } = await admin.rpc("nfse_ler_certificado", { p_emitente: em.id });
    if (error || !data) throw new Error("Não foi possível ler o certificado guardado.");
    const { pfx, senha } = JSON.parse(data as string) as { pfx: string; senha: string };
    const c = abrirPfx(pfx, senha);
    if (c.validade.getTime() < Date.now()) throw new Error(`O certificado venceu em ${c.validade.toLocaleDateString("pt-BR")}. Envie o novo.`);
    return c;
  }

  switch (corpo.acao) {
    case "certificado": {
      if (perfil.papel !== "admin") return erro(403, "Só administradores enviam certificados.");
      const em = await carregarEmitente(corpo.emitenteId);
      if (!em) return erro(404, "Clínica não encontrada.");
      const { pfxBase64, senha } = corpo;
      if (typeof pfxBase64 !== "string" || !pfxBase64 || pfxBase64.length > 200_000) return erro(400, "Arquivo do certificado inválido.");
      if (typeof senha !== "string" || senha.length > 200) return erro(400, "Senha inválida.");
      let c: Certificado;
      try { c = abrirPfx(pfxBase64, senha); } catch (e) { return erro(400, (e as Error).message); }
      if (!certificadoDoCnpj(c, em.cnpj)) return erro(400, `Este certificado não é do CNPJ da clínica (titular: ${c.titular || "não identificado"}).`);
      if (c.validade.getTime() < Date.now()) return erro(400, `Este certificado venceu em ${c.validade.toLocaleDateString("pt-BR")}.`);
      const { error } = await admin.rpc("nfse_guardar_certificado", {
        p_emitente: em.id, p_conteudo: JSON.stringify({ pfx: pfxBase64, senha }), p_titular: c.titular, p_validade: c.validade.toISOString(),
      });
      if (error) return erro(500, "Não foi possível guardar o certificado.");
      return resposta(200, { titular: c.titular, validade: c.validade.toISOString() });
    }

    case "testar": {
      const em = await carregarEmitente(corpo.emitenteId);
      if (!em) return erro(404, "Clínica não encontrada.");
      try {
        const c = await certificadoDe(em);
        const p = PORTAL[em.ambiente];
        // Consulta uma DPS que não existe: 404 = conexão e certificado aceitos. A consulta usa só os 42 números do Id.
        const r = await chamarPortal(admin, c, `${p.sefin}/dps/${em.codigo_municipio}2${em.cnpj}00001${"9".repeat(15)}`, { headers: { Accept: "application/json" } });
        if (r.status === 401 || r.status === 403) return resposta(200, { ok: false, mensagem: "O portal recusou o certificado.", detalhe: mensagensPortal(r.json) });
        return resposta(200, { ok: r.status === 404 || r.status === 200, mensagem: r.status === 404 || r.status === 200 ? "Conexão com o portal funcionando." : `O portal respondeu ${r.status}.`, ambiente: em.ambiente, detalhe: mensagensPortal(r.json) });
      } catch (e) {
        return resposta(200, { ok: false, mensagem: (e as Error).message });
      }
    }

    case "emitir": {
      const ids = corpo.notaIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > 20 || ids.some((i) => typeof i !== "string")) return erro(400, "Selecione de 1 a 20 notas.");
      const resultados: { id: string; status: string; numero?: string | null; mensagem?: string }[] = [];
      const certs = new Map<string, Certificado>();
      for (const id of ids as string[]) {
        resultados.push(await emitirUma(admin, id));
      }
      return resposta(200, { resultados });

      async function emitirUma(db: SupabaseClient, notaId: string) {
        // Trava a nota: só sai de "pronta" (ou "recusada" reenviada como pronta) para "enviando" uma vez.
        const { data: nota } = await db.from("nfse_notas").update({ status: "enviando", erros: null }).eq("id", notaId).eq("status", "pronta").select("*").maybeSingle();
        if (!nota) return { id: notaId, status: "ignorada", mensagem: "A nota não está pronta para emitir." };
        const falhar = async (mensagem: string, erros?: MsgPortal[]) => {
          await db.from("nfse_notas").update({ status: "recusada", erros: erros?.length ? erros : [{ codigo: null, descricao: mensagem, complemento: null }] }).eq("id", notaId);
          return { id: notaId, status: "recusada", mensagem };
        };
        try {
          const em = await carregarEmitente(nota.emitente_id);
          if (!em || em.empresa_id !== nota.empresa_id) return await falhar("Clínica não encontrada.");
          if (em.status !== "ativo") return await falhar("Clínica inativa.");
          let cert = certs.get(em.id);
          if (!cert) { cert = await certificadoDe(em); certs.set(em.id, cert); }
          const portal = PORTAL[em.ambiente];

          // Quem ocupa este número no portal? Na dúvida, lança erro: nunca renumera uma DPS que pode ter virado nota.
          const consultar = async (idDps: string): Promise<{ chave: string; xml: string } | "livre" | "outro"> => {
            const r = await chamarPortal(db, cert!, `${portal.sefin}/dps/${idDps.replace(/^DPS/, "")}`, { headers: { Accept: "application/json" } });
            if (r.status === 404) return "livre";
            if (r.status !== 200 || !r.json?.chaveAcesso) throw new Error(`O portal não confirmou se esta nota já foi emitida (${r.status}). Tente de novo em instantes.`);
            const chave = String(r.json.chaveAcesso);
            const xml = await baixarXml(chave);
            if (!xml) throw new Error("O portal não entregou a nota que já usa este número. Tente de novo em instantes.");
            const quem = conferirOcupante(xml, { documento: nota.tomador_documento, valor: Number(nota.valor) });
            if (quem === "divergente") throw new Error(`Esta nota já foi emitida pelo Steto com outro tomador ou valor (chave ${chave}). Confira no Portal Nacional antes de emitir outra.`);
            return quem === "outro" ? "outro" : { chave, xml };
          };

          // Mesmo número se já foi tentada neste ambiente, a não ser que outro sistema já o tenha usado.
          let numero = nota.ambiente === em.ambiente && nota.numero_dps ? Number(nota.numero_dps) : null;
          if (numero && nota.id_dps) {
            const ja = await consultar(String(nota.id_dps));
            if (typeof ja === "object") return await concluir(ja.chave, ja.xml);
            if (ja === "outro" || nota.serie_dps !== em.serie_dps) numero = null;
          }
          const emitente: Emitente = {
            cnpj: em.cnpj, codigoMunicipio: em.codigo_municipio, opSimples: em.op_simples, regimeApuracaoSn: em.regime_apuracao_sn,
            regimeEspecial: em.regime_especial, codigoTributacaoNacional: em.codigo_tributacao_nacional,
            codigoTributacaoMunicipal: em.codigo_tributacao_municipal, codigoNbs: em.codigo_nbs, classificacaoIbsCbs: em.classificacao_ibs_cbs, indicadorOperacao: em.indicador_operacao, aliquotaSimples: em.aliquota_simples === null ? null : Number(em.aliquota_simples),
            tributos: { federal: em.trib_federal === null ? null : Number(em.trib_federal), estadual: em.trib_estadual === null ? null : Number(em.trib_estadual), municipal: em.trib_municipal === null ? null : Number(em.trib_municipal) },
          };
          // Número já usado por outro sistema na mesma série: tenta os próximos.
          for (let tentativa = 0; tentativa < 5; tentativa++) {
            if (!numero) {
              const { data: n, error } = await db.rpc("nfse_reservar_numero", { p_emitente: em.id, p_ambiente: em.ambiente });
              if (error) throw new Error("Não foi possível numerar a DPS.");
              numero = Number(n);
            }
            let dps: { xml: string; id: string };
            try {
              dps = montarDps({
                tpAmb: portal.tpAmb, dhEmi: new Date(Date.now() - 60_000), serie: em.serie_dps, numero, competencia: nota.competencia, emitente,
                tomador: {
                  documento: nota.tomador_documento, nome: nota.tomador_nome, email: nota.tomador_email, cep: nota.tomador_cep, logradouro: nota.tomador_logradouro,
                  numero: nota.tomador_numero, complemento: nota.tomador_complemento, bairro: nota.tomador_bairro, codigoMunicipio: nota.tomador_codigo_municipio,
                },
                valor: Number(nota.valor), descricao: nota.descricao,
              });
            } catch (e) {
              return await falhar((e as Error).message);
            }
            const xmlAssinado = '<?xml version="1.0" encoding="UTF-8"?>' + assinar(dps.xml, "infDPS", cert);
            // Número e XML gravados ANTES do envio: se cair no meio, a próxima tentativa consulta antes de reenviar.
            await db.from("nfse_notas").update({ ambiente: em.ambiente, serie_dps: em.serie_dps, numero_dps: numero, id_dps: dps.id }).eq("id", notaId);
            await db.from("nfse_documentos").upsert({ nota_id: notaId, empresa_id: nota.empresa_id, xml_dps: xmlAssinado });

            let r: Awaited<ReturnType<typeof chamarPortal>>;
            try {
              r = await chamarPortal(db, cert, `${portal.sefin}/nfse`, {
                method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ dpsXmlGZipB64: await gzipB64(xmlAssinado) }),
              });
            } catch (e) {
              return await falhar(`O portal não respondeu (${(e as Error).message}). Tente de novo: a nota será conferida antes de reenviar.`);
            }
            if ((r.status === 200 || r.status === 201) && r.json?.chaveAcesso) {
              const xmlNfse = typeof r.json.nfseXmlGZipB64 === "string" ? await gunzipB64(r.json.nfseXmlGZipB64).catch(() => null) : null;
              return await concluir(String(r.json.chaveAcesso), xmlNfse);
            }
            const msgs = mensagensPortal(r.json);
            if (msgs.some((m) => m.codigo === "E0014")) {
              const ja = await consultar(dps.id);
              if (typeof ja === "object") return await concluir(ja.chave, ja.xml);
              if (ja === "outro") { numero = null; continue; }
            }
            if (msgs.length) return await falhar(msgs.map((m) => [m.codigo, m.descricao].filter(Boolean).join(" - ")).join(" | "), msgs);
            return await falhar(`O portal respondeu ${r.status}${r.texto ? `: ${r.texto.slice(0, 300)}` : ""}. Tente de novo.`);
          }
          return await falhar(`Outro sistema já usou os números da série ${em.serie_dps} nesta clínica. Troque a "Série da DPS" no cadastro da clínica e emita de novo.`);

          async function baixarXml(chave: string) {
            const c = await chamarPortal(db, cert!, `${portal.sefin}/nfse/${chave}`, { headers: { Accept: "application/json" } }).catch(() => null);
            return c?.json?.nfseXmlGZipB64 ? await gunzipB64(String(c.json.nfseXmlGZipB64)).catch(() => null) : null;
          }

          async function concluir(chave: string, xmlNfse: string | null) {
            const xml = xmlNfse ?? await baixarXml(chave);
            const numeroNfse = xml?.match(/<nNFSe>(\d+)<\/nNFSe>/)?.[1] ?? null;
            await db.from("nfse_notas").update({ status: "emitida", chave_acesso: chave, numero_nfse: numeroNfse, emitida_em: new Date().toISOString(), erros: null }).eq("id", notaId);
            if (xml) await db.from("nfse_documentos").upsert({ nota_id: notaId, empresa_id: nota!.empresa_id, xml_nfse: xml });
            return { id: notaId, status: "emitida", numero: numeroNfse };
          }
        } catch (e) {
          return await falhar((e as Error).message);
        }
      }
    }

    case "cancelar": {
      const { notaId, motivo, justificativa } = corpo;
      if (typeof notaId !== "string") return erro(400, "Nota inválida.");
      if (!MOTIVOS.includes(motivo as Motivo)) return erro(400, "Escolha o motivo do cancelamento.");
      if (typeof justificativa !== "string" || justificativa.length > 255) return erro(400, "A justificativa deve ter de 15 a 255 caracteres.");
      const { data: nota } = await admin.from("nfse_notas").select("id, empresa_id, emitente_id, chave_acesso, ambiente, status").eq("id", notaId).maybeSingle();
      if (!nota || (nota.empresa_id !== perfil.empresa_id && !souSteto)) return erro(404, "Nota não encontrada.");
      if (nota.status !== "emitida" || !nota.chave_acesso || !nota.ambiente) return erro(409, "Só uma nota emitida pode ser cancelada.");
      const em = await carregarEmitente(nota.emitente_id);
      if (!em) return erro(404, "Clínica não encontrada.");
      const chave = String(nota.chave_acesso);
      // O ambiente é o da nota: a clínica pode ter mudado de homologação para produção depois.
      const portal = PORTAL[nota.ambiente as Ambiente];
      try {
        const pedido = montarCancelamento({ tpAmb: portal.tpAmb, dhEvento: new Date(Date.now() - 60_000), cnpj: em.cnpj, chave, motivo: motivo as Motivo, justificativa });
        const cert = await certificadoDe(em);
        const lerEvento = async (r: RespostaPortal) => {
          if (r.status !== 200 && r.status !== 201) return null;
          const xml = typeof r.json?.eventoXmlGZipB64 === "string" ? await gunzipB64(r.json.eventoXmlGZipB64).catch(() => "") : "";
          return cancelaANota(xml, chave) ? xml : null;
        };
        const consultar = async () => {
          const r = await chamarPortal(admin, cert, `${portal.sefin}/nfse/${chave}/eventos/${TIPO_CANCELAMENTO}/1`, { headers: { Accept: "application/json" } }).catch(() => null);
          return r && lerEvento(r);
        };

        // Já cancelada no portal (à mão, ou por um pedido anterior que caiu no meio)? Só falta gravar aqui.
        let evento = await consultar();
        if (!evento) {
          const xml = '<?xml version="1.0" encoding="UTF-8"?>' + assinar(pedido, "infPedReg", cert);
          const r = await chamarPortal(admin, cert, `${portal.sefin}/nfse/${chave}/eventos`, {
            method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ pedidoRegistroEventoXmlGZipB64: await gzipB64(xml) }),
          }).catch(() => null);
          // Sem o comprovante na resposta, pergunta ao portal: a nota só vira cancelada com o registro em mãos.
          evento = (r && await lerEvento(r)) || await consultar();
          if (!evento) {
            const msgs = mensagensPortal(r?.json ?? null);
            if (msgs.length) return erro(422, `O portal não cancelou a nota: ${msgs.map((m) => [m.codigo, m.descricao].filter(Boolean).join(" - ")).join(" | ")}`);
            return erro(502, `O portal não confirmou o cancelamento${r ? ` (${r.status})` : ""}. Tente de novo em instantes: o Steto confere antes de pedir outra vez.`);
          }
        }
        const { error: e1 } = await admin.from("nfse_documentos").upsert({ nota_id: nota.id, empresa_id: nota.empresa_id, xml_cancelamento: evento, cancelada_em: new Date().toISOString(), cancelada_por: quem.user.id });
        const { error: e2 } = await admin.from("nfse_notas").update({ status: "cancelada" }).eq("id", nota.id).eq("status", "emitida");
        if (e1 || e2) return erro(500, "A nota foi cancelada no portal, mas o Steto não conseguiu gravar. Clique em cancelar de novo para atualizar aqui.");
        return resposta(200, { status: "cancelada" });
      } catch (e) {
        return erro(502, (e as Error).message);
      }
    }

    case "danfse": {
      if (typeof corpo.notaId !== "string") return erro(400, "Nota inválida.");
      const { data: nota } = await admin.from("nfse_notas").select("id, empresa_id, emitente_id, chave_acesso, ambiente, status").eq("id", corpo.notaId).maybeSingle();
      if (!nota || (nota.empresa_id !== perfil.empresa_id && !souSteto)) return erro(404, "Nota não encontrada.");
      if (!nota.chave_acesso || !nota.ambiente) return erro(400, "A nota ainda não foi emitida.");
      const em = await carregarEmitente(nota.emitente_id);
      if (!em) return erro(404, "Clínica não encontrada.");
      try {
        const c = await certificadoDe(em);
        const r = await chamarPortal(admin, c, `${PORTAL[nota.ambiente as Ambiente].adn}/danfse/${nota.chave_acesso}`, { headers: { Accept: "application/pdf" } });
        if (r.status !== 200 || !r.bytes.length) return erro(502, `O portal não entregou o PDF (${r.status}). Tente de novo em instantes.`);
        let bin = "";
        for (let i = 0; i < r.bytes.length; i += 0x8000) bin += String.fromCharCode(...r.bytes.subarray(i, i + 0x8000));
        return resposta(200, { pdfBase64: btoa(bin) });
      } catch (e) {
        return erro(502, (e as Error).message);
      }
    }

    default:
      return erro(400, "Ação desconhecida.");
  }
});
