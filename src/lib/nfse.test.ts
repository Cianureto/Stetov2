import { describe, expect, it } from "vitest";
import { deMatriz } from "@/lib/importacao/arquivo";
import { acharMedico, ehLinhaDeTotal, faltasDoPedido, lerData, lerPedidoWhatsApp, matrizColada, montarDescricao, pacienteDaObservacao, pedidoDaLinha, separarNumero } from "@/lib/nfse";

// Dados fictícios.
describe("lerPedidoWhatsApp", () => {
  it("lê o modelo de pedido", () => {
    const { pedido, reconhecidos } = lerPedidoWhatsApp(`*Pedido de nota fiscal*
Data da consulta: 18/12/2026
Valor: R$ 350,00
Nome de quem paga: Maria Exemplo Souza
CPF de quem paga: 111.444.777-35
CEP: 60000-000
Número e complemento: 123 apto 4
E-mail (opcional): maria@exemplo.com
Médico(a) que atendeu (se a clínica tiver mais de um): Dra. Ana Teste
Observação (opcional):`);
    expect(reconhecidos).toBe(8);
    expect(pedido).toMatchObject({
      data: "2026-12-18", valor: 350, nome: "Maria Exemplo Souza", cpf: "11144477735", cep: "60000000",
      numero: "123", complemento: "apto 4", email: "maria@exemplo.com", medico: "Dra. Ana Teste", observacao: "",
    });
    expect(faltasDoPedido(pedido)).toEqual([]);
  });

  it("aceita a conversa copiada com horário e remetente", () => {
    const { pedido } = lerPedidoWhatsApp("[10:13, 18/12/2026] Clínica: *Valor:* 1.200,50\n[10:13, 18/12/2026] Clínica: CPF: 11144477735");
    expect(pedido.valor).toBe(1200.5);
    expect(pedido.cpf).toBe("11144477735");
  });

  it("aponta o que falta", () => {
    expect(faltasDoPedido(lerPedidoWhatsApp("Valor: 100").pedido)).toEqual(["data", "nome", "CPF"]);
  });
});

describe("auxiliares", () => {
  it("datas", () => {
    expect(lerData("18/12/26")).toBe("2026-12-18");
    expect(lerData("5/1", new Date(2027, 0, 10))).toBe("2027-01-05");
    expect(lerData("31/02/2026")).toBe("");
    expect(lerData("18/12/2026 10:30")).toBe("2026-12-18");
  });
  it("número e complemento", () => {
    expect(separarNumero("s/n casa 2")).toEqual({ numero: "S/N", complemento: "casa 2" });
    expect(separarNumero("3131, sala 1002")).toEqual({ numero: "3131", complemento: "sala 1002" });
  });
  it("linha da planilha modelo", () => {
    const p = pedidoDaLinha({ "Data da consulta*": new Date("2026-12-18T00:00:00Z"), "Valor (R$)*": 200, "Nome do paciente*": "João Teste", "CPF do paciente*": "11144477735", "CEP*": "60000000", "Número*": 10, "Médico(a) que atendeu": "Dr. Teste" });
    expect(p).toMatchObject({ data: "2026-12-18", valor: 200, nome: "João Teste", numero: "10", medico: "Dr. Teste" });
  });
  it("descrição", () => {
    expect(montarDescricao("Referente a consulta medica prestada por {medico} / CRM: {crm} data da consulta: {data}", { medico: "Dra. Ana Teste", crm: "00000", data: "2026-12-18" }))
      .toBe("REFERENTE A CONSULTA MEDICA PRESTADA POR DRA. ANA TESTE / CRM: 00000 DATA DA CONSULTA: 18/12/2026");
    expect(montarDescricao("Consulta por {medico} / CRM: {crm} em {data}", { medico: "Dr. Teste", crm: "", data: "2026-12-18" })).toBe("CONSULTA POR DR. TESTE EM 18/12/2026");
  });
});

