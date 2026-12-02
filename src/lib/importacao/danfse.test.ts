import { describe, expect, it } from "vitest";
import { lerDanfse, type ItemTexto } from "@/lib/importacao/danfse";
import { nomeDoMedicoNoArquivo } from "@/lib/importacao/nfse";

// Itens de texto no mesmo layout da DANFSe v2.0 (posições como o pdf.js devolve), com dados fictícios.
function danfse(sobrescrever: Record<string, string> = {}, descricao = ["Plantões médicos de outubro. DADOS BANCARIOS BANCO INTER - 077 AGENCIA: 0001", "CONTA: 1234567-8 CHAVE PIX: medico@exemplo.com"]): ItemTexto[] {
  const v = (rotulo: string, padrao: string) => sobrescrever[rotulo] ?? padrao;
  const par = (rotulo: string, valor: string, x: number, y: number): ItemTexto[] => [
    { texto: rotulo, x, y },
    { texto: v(rotulo, valor), x, y: y - 8 },
  ];
  return [
    { texto: "DANFSe v2.0", x: 230, y: 800 },
    { texto: "CHAVE DE ACESSO DA NFS-e", x: 12, y: 785 },
    ...par("NÚMERO DA NFS-e", "27", 12, 771),
    ...par("COMPETÊNCIA DA NFS-e", "15/10/2026", 156, 771),
    ...par("SITUAÇÃO DA NFS-e", "NFS-e Gerada", 156, 730),
    { texto: "PRESTADOR / FORNECEDOR", x: 12, y: 710 },
    ...par("CNPJ / CPF / NIF", "11.222.333/0001-81", 156, 711).map((i, n) => (n ? i : { ...i })),
    ...par("Nome / Nome Empresarial", "CLINICA EXEMPLO SERVICOS MEDICOS LTDA", 12, 691),
    { texto: "TOMADOR / ADQUIRENTE", x: 12, y: 633 },
    { texto: "CNPJ / CPF / NIF", x: 156, y: 634 },
    { texto: "45.723.174/0001-10", x: 156, y: 626 },
    { texto: "Nome / Nome Empresarial", x: 12, y: 615 },
    { texto: "HOSPITAL FICTICIO LTDA", x: 12, y: 607 },
    { texto: "Telefone", x: 446, y: 634 },
    { texto: "(31) 3222-1100", x: 446, y: 626 },
    { texto: "Município / Sigla UF", x: 301, y: 615 },
    { texto: "Belo Horizonte / MG", x: 301, y: 607 },
    { texto: "Código IBGE / CEP", x: 446, y: 615 },
    { texto: "31.06200 / 30.130-000", x: 446, y: 607 },
    { texto: "Endereço", x: 12, y: 596 },
    { texto: "RUA FICTICIA, 200, SALA 5, FUNCIONARIOS", x: 12, y: 588 },
    { texto: "E-mail", x: 301, y: 596 },
    { texto: "-", x: 301, y: 588 },
    { texto: "SERVIÇO PRESTADO", x: 12, y: 558 },
    { texto: "Descrição do Serviço", x: 12, y: 528 },
    ...descricao.map((texto, i) => ({ texto, x: 12, y: 520 - i * 8 })),
    { texto: "TRIBUTAÇÃO MUNICIPAL (ISSQN)", x: 12, y: 499 },
    ...par("BC ISSQN", "R$ 10.000,00", 12, 481),
    ...par("Alíquota Aplicada", "2,00 %", 156, 481),
    ...par("Retenção do ISSQN", "Não Retido", 301, 481),
    ...par("ISSQN Apurado", "R$ 200,00", 446, 481),
    { texto: "TRIBUTAÇÃO FEDERAL (EXCETO CBS)", x: 12, y: 461 },
    ...par("IRRF", "R$ 150,00", 156, 462),
    ...par("Contribuições Sociais - Retidas", "R$ 465,00", 446, 462),
    ...par("Descrição Contrib. Sociais - Retidas", "3 - PIS/COFINS/CSLL Retidos", 301, 443),
    ...par("VALOR DA OPERAÇÃO / SERVIÇO", "R$ 10.000,00", 156, 346),
    ...par("VALOR LÍQUIDO DA NFS-e", "R$ 9.385,00", 156, 327),
  ];
}

