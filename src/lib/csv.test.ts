import { describe, expect, it } from "vitest";
import { gerarCsv } from "@/lib/csv";

describe("gerarCsv", () => {
  it("separador ponto e vírgula, decimal com vírgula e aspas quando precisa", () => {
    expect(gerarCsv([{ Cliente: 'Hospital "A"; Centro', Valor: 1234.5, Vazio: null }])).toBe('Cliente;Valor;Vazio\r\n"Hospital ""A""; Centro";1234,5;');
  });
  it("neutraliza texto que o Excel leria como fórmula, sem mexer em números", () => {
    expect(gerarCsv([{ A: "=HYPERLINK(1)", B: "+1", C: "@SOMA(1)", D: -5, E: "normal" }])).toBe("A;B;C;D;E\r\n'=HYPERLINK(1);'+1;'@SOMA(1);-5;normal");
  });
  it("lista vazia vira texto vazio", () => {
    expect(gerarCsv([])).toBe("");
  });
});
