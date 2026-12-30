import { MemoryRouter } from "react-router-dom";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NotasFiscaisPage from "@/pages/notas-fiscais/NotasFiscaisPage";

const get = vi.fn();
vi.mock("@/api/client", async (original) => ({ ...(await original<object>()), api: { get: (c: string) => get(c) } }));
vi.mock("@/context/useAuth", () => ({ useAuth: () => ({ usuario: { papel: "admin" } }) }));

const A = "11111111-1111-4111-8111-111111111111";
const nota = {
  id: "n1", emitenteId: A, emitente: { razaoSocial: "CLINICA A LTDA", nomeFantasia: "Clínica A", cnpj: "11222333000181" }, tomador: { nome: "MARIA DE TESTE", documento: "52998224725" },
  dataServico: "2026-12-30", valor: 100, status: "emitida", numeroNfse: "7", origem: "manual", erros: null, criadoEm: "2026-12-30T12:00:00Z",
};
function responder(c: string) {
  if (c.includes("/opcoes")) return [{ valor: A, rotulo: "Clínica A" }];
  if (c.includes("/resumo")) return { total: 1, rascunho: 0, pronta: 0, enviando: 0, emitida: 1, recusada: 0, valorEmitidoMes: 100 };
  return { notas: [nota], meta: { pagina: 1, porPagina: 20, total: 1, totalPaginas: 1 } };
}
const pedidos = () => get.mock.calls.map(([c]) => c as string);

afterEach(() => {
  cleanup();
  get.mockReset();
});

it("filtra a lista e os totais pela clínica, junto com a aba, e desmarca as notas", async () => {
  get.mockImplementation(async (c: string) => responder(c));
  render(<MemoryRouter initialEntries={["/notas-fiscais?aba=emitida"]}><NotasFiscaisPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getAllByText("MARIA DE TESTE").length).toBeGreaterThan(0));
  expect(pedidos().some((c) => c.includes("emitente="))).toBe(false);

  const marcadas = () => (screen.getAllByRole("checkbox") as HTMLInputElement[]).filter((c) => c.checked).length;
  fireEvent.click(screen.getAllByRole("checkbox").at(-1)!);
  expect(marcadas()).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole("button", { name: /^Clínica:/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Clínica A/ }));
  await waitFor(() => expect(pedidos().some((c) => c.startsWith(`/nfse/notas?recorte=emitida&emitente=${A}&`))).toBe(true));
  expect(pedidos()).toContain(`/nfse/notas/resumo?emitente=${A}`);
  await waitFor(() => expect(marcadas()).toBe(0));
});

it("mantém a clínica escolhida ao voltar para a lista (fica na URL)", async () => {
  get.mockImplementation(async (c: string) => responder(c));
  render(<MemoryRouter initialEntries={[`/notas-fiscais?clinica=${A}`]}><NotasFiscaisPage /></MemoryRouter>);
  await waitFor(() => expect(pedidos().some((c) => c.startsWith(`/nfse/notas?emitente=${A}&`))).toBe(true));
});
