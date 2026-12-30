import type { EmitenteNfse } from "@/api/types";

/** Redução das alíquotas por classificação tributária (cClassTrib), em %. Só as conferidas; as demais ficam para o portal. */
const REDUCAO: Record<string, number> = {
  "000001": 0, // tributação integral
  "200029": 60, // serviços de saúde (conferida com NFS-e emitidas no site do Emissor Nacional)
};
/** Alíquotas de teste de 2026 (LC 214/2025). A partir de 2027 mudam: a prévia deixa o cálculo para o portal. */
const ALIQUOTAS_2026 = { ibsEstadual: 0.1, ibsMunicipal: 0, cbs: 0.9 };

const centavos = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const parte = (base: number, pct: number) => centavos((base * pct) / 100);

export type TributosPrevia = {
  /** null = quem define é o portal (ou é recolhido pelo Simples). */
  iss: { aliquota: number; valor: number } | null;
  /** Vai "0 - PIS/COFINS/CSLL Não Retidos" (mesma regra de `tribFed` em supabase/functions/nfse/dps.ts). */
  federaisNaoRetidos: boolean;
  ibsCbs: { cst: string; classificacao: string; indicador: string; valores: ValoresIbsCbs | null } | null;
};
type ValoresIbsCbs = { base: number; reducao: number; aliquotaIbs: number; ibs: number; aliquotaCbs: number; cbs: number; total: number };

/** Estimativa dos tributos antes de emitir. O valor oficial é sempre o que o portal calcula na emissão. */
export function calcularPrevia(
  em: Pick<EmitenteNfse, "opSimples" | "regimeApuracaoSn" | "tribMunicipal" | "classificacaoIbsCbs" | "indicadorOperacao">,
  valor: number,
  competencia: string,
  docTomador: string,
): TributosPrevia {
  const iss = em.opSimples === 1 && em.tribMunicipal !== null ? { aliquota: em.tribMunicipal, valor: parte(valor, em.tribMunicipal) } : null;
  const federaisNaoRetidos = docTomador.length === 11 && (em.opSimples === 1 || (em.opSimples === 3 && !!em.classificacaoIbsCbs));
  if (!em.classificacaoIbsCbs || !em.indicadorOperacao) return { iss, federaisNaoRetidos, ibsCbs: null };
  // ISS que sai da base: o da nota, ou nenhum quando é recolhido pelo Simples. Nos outros casos, só o portal sabe.
  const issNaBase = iss ? iss.valor : em.opSimples === 3 && em.regimeApuracaoSn === 1 ? 0 : null;
  const reducao = REDUCAO[em.classificacaoIbsCbs];
  let valores: ValoresIbsCbs | null = null;
  if (issNaBase !== null && reducao !== undefined && competencia.startsWith("2026")) {
    const base = centavos(valor - issNaBase);
    const fator = 1 - reducao / 100;
    const aliquotaIbs = (ALIQUOTAS_2026.ibsEstadual + ALIQUOTAS_2026.ibsMunicipal) * fator;
    const aliquotaCbs = ALIQUOTAS_2026.cbs * fator;
    const ibs = parte(base, aliquotaIbs), cbs = parte(base, aliquotaCbs);
    valores = { base, reducao, aliquotaIbs, ibs, aliquotaCbs, cbs, total: centavos(ibs + cbs) };
  }
  return { iss, federaisNaoRetidos, ibsCbs: { cst: em.classificacaoIbsCbs.slice(0, 3), classificacao: em.classificacaoIbsCbs, indicador: em.indicadorOperacao, valores } };
}
