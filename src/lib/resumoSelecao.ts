import type { Registro, ResumoRegistros } from "@/api/types";

const centavos = (v: number) => Math.round(v * 100) / 100;

/**
 * Resumo só das linhas selecionadas, com as mesmas regras do `resumo_registros` do banco
 * (o repasse ignora cancelados; pago e pendente pela situação).
 */
export function resumoDosRegistros(linhas: Iterable<Registro>): ResumoRegistros {
  const r: ResumoRegistros = { quantidade: 0, valorNf: 0, tributos: 0, repasse: 0, repassePago: 0, repassePendente: 0, pendentes: 0, pagos: 0, cancelados: 0 };
  for (const l of linhas) {
    r.quantidade++;
    r.valorNf += Number(l.valorNf) || 0;
    r.tributos += Number(l.valorTotalTributos) || 0;
    const repasse = Number(l.valorFinalRepasse) || 0;
    if (l.situacao !== "cancelado") r.repasse += repasse;
    if (l.situacao === "pago") { r.repassePago += repasse; r.pagos++; }
    if (l.situacao === "pendente") { r.repassePendente += repasse; r.pendentes++; }
    if (l.situacao === "cancelado") r.cancelados++;
  }
  return { ...r, valorNf: centavos(r.valorNf), tributos: centavos(r.tributos), repasse: centavos(r.repasse), repassePago: centavos(r.repassePago), repassePendente: centavos(r.repassePendente) };
}
