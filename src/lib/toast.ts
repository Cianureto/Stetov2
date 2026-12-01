// Avisos (toasts) do app: fila global e a mesma API que o sonner usava (`toast.success("…", { description })`).
// Quem desenha é o <Toaster /> (components/ui/toaster.tsx).
import { useSyncExternalStore } from "react";

export type TipoToast = "success" | "error" | "warning" | "info";
export type Toast = { id: number; tipo: TipoToast; titulo: string; descricao?: string; duracao: number };
type Opcoes = { description?: string; duration?: number };

/** Quanto cada tipo fica na tela (ms); erro e alerta ficam mais, para dar tempo de ler. */
const DURACAO: Record<TipoToast, number> = { success: 4000, info: 4500, warning: 6500, error: 7000 };
/** Máximo guardado na fila (o Toaster mostra os 3 mais novos empilhados). */
const MAXIMO = 5;

let lista: Toast[] = [];
let sequencia = 0;
const ouvintes = new Set<() => void>();
const emitir = () => ouvintes.forEach((o) => o());

function criar(tipo: TipoToast, titulo: string, opcoes: Opcoes = {}) {
  const id = ++sequencia;
  lista = [{ id, tipo, titulo, descricao: opcoes.description, duracao: opcoes.duration ?? DURACAO[tipo] }, ...lista].slice(0, MAXIMO);
  emitir();
  return id;
}

/** Fecha um aviso (ou todos, sem id). */
export function fecharToast(id?: number) {
  lista = id === undefined ? [] : lista.filter((t) => t.id !== id);
  emitir();
}

export const toast = Object.assign((titulo: string, opcoes?: Opcoes) => criar("info", titulo, opcoes), {
  success: (titulo: string, opcoes?: Opcoes) => criar("success", titulo, opcoes),
  error: (titulo: string, opcoes?: Opcoes) => criar("error", titulo, opcoes),
  warning: (titulo: string, opcoes?: Opcoes) => criar("warning", titulo, opcoes),
  info: (titulo: string, opcoes?: Opcoes) => criar("info", titulo, opcoes),
  dismiss: fecharToast,
});

const assinar = (o: () => void) => {
  ouvintes.add(o);
  return () => void ouvintes.delete(o);
};
const ler = () => lista;

/** Avisos na tela, do mais novo para o mais antigo. */
export const useToasts = () => useSyncExternalStore(assinar, ler, ler);