describe("descrição com paciente, local e lista de médicos", () => {
  const modelo = "Serviços em ambiente {local} com procedimento pelo {medico}, CRM {crm}. Paciente: {paciente} Data: {data} CPF: {cpf_paciente}";
  const lista = "Dra. Ana Maria Teste, CRM 1111-CE\nDr. João Rafael Um - CRM: 2222\nDr. Rafael Dois, CRM 3333";

  it("preenche tudo e acerta pelo/pela", () => {
    const m = acharMedico(lista, "DRA ANA")!;
    expect(m).toEqual({ nome: "Dra. Ana Maria Teste", crm: "1111-CE" });
    expect(montarDescricao(modelo, { medico: m.nome, crm: m.crm, data: "2026-12-02", local: "ambulatorial", paciente: "Eva Exemplo", cpfPaciente: "11144477735" }))
      .toBe("SERVIÇOS EM AMBIENTE AMBULATORIAL COM PROCEDIMENTO PELA DRA. ANA MARIA TESTE, CRM 1111-CE. PACIENTE: EVA EXEMPLO DATA: 02/12/2026 CPF: 111.444.777-35");
  });
  it("sem o dado, o trecho sai", () => {
    expect(montarDescricao(modelo, { medico: "Dr. João", crm: "", data: "2026-12-02" })).toBe("SERVIÇOS COM PROCEDIMENTO PELO DR. JOÃO. DATA: 02/12/2026");
  });
  it("nome que serve para dois médicos, ou para nenhum, não é adivinhado", () => {
    expect(acharMedico(lista, "DR RAFAEL")).toBeNull();
    expect(acharMedico(lista, "DR JOAO")?.crm).toBe("2222");
    expect(acharMedico(lista, "DR PEDRO")).toBeNull();
    expect(acharMedico(null, "DR PEDRO")).toBeNull();
  });
  it("recupera o paciente da observação", () => {
    expect(pacienteDaObservacao("Paciente: EVA EXEMPLO (CPF 11144477735) · Local: AMBULATORIAL · LIGAR")).toEqual({ paciente: "EVA EXEMPLO", cpfPaciente: "11144477735", local: "AMBULATORIAL" });
    expect(pacienteDaObservacao("ligar antes")).toEqual({ paciente: "", cpfPaciente: "", local: "" });
  });
});

describe("planilha da clínica colada do Excel", () => {
  const colado = [
    "Cliente\tCPF/CNPJ\tOrigem \tTotal\tBairro\tCEP\tLogradouro\tNúmero",
    "MARIA EXEMPLO SOUZA\t111.444.777-35\tINDICAÇÃO\tRR$ 1.079,10\tCentro\t60000-000\tRua A\t12",
    "JOSE  TESTE DA SILVA  529.982.247-25\t\tINDICAÇÃO\tR$ 500,00\t\t\t\t",
    "ANA CPF ERRADO\t111.444.777-00\tINDICAÇÃO\tR$ 45,00\t\t\t\t",
    "\t\t\t\t\t\t\t",
    "TOTAL\t\t\tRR$ 1.624,10",
  ].join("\n");
  const pedidos = deMatriz(matrizColada(colado)).linhas.map(pedidoDaLinha);

  it("lê Cliente/Total, separa o CPF grudado no nome e reconhece a linha de total", () => {
    expect(pedidos).toHaveLength(4);
    expect(pedidos[0]).toMatchObject({ nome: "MARIA EXEMPLO SOUZA", cpf: "11144477735", valor: 1079.1, bairro: "Centro", cep: "60000000", numero: "12" });
    expect(pedidos[1]).toMatchObject({ nome: "JOSE TESTE DA SILVA", cpf: "52998224725", valor: 500 });
    expect(ehLinhaDeTotal(pedidos[3])).toBe(true);
    expect(ehLinhaDeTotal(pedidos[0])).toBe(false);
  });

  it("aponta CPF com dígito errado e falta de data", () => {
    expect(faltasDoPedido(pedidos[2])).toEqual(["data", "CPF válido"]);
    expect(faltasDoPedido({ ...pedidos[0], data: "2026-12-20" })).toEqual([]);
  });
});
