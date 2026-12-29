// Planilha de notas em fichas: um bloco "Paciente: / CPF: / ... / OBSERVAÇÕES" por nota, às vezes dois lado a lado.
import { normalizarBusca } from "@/lib/busca";
import { lerPedidoWhatsApp, type PedidoNota } from "@/lib/nfse";

/** `celula` é onde a ficha começa ("G5"), para a pessoa achar na planilha. */
export type FichaNota = { pedido: PedidoNota; celula: string };

function texto(c: unknown): string {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? "" : c.toISOString().slice(0, 10);
  if (typeof c === "number") return String(c).replace(".", ",");
  return String(c ?? "").replace(/\s+/g, " ").trim();
}

function letraColuna(c: number): string {
  return (c >= 26 ? letraColuna(Math.floor(c / 26) - 1) : "") + String.fromCharCode(65 + (c % 26));
}

/** Fichas preenchidas da matriz; vazio se a planilha não estiver nesse formato. */
export function fichasDaMatriz(matriz: unknown[][]): FichaNota[] {
  const inicios: { l: number; c: number }[] = [];
  matriz.forEach((linha, l) => linha.forEach((v, c) => {
    if (!/^paciente\s*(:|$)/.test(normalizarBusca(texto(v)))) return;
    // Numa tabela comum, embaixo do título "Paciente" vem um nome; na ficha vem o rótulo do CPF.
    if ([1, 2].some((d) => /^cpf\s*(:|$)/.test(normalizarBusca(texto(matriz[l + d]?.[c]))))) inicios.push({ l, c });
  }));
  const colunas = [...new Set(inicios.map((i) => i.c))].sort((a, b) => a - b);
  return inicios
    .map(({ l, c }) => {
      const fimLinha = inicios.find((i) => i.c === c && i.l > l)?.l;
      const fimColuna = colunas.find((x) => x > c);
      const linhas = matriz
        .slice(l, fimLinha)
        .map((x) => x.slice(c, fimColuna).map(texto).filter(Boolean).join(" "))
        // Total no pé da planilha não é o valor da última ficha.
        .filter((x) => !/^(valor )?(total|soma|subtotal)\b/.test(normalizarBusca(x)));
      return { pedido: lerPedidoWhatsApp(linhas.join("\n")).pedido, celula: `${letraColuna(c)}${l + 1}` };
    })
    .filter(({ pedido: p }) => p.nome || p.cpf || p.valor);
}
