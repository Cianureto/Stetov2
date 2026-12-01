// Extração do texto de um PDF no navegador (pdf.js), com a posição de cada pedaço. O pdf.js é carregado só
// quando alguém escolhe um PDF (é grande), e o trabalho pesado roda no worker dele.
import type { ItemTexto } from "@/lib/importacao/danfse";

export async function textoDoPdf(arquivo: File): Promise<ItemTexto[]> {
  const pdfjs = await import("pdfjs-dist");
  const { default: urlWorker } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = urlWorker;
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) });
  try {
    const pdf = await tarefa.promise;
    // A DANFSe tem uma página por nota; lê a primeira.
    const pagina = await pdf.getPage(1);
    const conteudo = await pagina.getTextContent();
    return conteudo.items
      .filter((i): i is typeof i & { str: string; transform: number[] } => "str" in i && !!i.str.trim())
      .map((i) => ({ texto: i.str, x: Math.round(i.transform[4]), y: Math.round(i.transform[5]) }));
  } finally {
    void tarefa.destroy();
  }
}
