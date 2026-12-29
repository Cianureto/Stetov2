import { describe, expect, it } from "vitest";
import { fichasDaMatriz } from "@/lib/importacao/fichas-notas";
import { faltasDoPedido, lerPedidoWhatsApp, matrizColada } from "@/lib/nfse";

// Dados fictícios, no desenho da planilha da clínica: duas fichas lado a lado.
const COLADO = `	NOTAS FISCAIS
Mês:	novembro.1					Enviado dia:		Recebido dia:

Paciente: 	EVA EXEMPLO 					Paciente: 	MARIA TESTE 	
CPF: 	111.444.777.35					CPF: 	529.982.247.25	
Endereço:	RUA A, 1440 - APTO 702					Endereço:	R. B, APTO 1441 - APTO 202	
Bairro:	ALDEOTA 					Bairro:	CENTRO 	

Local:	AMBULATORIAL 					Local:	DOMICILIAR	
Data do atend.:	05/11/25					Data do atend.:	29/10/25	
Médico(a):	DR. TESTE 					Médico(a):	DRA EXEMPLO	
Valor: 	R$ 650,00					Valor: 	R$ 925,00	

OBSERVAÇÕES						OBSERVAÇÕES		
Emitir nota no nome de: JOSE PAGADOR						LIGAR ANTES		
CPF: 123.456.789.09								

Paciente: 	ANA SOZINHA 					Paciente: 		
CPF: 	529.982.247.25					CPF: 		
Valor: 	R$ 619,00					Valor: 		
OBSERVAÇÕES						OBSERVAÇÕES		
EMITIR NO NOME DE: 								
TOTAL: R$ 2.194,00`;

describe("fichasDaMatriz", () => {
  const fichas = fichasDaMatriz(matrizColada(COLADO));

  it("separa as fichas lado a lado e ignora a vazia", () => {
    expect(fichas.map((f) => f.celula)).toEqual(["A4", "G4", "A18"]);
  });

  it("nota no nome de outra pessoa: nome e CPF de quem paga, paciente na observação", () => {
    expect(fichas[0].pedido).toMatchObject({
      nome: "JOSE PAGADOR", cpf: "12345678909", paciente: "EVA EXEMPLO", data: "2025-11-05", valor: 650, medico: "DR. TESTE",
      logradouro: "RUA A", numero: "1440", complemento: "APTO 702", bairro: "ALDEOTA",
      observacao: "Paciente: EVA EXEMPLO (CPF 11144477735) · Local: AMBULATORIAL",
    });
    expect(faltasDoPedido(fichas[0].pedido)).toEqual([]);
  });

  it("sem outro pagador, a nota é do paciente", () => {
    expect(fichas[1].pedido).toMatchObject({ nome: "MARIA TESTE", cpf: "52998224725", paciente: "", valor: 925, numero: "", observacao: "Local: DOMICILIAR · LIGAR ANTES" });
    expect(fichas[2].pedido).toMatchObject({ nome: "ANA SOZINHA", cpf: "52998224725", valor: 619 });
  });

  it("lê células do Excel (data e número)", () => {
    const [f] = fichasDaMatriz([["Paciente:", "EVA EXEMPLO"], ["CPF:", "111.444.777-35"], ["Data do atend.:", new Date("2025-11-05T00:00:00Z")], ["Valor:", 650.5]]);
    expect(f.pedido).toMatchObject({ data: "2025-11-05", valor: 650.5 });
  });

  it("não confunde com a tabela comum", () => {
    expect(fichasDaMatriz([["Paciente", "CPF"], ["EVA EXEMPLO", "111.444.777-35"]])).toEqual([]);
  });
});

describe("nunca mistura o nome do paciente com o CPF de quem paga", () => {
  const base = "Paciente: EVA EXEMPLO\nCPF: 111.444.777-35\nValor: 650\nData: 05/11/2025\n";
  it("pagador sem CPF fica faltando o CPF", () => {
    expect(faltasDoPedido(lerPedidoWhatsApp(`${base}Emitir no nome de: JOSE PAGADOR`).pedido)).toEqual(["CPF"]);
  });
  it("CPF na mesma linha do nome", () => {
    expect(lerPedidoWhatsApp(`${base}Emitir nota em nome de JOSE PAGADOR CPF: 123.456.789-09`).pedido).toMatchObject({ nome: "JOSE PAGADOR", cpf: "12345678909" });
  });
  it("segundo CPF sem nome, ou frase que não dá para entender, pede conferência", () => {
    expect(faltasDoPedido(lerPedidoWhatsApp(`${base}CPF: 123.456.789-09`).pedido)).toEqual(["nome"]);
    expect(faltasDoPedido(lerPedidoWhatsApp(`${base}EMITIR EM NOME DA FILHA`).pedido)).toEqual(["nome", "CPF"]);
  });
  it("nome e CPF do paciente seguidos dos de quem paga", () => {
    const p = lerPedidoWhatsApp("Nome do paciente: EVA\nCPF do paciente: 111.444.777-35\nNome de quem paga: JOSE PAGADOR\nCPF de quem paga: 123.456.789-09").pedido;
    expect(p).toMatchObject({ nome: "JOSE PAGADOR", cpf: "12345678909" });
  });
});
