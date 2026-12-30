import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lerCamposDanfse, type DadosDanfse } from "@/lib/danfse-campos";
import { gerarDanfse } from "@/lib/danfse-pdf";
import { lerDanfse, type ItemTexto } from "@/lib/importacao/danfse";

const CHAVE = "23044002211222333000181000000000000726120000000001";
const logo = new Uint8Array(readFileSync("src/assets/nfse/logo-nfse.png"));

// Dados fictícios, na estrutura real do XML devolvido pelo portal.
function xml({ descricao = "SERVIÇOS ODONTOLÓGICOS", amb = 1, compet = "2026-12-30", pisCofins = "<tpRetPisCofins>0</tpRetPisCofins>", ibs = true } = {}) {
  return `<?xml version="1.0" encoding="utf-8"?><NFSe versao="1.01" xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS${CHAVE}"><xLocEmi>Fortaleza</xLocEmi><xLocPrestacao>Fortaleza</xLocPrestacao><nNFSe>7</nNFSe><cLocIncid>2304400</cLocIncid><xLocIncid>Fortaleza</xLocIncid><xTribNac>Odontologia.</xTribNac><xTribMun>Atividade odontológica</xTribMun><ambGer>2</ambGer><cStat>100</cStat><dhProc>2026-12-30T09:02:32-03:00</dhProc><emit><CNPJ>11222333000181</CNPJ><xNome>CLINICA EXEMPLO LTDA</xNome><enderNac><xLgr>RUA A</xLgr><nro>10</nro><xBairro>CENTRO</xBairro><cMun>2304400</cMun><UF>CE</UF><CEP>60000001</CEP></enderNac><fone>8533334444</fone></emit><valores><vBC>1000.00</vBC><pAliqAplic>3.00</pAliqAplic><vISSQN>30.00</vISSQN><vLiq>1000.00</vLiq></valores>${
    ibs ? `<IBSCBS><cLocalidadeIncid>2304400</cLocalidadeIncid><xLocalidadeIncid>Fortaleza</xLocalidadeIncid><valores><vBC>970.00</vBC><vCalcReeRepRes>0.00</vCalcReeRepRes><uf><pIBSUF>0.10</pIBSUF><pRedAliqUF>60.00</pRedAliqUF><pAliqEfetUF>0.04</pAliqEfetUF></uf><mun><pIBSMun>0.00</pIBSMun><pRedAliqMun>60.00</pRedAliqMun><pAliqEfetMun>0.00</pAliqEfetMun></mun><fed><pCBS>0.90</pCBS><pRedAliqCBS>60.00</pRedAliqCBS><pAliqEfetCBS>0.36</pAliqEfetCBS></fed></valores><totCIBS><vTotNF>1000.00</vTotNF><gIBS><vIBSTot>0.39</vIBSTot><gIBSUFTot><vIBSUF>0.39</vIBSUF></gIBSUFTot><gIBSMunTot><vIBSMun>0.00</vIBSMun></gIBSMunTot></gIBS><gCBS><vCBS>3.49</vCBS></gCBS></totCIBS></IBSCBS>` : ""
  }<DPS versao="1.01"><infDPS><tpAmb>${amb}</tpAmb><dhEmi>2026-12-30T09:01:32-03:00</dhEmi><serie>2</serie><nDPS>25</nDPS><dCompet>${compet}</dCompet><tpEmit>1</tpEmit><cLocEmi>2304400</cLocEmi><prest><CNPJ>11222333000181</CNPJ><regTrib><opSimpNac>1</opSimpNac><regEspTrib>0</regEspTrib></regTrib></prest><toma><CPF>52998224725</CPF><xNome>MARIA DE TESTE</xNome><end><endNac><cMun>2303709</cMun><CEP>61600000</CEP></endNac><xLgr>Rua B</xLgr><nro>20</nro><xBairro>Praia</xBairro></end></toma><serv><locPrest><cLocPrestacao>2304400</cLocPrestacao></locPrest><cServ><cTribNac>041201</cTribNac><cTribMun>001</cTribMun><xDescServ>${descricao}</xDescServ><cNBS>123012300</cNBS></cServ></serv><valores><vServPrest><vServ>1000.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><tribFed><piscofins>${pisCofins}</piscofins><vRetCSLL>10.00</vRetCSLL></tribFed><totTrib><pTotTrib><pTotTribFed>6.15</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>3.00</pTotTribMun></pTotTrib></totTrib></trib></valores>${
    ibs ? "<IBSCBS><finNFSe>0</finNFSe><cIndOp>030101</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>200</CST><cClassTrib>200029</cClassTrib></gIBSCBS></trib></valores></IBSCBS>" : ""
  }</infDPS></DPS></infNFSe></NFSe>`;
}
const dados = (x: string, cancelada = false): DadosDanfse => ({ xml: x, cancelada, tomador: { codigoMunicipio: "2303709", municipio: "Caucaia" } });