describe("lerDanfse", () => {
  it("lê os campos pela posição de cada rótulo", () => {
    const n = lerDanfse(danfse(), "NFS 27 - DRA. MARIA SOUZA - HOSPITAL.pdf");
    expect(n).toMatchObject({
      numeroNfs: "27",
      competencia: "2026-10-01",
      clienteNome: "HOSPITAL FICTICIO LTDA",
      clienteDocumento: "45723174000110",
      empresaContabilNome: "CLINICA EXEMPLO SERVICOS MEDICOS LTDA",
      empresaContabilCnpj: "11222333000181",
      prestadorNome: "MARIA SOUZA",
      valorNf: 10000,
      situacao: "pendente",
      banco: "INTER - 077",
      agencia: "0001",
      conta: "1234567-8",
      chavePix: "medico@exemplo.com",
      clienteTelefone: "(31) 3222-1100",
      clienteEmail: "",
      clienteEndereco: "RUA FICTICIA, 200, SALA 5, FUNCIONARIOS — Belo Horizonte/MG — CEP 30130-000",
    });
  });

  it("reparte as contribuições sociais somadas em PIS, COFINS e CSLL", () => {
    expect(lerDanfse(danfse()).aliquotas).toEqual({ pis: 0.65, cofins: 3, csll: 1, ir: 1.5, iss: 2 });
    // Só PIS/COFINS retidos: o total fica entre os dois.
    const a = lerDanfse(danfse({ "Contribuições Sociais - Retidas": "R$ 365,00", "Descrição Contrib. Sociais - Retidas": "PIS/COFINS Retidos" })).aliquotas;
    expect(a).toMatchObject({ pis: 0.65, cofins: 3, csll: 0 });
  });

  it("ISS retido fica zerado, como no XML", () => {
    expect(lerDanfse(danfse({ "Retenção do ISSQN": "Retido pelo Tomador" })).aliquotas.iss).toBe(0);
  });

  it("nota cancelada e sem tributos federais", () => {
    const n = lerDanfse(danfse({ "SITUAÇÃO DA NFS-e": "NFS-e Cancelada", IRRF: "-", "Contribuições Sociais - Retidas": "-" }));
    expect(n.situacao).toBe("cancelado");
    expect(n.aliquotas).toMatchObject({ pis: 0, cofins: 0, csll: 0, ir: 0 });
  });

  it("acha o médico na descrição antes do nome do arquivo", () => {
    const n = lerDanfse(danfse({}, ["Serviços médicos prestados por: JOAO PEREIRA", "DADOS BANCARIOS BANCO ITAU - 341"]), "NFS 27 - DR. OUTRO - HOSP.pdf");
    expect(n.prestadorNome).toBe("JOAO PEREIRA");
  });

  it("recusa PDF que não é DANFSe e PDF sem texto", () => {
    expect(() => lerDanfse([{ texto: "Boleto bancário", x: 10, y: 10 }])).toThrow(/não é uma DANFSe/);
    expect(() => lerDanfse([])).toThrow(/escaneado/);
  });
});

describe("nomeDoMedicoNoArquivo", () => {
  it("pega o trecho com DR/DRA", () => {
    expect(nomeDoMedicoNoArquivo("NFS 01 - DR. JOSE - HOSPITAL.pdf")).toBe("JOSE");
    expect(nomeDoMedicoNoArquivo("nota_dra ana lima.xml")).toBe("ANA LIMA");
    expect(nomeDoMedicoNoArquivo("NFS 01 - HOSPITAL.pdf")).toBe("");
  });
});

describe("lerDanfse — código das contribuições", () => {
  it("4 - PIS/COFINS Retidos, CSLL Não Retido: a CSLL fica fora", () => {
    const a = lerDanfse(danfse({ "Contribuições Sociais - Retidas": "R$ 365,00", "Descrição Contrib. Sociais - Retidas": "4 - PIS/COFINS Retidos, CSLL Não Retido" })).aliquotas;
    expect(a).toMatchObject({ pis: 0.65, cofins: 3, csll: 0 });
  });
});
