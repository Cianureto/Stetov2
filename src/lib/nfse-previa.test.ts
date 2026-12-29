import { describe, expect, it } from "vitest";
import { calcularPrevia } from "@/lib/nfse-previa";

const clinica = { opSimples: 1 as const, tribMunicipal: 3, classificacaoIbsCbs: "200029", indicadorOperacao: "030101" };

describe("calcularPrevia", () => {
  it("bate com uma nota de R$ 14.000,00 emitida no site do Emissor Nacional", () => {
    const { iss, ibsCbs } = calcularPrevia(clinica, 14000, "2026-12-09");
    expect(iss).toEqual({ aliquota: 3, valor: 420 });
    expect(ibsCbs).toMatchObject({ cst: "200", valores: { base: 13580, ibs: 5.43, cbs: 48.89, total: 54.32 } });
  });
  it("não inventa valor: 2027 em diante e classificação desconhecida ficam para o portal", () => {
    expect(calcularPrevia(clinica, 100, "2027-01-02").ibsCbs?.valores).toBeNull();
    expect(calcularPrevia({ ...clinica, classificacaoIbsCbs: "200028" }, 100, "2026-12-09").ibsCbs?.valores).toBeNull();
  });
  it("Simples sem os códigos: sem ISS estimado e sem IBS/CBS", () => {
    expect(calcularPrevia({ opSimples: 3, tribMunicipal: null, classificacaoIbsCbs: null, indicadorOperacao: null }, 100, "2026-12-09")).toEqual({ iss: null, ibsCbs: null });
  });
});
