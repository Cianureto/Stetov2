import { describe, expect, it } from "vitest";
import { calcularPrevia } from "@/lib/nfse-previa";

const CPF = "52998224725";
const clinica = { opSimples: 1 as const, regimeApuracaoSn: null, tribMunicipal: 3, classificacaoIbsCbs: "200029", indicadorOperacao: "030101" };

describe("calcularPrevia", () => {
  it("bate com uma nota de R$ 14.000,00 emitida no site do Emissor Nacional", () => {
    const { iss, ibsCbs } = calcularPrevia(clinica, 14000, "2026-12-09", CPF);
    expect(iss).toEqual({ aliquota: 3, valor: 420 });
    expect(ibsCbs).toMatchObject({ cst: "200", valores: { base: 13580, ibs: 5.43, cbs: 48.89, total: 54.32 } });
  });
  it("não inventa valor: 2027 em diante e classificação desconhecida ficam para o portal", () => {
    expect(calcularPrevia(clinica, 100, "2027-01-02", CPF).ibsCbs?.valores).toBeNull();
    expect(calcularPrevia({ ...clinica, classificacaoIbsCbs: "200028" }, 100, "2026-12-09", CPF).ibsCbs?.valores).toBeNull();
  });
  it("Simples sem os códigos: sem ISS estimado e sem IBS/CBS", () => {
    expect(calcularPrevia({ opSimples: 3, regimeApuracaoSn: 1, tribMunicipal: null, classificacaoIbsCbs: null, indicadorOperacao: null }, 100, "2026-12-09", CPF)).toEqual({ iss: null, federaisNaoRetidos: false, ibsCbs: null });
  });
  it("bate com uma nota de R$ 100,00 de clínica do Simples emitida no site: ISS não sai da base", () => {
    const simples = { ...clinica, opSimples: 3 as const, regimeApuracaoSn: 1, tribMunicipal: null };
    const p = calcularPrevia(simples, 100, "2026-11-30", CPF);
    expect(p).toMatchObject({ iss: null, federaisNaoRetidos: true, ibsCbs: { valores: { base: 100, ibs: 0.04, cbs: 0.36, total: 0.4 } } });
    expect(calcularPrevia({ ...simples, regimeApuracaoSn: 2 }, 100, "2026-11-30", CPF).ibsCbs?.valores).toBeNull();
    expect(calcularPrevia(simples, 100, "2026-11-30", "11222333000181").federaisNaoRetidos).toBe(false);
  });
});