/** Todos os campos num mapa rótulo → valor (o último vale, menos no prestador/tomador, que repetem rótulos). */
function campos(x: string) {
  const n = lerCamposDanfse(dados(x));
  return { n, v: Object.fromEntries(n.blocos.flatMap((b) => ("frase" in b ? [] : b.linhas.flat().map(([r, valor]) => [r, valor])))) as Record<string, string> };
}

async function lerPdf(pdf: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
  const conteudo = await (await doc.getPage(1)).getTextContent();
  const itens: ItemTexto[] = conteudo.items.flatMap((i) => ("str" in i && i.str.trim() ? [{ texto: i.str, x: i.transform[4], y: i.transform[5] }] : []));
  return { paginas: doc.numPages, itens, textos: itens.map((i) => i.texto) };
}

describe("campos do DANFSe", () => {
  it("lê valores, códigos e município do tomador", () => {
    const { n, v } = campos(xml());
    expect(n.chave).toBe(CHAVE);
    expect(v["Código de Tributação Nacional/Municipal"]).toBe("04.12.01 / 001");
    expect(v["Código da NBS"]).toBe("1.2301.23.00");
    expect(v["Município / Sigla UF"]).toBe("Caucaia / CE");
    expect(v["Exclusões e Reduções da Base de Cálculo"]).toBe("R$ 30,00");
    expect(v["Total do IBS/CBS"]).toBe("R$ 3,88");
    expect(v["Descrição Contrib. Sociais - Retidas"]).toBe("0 - PIS/COFINS/CSLL Não Retidos");
    expect(n.totaisTributos).toContain("Federais: 6,15 %; Estaduais: 0,00 %; Municipais: 3,00 %;");
  });

  it("com PIS/COFINS retidos, soma nas contribuições retidas e zera o débito próprio", () => {
    const { v } = campos(xml({ pisCofins: "<vPis>6.50</vPis><vCofins>30.00</vCofins><tpRetPisCofins>1</tpRetPisCofins>" }));
    expect(v["Contribuições Sociais - Retidas"]).toBe("R$ 46,50");
    expect(v["PIS - Débito Apuração Própria"]).toBe("R$ 0,00");
  });

  it("nota sem IBS/CBS deixa o bloco com traços, e a partir de 2027 some a linha de PIS/COFINS", () => {
    expect(campos(xml({ ibs: false })).v["Exclusões e Reduções da Base de Cálculo"]).toBe("");
    expect(campos(xml({ compet: "2027-01-05" })).v).not.toHaveProperty("PIS - Débito Apuração Própria");
  });

  it("não usa o município do cadastro se o código for outro", () => {
    const n = lerCamposDanfse({ xml: xml(), tomador: { codigoMunicipio: "3550308", municipio: "São Paulo" } });
    expect(JSON.stringify(n.blocos)).not.toContain("São Paulo");
  });

  it("recusa arquivo que não é NFS-e", () => {
    expect(() => lerCamposDanfse(dados("<html/>"))).toThrow("não é uma NFS-e");
  });
});

describe("PDF do DANFSe", () => {
  it("é lido de volta pelo próprio importador de DANFSe", async () => {
    const { paginas, itens, textos } = await lerPdf(await gerarDanfse(dados(xml()), logo));
    expect(paginas).toBe(1);
    expect(lerDanfse(itens)).toMatchObject({ numeroNfs: "7", clienteNome: "MARIA DE TESTE", clienteDocumento: "52998224725", empresaContabilCnpj: "11222333000181", valorNf: 1000, aliquotas: { iss: 3 } });
    expect(textos).not.toContain("CANCELADA");
    expect(textos).not.toContain("NFS-e SEM VALIDADE JURÍDICA");
  });

  it("marca a cancelada e a de homologação", async () => {
    const { textos } = await lerPdf(await gerarDanfse(dados(xml({ amb: 2 }), true), logo));
    expect(textos).toEqual(expect.arrayContaining(["CANCELADA", "NFS-e SEM VALIDADE JURÍDICA"]));
  });

  it("descrição enorme ou com emoji não falha nem passa do canhoto", async () => {
    const { paginas, itens } = await lerPdf(await gerarDanfse(dados(xml({ descricao: `Consulta 😀 ${"x".repeat(400)}\n${"linha\n".repeat(60)}` })), logo));
    expect(paginas).toBe(1);
    const y = (t: string) => itens.find((i) => i.texto.startsWith(t))!.y;
    expect(y("Totais Aproximados")).toBeGreaterThan(y("DATA CIENTIFICAÇÃO"));
  });
});
