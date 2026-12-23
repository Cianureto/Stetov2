import { describe, expect, it } from "vitest";
import { lerNfse, nomeDoMedicoNoTexto } from "@/lib/importacao/nfse";

const GINFES = `<?xml version="1.0"?>
<ns3:ConsultarNfseResposta xmlns:ns3="http://www.ginfes.com.br/servico_consultar_nfse_resposta_v03.xsd" xmlns:ns4="http://www.ginfes.com.br/tipos_v03.xsd">
  <ns3:ListaNfse><ns3:CompNfse><ns4:Nfse><ns4:InfNfse>
    <ns4:Numero>1234</ns4:Numero>
    <ns4:Competencia>2026-10-15T00:00:00</ns4:Competencia>
    <ns4:Servico>
      <ns4:Valores>
        <ns4:ValorServicos>10000.00</ns4:ValorServicos>
        <ns4:ValorPis>65.00</ns4:ValorPis><ns4:ValorCofins>300.00</ns4:ValorCofins><ns4:ValorCsll>100.00</ns4:ValorCsll><ns4:ValorIr>150.00</ns4:ValorIr>
        <ns4:IssRetido>2</ns4:IssRetido><ns4:ValorIss>200.00</ns4:ValorIss><ns4:Aliquota>2</ns4:Aliquota>
        <ns4:BaseCalculo>10000.00</ns4:BaseCalculo>
      </ns4:Valores>
      <ns4:Discriminacao>Servicos medicos prestados DR JOAO DA SILVA DADOS BANCARIOS BANCO ITAU - 341 AGENCIA: 1234 CONTA: 56789-0 PIX: joao@exemplo.com</ns4:Discriminacao>
    </ns4:Servico>
    <ns4:PrestadorServico>
      <ns4:IdentificacaoPrestador><ns4:Cnpj>11222333000181</ns4:Cnpj></ns4:IdentificacaoPrestador>
      <ns4:RazaoSocial>CLINICA MEDICA EXEMPLO LTDA</ns4:RazaoSocial>
    </ns4:PrestadorServico>
    <ns4:TomadorServico>
      <ns4:IdentificacaoTomador><ns4:CpfCnpj><ns4:Cnpj>45723174000110</ns4:Cnpj></ns4:CpfCnpj></ns4:IdentificacaoTomador>
      <ns4:RazaoSocial>HOSPITAL SAO LUCAS LTDA</ns4:RazaoSocial>
      <ns4:Endereco><ns4:Endereco>Rua das Flores</ns4:Endereco><ns4:Numero>100</ns4:Numero><ns4:Complemento>Bloco B</ns4:Complemento><ns4:Bairro>Centro</ns4:Bairro><ns4:CodigoMunicipio>3550308</ns4:CodigoMunicipio><ns4:Uf>SP</ns4:Uf><ns4:Cep>01001000</ns4:Cep></ns4:Endereco>
      <ns4:Contato><ns4:Telefone>1133334444</ns4:Telefone><ns4:Email>Financeiro@Hospital.Exemplo.com</ns4:Email></ns4:Contato>
    </ns4:TomadorServico>
  </ns4:InfNfse></ns4:Nfse></ns3:CompNfse></ns3:ListaNfse>
</ns3:ConsultarNfseResposta>`;

describe("lerNfse", () => {
  it("lê o layout Ginfes com namespaces", () => {
    const n = lerNfse(GINFES, "nota.xml");
    expect(n).toMatchObject({
      numeroNfs: "1234",
      competencia: "2026-10-01",
      clienteNome: "HOSPITAL SAO LUCAS LTDA",
      clienteDocumento: "45723174000110",
      empresaContabilNome: "CLINICA MEDICA EXEMPLO LTDA",
      empresaContabilCnpj: "11222333000181",
      valorNf: 10000,
      situacao: "pendente",
    });
    expect(n.aliquotas).toEqual({ pis: 0.65, cofins: 3, csll: 1, ir: 1.5, iss: 2 });
  });
  it("tira o médico e os dados bancários da discriminação", () => {
    const n = lerNfse(GINFES);
    expect(n.prestadorNome).toBe("JOAO DA SILVA");
    expect(n.banco).toBe("ITAU - 341");
    expect(n.agencia).toBe("1234");
    expect(n.conta).toBe("56789-0");
    expect(n.chavePix).toBe("joao@exemplo.com");
  });
  it("prestador pessoa física: CPF e nome do próprio prestador; ISS retido zera a alíquota", () => {
    const xml = `<Nfse><Numero>9</Numero><DataEmissao>03/11/2026</DataEmissao><ValorServicos>1.000,00</ValorServicos><IssRetido>1</IssRetido><ValorIss>50,00</ValorIss>
      <Prestador><Cpf>52998224725</Cpf><RazaoSocial>MARIA HELENA PRADO</RazaoSocial></Prestador><Tomador><Cnpj>45723174000110</Cnpj><RazaoSocial>Clinica X</RazaoSocial></Tomador><Situacao>2</Situacao></Nfse>`;
    const n = lerNfse(xml);
    expect(n).toMatchObject({ prestadorNome: "MARIA HELENA PRADO", prestadorCpf: "52998224725", empresaContabilCnpj: "", competencia: "2026-11-01", valorNf: 1000, situacao: "cancelado" });
    expect(n.aliquotas.iss).toBe(0);
  });
  it("contato e endereço do tomador (Ginfes)", () => {
    expect(lerNfse(GINFES, "nota.xml")).toMatchObject({
      clienteEndereco: "Rua das Flores, 100, Bloco B — Centro — SP — CEP 01001-000",
      clienteTelefone: "(11) 3333-4444",
      clienteEmail: "financeiro@hospital.exemplo.com",
    });
  });
  it("XML quebrado dá erro com o nome do arquivo", () => {
    expect(() => lerNfse("<a><b></a>", "ruim.xml")).toThrow("XML inválido: ruim.xml");
  });
});

