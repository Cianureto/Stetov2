import { describe, expect, it } from "vitest";
import { conferirOcupante, montarDps, validar, type EntradaDps } from "../../supabase/functions/nfse/dps";

// Dados fictícios.
const entrada = (emitente: Partial<EntradaDps["emitente"]> = {}): EntradaDps => ({
  tpAmb: 2, dhEmi: new Date("2026-12-29T15:00:00Z"), serie: 1, numero: 5, competencia: "2026-12-29", valor: 100, descricao: "REFERENTE A SERVIÇOS ODONTOLÓGICOS",
  tomador: { documento: "52998224725", nome: "Pessoa Teste" },
  emitente: {
    cnpj: "11222333000181", codigoMunicipio: "2304400", opSimples: 1, codigoTributacaoNacional: "041201", codigoTributacaoMunicipal: "001", codigoNbs: "123012300",
    tributos: { federal: 6.15, estadual: 0, municipal: 3 }, classificacaoIbsCbs: "200029", indicadorOperacao: "030101", ...emitente,
  },
});

describe("conferirOcupante", () => {
  const nota = { documento: "529.982.247-25", valor: 100 };
  const xml = montarDps(entrada()).xml;
  it("reconhece a própria nota, a de outro sistema e a do Steto com dados diferentes", () => {
    expect(conferirOcupante(xml, nota)).toBe("esta");
    expect(conferirOcupante(xml.replace("Steto-NFSe-1.0", "OutroSistema"), nota)).toBe("outro");
    expect(conferirOcupante(xml, { ...nota, valor: 45 })).toBe("divergente");
    expect(conferirOcupante(xml, { ...nota, documento: "11144477735" })).toBe("divergente");
  });
});

describe("IBS/CBS na DPS", () => {
  it("vai depois dos valores, na ordem do leiaute 1.01, com o CST tirado da classificação", () => {
    expect(montarDps(entrada()).xml).toContain(
      "</trib></valores><IBSCBS><finNFSe>0</finNFSe><cIndOp>030101</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>200</CST><cClassTrib>200029</cClassTrib></gIBSCBS></trib></valores></IBSCBS></infDPS>",
    );
  });
  it("fora do Simples é obrigatório; no Simples a nota sai sem o grupo", () => {
    const sem = { classificacaoIbsCbs: null, indicadorOperacao: null };
    expect(validar(entrada(sem)).join()).toContain("IBS/CBS");
    expect(montarDps(entrada({ ...sem, opSimples: 3, regimeApuracaoSn: 1, aliquotaSimples: 6 })).xml).not.toContain("IBSCBS");
  });
  it("tributos federais: não retidos com tomador pessoa física, fora do Simples ou ME/EPP com IBS/CBS", () => {
    const grupo = "</tribMun><tribFed><piscofins><CST>00</CST><tpRetPisCofins>0</tpRetPisCofins></piscofins></tribFed><totTrib>";
    expect(montarDps(entrada()).xml).toContain(grupo);
    expect(montarDps({ ...entrada(), tomador: { documento: "11222333000181", nome: "Empresa Teste" } }).xml).not.toContain("tribFed");
    const me = { opSimples: 3 as const, regimeApuracaoSn: 1, aliquotaSimples: 7.26 };
    expect(montarDps(entrada(me)).xml).toContain(`${grupo}<pTotTribSN>7.26</pTotTribSN>`);
    expect(montarDps(entrada({ ...me, classificacaoIbsCbs: null, indicadorOperacao: null })).xml).not.toContain("tribFed");
    expect(montarDps(entrada({ opSimples: 2 })).xml).not.toContain("tribFed");
  });
  it("exige os dois códigos e o NBS", () => {
    expect(validar(entrada({ indicadorOperacao: null }))).toHaveLength(1);
    expect(validar(entrada({ codigoNbs: null })).join()).toContain("NBS");
  });
});
