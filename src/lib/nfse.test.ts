import { describe, expect, it } from "vitest";
import { faltasDoPedido, lerData, lerPedidoWhatsApp, montarDescricao, pedidoDaLinha, separarNumero } from "@/lib/nfse";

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
