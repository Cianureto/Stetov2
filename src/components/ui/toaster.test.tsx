import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Toaster } from "@/components/ui/toaster";
import { fecharToast, toast } from "@/lib/toast";

afterEach(() => {
  act(() => fecharToast());
  cleanup();
});

describe("Toaster", () => {
  it("mostra título e descrição, e o X fecha", async () => {
    render(<Toaster />);
    act(() => void toast.success("Cliente cadastrado", { description: "HOSPITAL FICTICIO LTDA" }));
    expect(screen.getByText("Cliente cadastrado")).toBeTruthy();
    expect(screen.getByText("HOSPITAL FICTICIO LTDA")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Sucesso");
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    await waitFor(() => expect(screen.queryByText("Cliente cadastrado")).toBeNull());
  });

  it("erro é anunciado como alerta; mostra no máximo 3 empilhados", () => {
    render(<Toaster />);
    act(() => {
      toast.error("Falhou");
      for (let i = 1; i <= 4; i++) toast.info(`Aviso ${i}`);
    });
    expect(screen.queryByRole("alert")).toBeNull(); // o erro ficou para trás dos 3 mais novos
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.getByText("Aviso 4")).toBeTruthy();
  });

  it("fecha sozinho depois do tempo", async () => {
    render(<Toaster />);
    act(() => void toast.error("Sem conexão", { duration: 50 }));
    expect(screen.getByRole("alert")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Sem conexão")).toBeNull());
  });
});
