import { describe, expect, it } from "vitest";
import type { Registro } from "@/api/types";
import { resumoDosRegistros } from "@/lib/resumoSelecao";

const reg = (situacao: Registro["situacao"], valorNf: number, valorFinalRepasse: number, valorTotalTributos = 0) =>
  ({ situacao, valorNf, valorFinalRepasse, valorTotalTributos }) as Registro;

describe("resumoDosRegistros", () => {
  it("soma só as linhas dadas, com cancelados fora do repasse", () => {
    const r = resumoDosRegistros([reg("pendente", 1000.1, 800.05, 100), reg("pago", 2000.2, 1500.1, 200), reg("cancelado", 500, 400)]);
    expect(r).toEqual({
      quantidade: 3, valorNf: 3500.3, tributos: 300, repasse: 2300.15, repassePago: 1500.1, repassePendente: 800.05, pendentes: 1, pagos: 1, cancelados: 1,
    });
  });

  it("sem linhas, tudo zero", () => {
    expect(resumoDosRegistros([])).toMatchObject({ quantidade: 0, valorNf: 0, repasse: 0 });
  });
});
