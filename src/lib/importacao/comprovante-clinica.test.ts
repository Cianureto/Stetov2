import { describe, expect, it } from "vitest";
import { lerComprovanteClinica, tributacaoSugerida } from "./comprovante-clinica";

// Mesmo desenho do comprovante da prefeitura de Fortaleza (posições reais), com dados fictícios.
const COMPROVANTE = [
  [44, 705, "NÚMERO DE INSCRIÇÃO"], [67, 694, "123456-7"], [156, 705, "COMPROVANTE DE INSCRIÇÃO E DE"],
  [458, 709, "DATA INÍCIO ATIVIDADE NO"], [487, 702, "MUNICÍPIO"], [481, 690, "01/02/2020"],
  [39, 656, "NOME / RAZÃO SOCIAL"], [39, 645, "CLINICA EXEMPLO LTDA"], [521, 656, "CPF/CNPJ"], [464, 645, "11.222.333/0001-81"],
  [39, 615, "NOME DE FANTASIA"], [39, 604, "SORRISO EXEMPLO"],
  [39, 575, "CÓDIGO E DESCRIÇÃO DA ATIVIDADE ECONÔMICA PRINCIPAL / OCUPAÇÃO"], [39, 564, "863050401 - ATIVIDADE ODONTOLÓGICA"],
  [40, 467, "LOGRADOURO"], [40, 456, "RUA DAS FLORES, 100"], [501, 467, "COMPLEMENTO"], [508, 456, "SALA_2"],
  [40, 441, "BAIRRO"], [40, 430, "CENTRO"], [374, 441, "CEP"], [357, 430, "60000-000"],
  [454, 441, "MUNICÍPIO"], [443, 430, "FORTALEZA"], [549, 441, "UF"], [545, 430, "CE"],
  [252, 398, "REGIME DE TRIBUTAÇÃO"], [275, 387, "NORMAL"],
  [39, 357, "OPTANTE DO SIMEI"], [39, 346, "NÃO"], [135, 357, "OPTANTE DO SIMPLES NACIONAL"], [185, 346, "NÃO"],
  [273, 351, "DATA DA OPÇÃO NO SIMPLES / SIMEI"],
].map(([x, y, texto]) => ({ x: x as number, y: y as number, texto: texto as string }));

describe("comprovante de inscrição da clínica", () => {
  it("preenche identificação, endereço e regime", () => {
    expect(lerComprovanteClinica(COMPROVANTE)).toEqual({
      cnpj: "11222333000181", inscricaoMunicipal: "123456-7", razaoSocial: "CLINICA EXEMPLO LTDA", nomeFantasia: "SORRISO EXEMPLO",
      atividade: "863050401 - ATIVIDADE ODONTOLÓGICA", logradouro: "RUA DAS FLORES", numero: "100", complemento: "SALA 2",
      bairro: "CENTRO", cep: "60000000", municipio: "FORTALEZA", uf: "CE", opSimples: 1,
    });
  });

  it("reconhece optante do Simples", () => {
    const simples = COMPROVANTE.map((i) => (i.x === 185 && i.y === 346 ? { ...i, texto: "SIM" } : i));
    expect(lerComprovanteClinica(simples).opSimples).toBe(3);
  });

  it("não inventa campos que o PDF não tem", () => {
    expect(lerComprovanteClinica([{ x: 10, y: 10, texto: "OUTRO DOCUMENTO" }])).toEqual({});
  });

  it("sugere o código de tributação pela atividade", () => {
    expect(tributacaoSugerida("863050401 - ATIVIDADE ODONTOLÓGICA")).toBe("041201");
    expect(tributacaoSugerida("TREINAMENTO")).toBeUndefined();
  });
});
