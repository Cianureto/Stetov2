// Ponte para o Sistema Nacional da NFS-e (Sefin/ADN), rodando na Vercel em Node.
// O portal só pede o certificado do cliente numa renegociação TLS 1.2 (HelloRequest depois da requisição HTTP).
// O Deno das Edge Functions do Supabase (rustls) não faz renegociação e a conexão cai; o Node (OpenSSL) faz.
// A Edge Function "nfse" continua com toda a regra; aqui só se abre a conexão com o certificado e se devolve a
// resposta. Protegida por um segredo compartilhado (Vault do Supabase / variável PONTE_NFSE_SEGREDO na Vercel)
// e só conecta nos endereços do portal.
import https from "node:https";
import { timingSafeEqual } from "node:crypto";

export const maxDuration = 60;

const HOSTS = new Set(["sefin.nfse.gov.br", "sefin.producaorestrita.nfse.gov.br", "adn.nfse.gov.br", "adn.producaorestrita.nfse.gov.br"]);
const CABECALHOS = new Set(["accept", "content-type"]);
const LIMITE_RESPOSTA = 3_000_000;

const json = (status: number, corpo: unknown) => Response.json(corpo, { status });

function segredoConfere(recebido: string) {
  const esperado = process.env.PONTE_NFSE_SEGREDO ?? "";
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return esperado.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}

type Pedido = { url: string; metodo: "GET" | "POST"; cabecalhos: Record<string, string>; corpo: string | null; cert: string; chave: string };

function lerPedido(c: Record<string, unknown>): Pedido | string {
  if (typeof c.url !== "string" || typeof c.cert !== "string" || typeof c.chave !== "string") return "Pedido incompleto.";
  const metodo = c.metodo === "POST" ? "POST" : c.metodo === undefined || c.metodo === "GET" ? "GET" : null;
  if (!metodo) return "Método inválido.";
  let alvo: URL;
  try { alvo = new URL(c.url); } catch { return "Endereço inválido."; }
  if (alvo.protocol !== "https:" || !HOSTS.has(alvo.hostname) || alvo.port) return "Endereço fora do portal da NFS-e.";
  const cabecalhos: Record<string, string> = {};
  if (c.cabecalhos && typeof c.cabecalhos === "object") {
    for (const [k, v] of Object.entries(c.cabecalhos as Record<string, unknown>)) if (CABECALHOS.has(k.toLowerCase()) && typeof v === "string") cabecalhos[k] = v;
  }
  const corpo = typeof c.corpo === "string" ? c.corpo : null;
  if (corpo && corpo.length > 2_000_000) return "Corpo grande demais.";
  return { url: alvo.toString(), metodo, cabecalhos, corpo, cert: c.cert, chave: c.chave };
}

function chamar(p: Pedido): Promise<{ status: number; contentType: string; corpo: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = https.request(p.url, {
      method: p.metodo, headers: p.cabecalhos, cert: p.cert, key: p.chave,
      // Sem reaproveitar conexão entre clínicas. node:https só fala HTTP/1.1 (o portal recusa HTTP/2 aqui).
      agent: false, timeout: 40_000,
    }, (res) => {
      const partes: Buffer[] = [];
      let total = 0;
      res.on("data", (pedaco: Buffer) => {
        total += pedaco.length;
        if (total > LIMITE_RESPOSTA) req.destroy(new Error("Resposta grande demais."));
        else partes.push(pedaco);
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, contentType: String(res.headers["content-type"] ?? ""), corpo: Buffer.concat(partes) }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("O portal demorou demais para responder.")));
    req.on("error", reject);
    if (p.corpo) req.write(p.corpo);
    req.end();
  });
}

export async function POST(request: Request) {
  if (!segredoConfere(request.headers.get("x-ponte-segredo") ?? "")) return json(401, { erro: "Não autorizado." });
  let bruto: unknown;
  try { bruto = await request.json(); } catch { return json(400, { erro: "Requisição inválida." }); }
  if (!bruto || typeof bruto !== "object") return json(400, { erro: "Requisição inválida." });
  const pedido = lerPedido(bruto as Record<string, unknown>);
  if (typeof pedido === "string") return json(400, { erro: pedido });
  try {
    const r = await chamar(pedido);
    return json(200, { status: r.status, contentType: r.contentType, corpoBase64: r.corpo.toString("base64") });
  } catch (e) {
    return json(502, { erro: `Sem resposta do portal: ${(e as Error).message}` });
  }
}
