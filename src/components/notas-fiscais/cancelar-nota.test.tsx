import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { erroHttp } from "@/api/client";
import type { NotaNfse } from "@/api/types";
import { CancelarNota } from "@/components/notas-fiscais/cancelar-nota";

const post = vi.fn();
vi.mock("@/api/client", async (original) => ({ ...(await original<object>()), api: { post: (...a: unknown[]) => post(...a) } }));

const nota = { id: "n1", numeroNfse: "7", valor: 100, tomador: { nome: "MARIA DE TESTE" } } as NotaNfse;

afterEach(() => {
  cleanup();
  post.mockReset();
});

function abrir() {
  const onCancelada = vi.fn();
  render(<CancelarNota nota={nota} onFechar={() => {}} onCancelada={onCancelada} />);
  fireEvent.change(screen.getByLabelText("Justificativa"), { target: { value: "Valor da consulta errado" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancelar nota" }));
  return onCancelada;
}

it("envia o motivo e a justificativa e só conclui depois da resposta", async () => {
  post.mockResolvedValue({ status: "cancelada" });
  const onCancelada = abrir();
  await waitFor(() => expect(onCancelada).toHaveBeenCalled());
  expect(post).toHaveBeenCalledWith("/nfse/notas/n1/cancelar", { motivo: 1, justificativa: "Valor da consulta errado" });
});

it("mostra a recusa do portal e não dá a nota como cancelada", async () => {
  post.mockRejectedValue(erroHttp(422, "O portal não cancelou a nota: E0822 - Prazo expirou"));
  const onCancelada = abrir();
  expect(await screen.findByText(/E0822/)).toBeTruthy();
  expect(onCancelada).not.toHaveBeenCalled();
});
