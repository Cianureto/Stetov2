import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AutorRegistro } from "@/components/registros/AutorRegistro";

afterEach(cleanup);

describe("AutorRegistro", () => {
  it("mostra as iniciais (sem foto) e diz quem lançou", () => {
    render(<AutorRegistro autor={{ id: "1", nome: "Ana Paula Lima" }} />);
    expect(screen.getByText("AP")).toBeTruthy();
    expect(screen.getByText("Lançado por Ana Paula Lima.")).toBeTruthy();
    expect(screen.getByTitle("Lançado por Ana Paula Lima")).toBeTruthy();
  });

  it("sem autor, ocupa o mesmo espaço e avisa", () => {
    render(<AutorRegistro autor={null} />);
    expect(screen.getByText("Quem lançou não foi registrado.")).toBeTruthy();
  });
});
