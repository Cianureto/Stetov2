// HTML do resumo diário: tabelas simples com estilo inline (clientes de e-mail ignoram CSS externo), azul e branco.

export type Secao = {
  titulo: string;
  resumo: string;
  tom: "perigo" | "aviso";
  colunas: string[];
  linhas: string[][];
  mais?: number;
  link: string;
  rotuloLink: string;
};

const AZUL = "#1d4ed8";
const COR = { perigo: "#b42318", aviso: "#b54708" };
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function secaoHtml(s: Secao) {
  const th = s.colunas.map((c) => `<th align="left" style="padding:8px 10px;font-size:12px;color:#5b6478;font-weight:600;border-bottom:1px solid #e4e8f0">${esc(c)}</th>`).join("");
  const trs = s.linhas.map((l) => `<tr>${l.map((c) => `<td style="padding:8px 10px;font-size:13px;color:#1b2233;border-bottom:1px solid #f0f2f7">${esc(c)}</td>`).join("")}</tr>`).join("");
  const mais = s.mais && s.mais > 0 ? `<p style="margin:8px 0 0;font-size:12px;color:#5b6478">e mais ${s.mais}.</p>` : "";
  return `
  <tr><td style="padding:20px 24px 4px">
    <div style="font-size:16px;font-weight:700;color:${COR[s.tom]}">${esc(s.titulo)}</div>
    <div style="margin-top:4px;font-size:13px;color:#3a4256">${esc(s.resumo)}</div>
  </td></tr>
  <tr><td style="padding:8px 24px 0">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e4e8f0;border-radius:8px">
      <thead><tr style="background:#f6f8fc">${th}</tr></thead><tbody>${trs}</tbody>
    </table>${mais}
    <p style="margin:10px 0 0"><a href="${esc(s.link)}" style="font-size:13px;font-weight:600;color:${AZUL};text-decoration:none">${esc(s.rotuloLink)} →</a></p>
  </td></tr>`;
}

export function montarEmail(secoes: Secao[], { data, app }: { data: string; app: string }) {
  const assunto = secoes.length
    ? `Steto · resumo de ${data}: ${secoes.length} ${secoes.length === 1 ? "ponto de atenção" : "pontos de atenção"}`
    : `Steto · resumo de ${data}: tudo em dia`;
  const corpo = secoes.length
    ? secoes.map(secaoHtml).join("")
    : `<tr><td style="padding:24px;font-size:14px;color:#3a4256">Nada pendente hoje: contas, certificados, pendências e notas fiscais em dia.</td></tr>`;
  const html = `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#eff5ff;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eff5ff;padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border-radius:14px;overflow:hidden">
    <tr><td style="background:${AZUL};padding:20px 24px">
      <div style="font-size:20px;font-weight:700;color:#ffffff">Resumo do dia</div>
      <div style="margin-top:2px;font-size:13px;color:#dbe6ff">${esc(data)} · o que precisa de atenção na Steto</div>
    </td></tr>
    ${corpo}
    <tr><td style="padding:24px;font-size:12px;color:#5b6478">Enviado todo dia às 8h para os administradores. <a href="${esc(app)}" style="color:${AZUL}">Abrir o sistema</a></td></tr>
  </table>
</td></tr></table></body></html>`;
  const texto = [
    `Resumo do dia ${data}`,
    ...(secoes.length ? secoes.flatMap((s) => ["", s.titulo.toUpperCase(), s.resumo, ...s.linhas.map((l) => `- ${l.join(" | ")}`), ...(s.mais && s.mais > 0 ? [`e mais ${s.mais}.`] : []), `${s.rotuloLink}: ${s.link}`]) : ["", "Nada pendente hoje."]),
  ].join("\n");
  return { assunto, html, texto };
}