// Padrão nacional (emissor nacional), com dados fictícios.
const nacional = ({ tpRetIss = "2", tpRetPisCofins = "3", vRetCSLL = "465.00", extraFed = "" } = {}) => `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">
<infNFSe Id="NFS1"><xLocPrestacao>Recife</xLocPrestacao><nNFSe>42</nNFSe><cLocIncid>2611606</cLocIncid><xLocIncid>Recife</xLocIncid>
<emit><CNPJ>11222333000181</CNPJ><xNome>CLINICA EXEMPLO SERVICOS MEDICOS LTDA</xNome></emit>
<valores><vBC>10000.00</vBC><pAliqAplic>2.00</pAliqAplic><vISSQN>200.00</vISSQN><vLiq>9185.00</vLiq></valores>
<IBSCBS><valores><vBC>9700.00</vBC></valores></IBSCBS>
<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infDPS Id="DPS1"><dCompet>2026-11-20</dCompet>
<prest><CNPJ>11222333000181</CNPJ></prest>
<toma><CNPJ>45723174000110</CNPJ><xNome>HOSPITAL FICTICIO LTDA</xNome><end><endNac><cMun>2611606</cMun><CEP>50000000</CEP></endNac><xLgr>AV EXEMPLO</xLgr><nro>10</nro><xCpl>SALA 3</xCpl><xBairro>BOA VISTA</xBairro></end><fone>81999998888</fone><email>contato@hospital.exemplo</email></toma>
<serv><cServ><xDescServ>SERVIÇOS MÉDICOS PRESTADOS DRA. ANA PAULA LIMA DADOS BANCÁRIOS BANCO INTER - 077 AGENCIA: 0001 CONTA: 1234567-8 PIX: ana@exemplo.com</xDescServ></cServ></serv>
<valores><vServPrest><vServ>10000.00</vServ></vServPrest><trib>
<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>${tpRetIss}</tpRetISSQN></tribMun>
<tribFed><piscofins><CST>01</CST><tpRetPisCofins>${tpRetPisCofins}</tpRetPisCofins>${extraFed}</piscofins><vRetIRRF>150.00</vRetIRRF><vRetCSLL>${vRetCSLL}</vRetCSLL></tribFed>
</trib></valores></infDPS></DPS></infNFSe></NFSe>`;

describe("lerNfse — padrão nacional", () => {
  it("lê emitente, tomador, valores e o médico da descrição", () => {
    expect(lerNfse(nacional(), "nota.xml")).toMatchObject({
      numeroNfs: "42",
      competencia: "2026-11-01",
      clienteNome: "HOSPITAL FICTICIO LTDA",
      clienteDocumento: "45723174000110",
      empresaContabilNome: "CLINICA EXEMPLO SERVICOS MEDICOS LTDA",
      empresaContabilCnpj: "11222333000181",
      prestadorNome: "ANA PAULA LIMA",
      valorNf: 10000,
      banco: "INTER - 077",
      agencia: "0001",
      conta: "1234567-8",
      chavePix: "ana@exemplo.com",
      clienteEndereco: "AV EXEMPLO, 10, SALA 3 — BOA VISTA — Recife/PE — CEP 50000-000",
      clienteTelefone: "(81) 99999-8888",
      clienteEmail: "contato@hospital.exemplo",
    });
  });

  it("ISS retido zera; não retido usa a alíquota aplicada", () => {
    expect(lerNfse(nacional({ tpRetIss: "2" })).aliquotas.iss).toBe(0);
    expect(lerNfse(nacional({ tpRetIss: "1" })).aliquotas.iss).toBe(2);
  });

  it("vRetCSLL é o total das contribuições retidas, repartido pelo tpRetPisCofins", () => {
    expect(lerNfse(nacional()).aliquotas).toEqual({ pis: 0.65, cofins: 3, csll: 1, ir: 1.5, iss: 0 });
    expect(lerNfse(nacional({ tpRetPisCofins: "4", vRetCSLL: "365.00" })).aliquotas).toMatchObject({ pis: 0.65, cofins: 3, csll: 0 });
    expect(lerNfse(nacional({ tpRetPisCofins: "8", vRetCSLL: "100.00" })).aliquotas).toMatchObject({ pis: 0, cofins: 0, csll: 1 });
  });

  it("leiaute antigo: PIS/COFINS com valores próprios e vRetCSLL só a CSLL", () => {
    const a = lerNfse(nacional({ tpRetPisCofins: "1", vRetCSLL: "100.00", extraFed: "<vPis>65.00</vPis><vCofins>300.00</vCofins>" })).aliquotas;
    expect(a).toMatchObject({ pis: 0.65, cofins: 3, csll: 1 });
  });
});

describe("nomeDoMedicoNoTexto", () => {
  it("nome seguido de separador antes do CRM (descrição do Emissor Nacional)", () => {
    const d = "REFERENTE A CONSULTA MEDICA PRESTADA PELA DRA. MARIA EXEMPLO SOUZA / CRM: 00000 DATA DA CONSULTA: 01/12/2026";
    expect(nomeDoMedicoNoTexto(d, false)).toBe("MARIA EXEMPLO SOUZA");
  });

  it("para antes de DATA quando não há CRM", () => {
    expect(nomeDoMedicoNoTexto("CONSULTA COM DR. JOAO SOUZA DATA DA CONSULTA 01/12/2026", false)).toBe("JOAO SOUZA");
  });
});
