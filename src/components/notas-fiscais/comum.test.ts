import { strFromU8, unzipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { baixarNota, baixarNotasZip } from "@/components/notas-fiscais/comum";

const XML = '<?xml version="1.0" encoding="utf-8"?><NFSe><xNome>JOÃO</xNome></NFSe>';
const nota = (id: string, nome = "JOÃO / TESTE") => ({ id, numeroNfse: "7", tomador: { nome } }) as Parameters<typeof baixarNota>[0];

function capturar() {
  const baixados: { nome: string; blob: Blob }[] = [];
  let ultimo: Blob;
  URL.createObjectURL = (b) => ((ultimo = b as Blob), "blob:x");
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    baixados.push({ nome: this.download, blob: ultimo });
  });
  return baixados;
}
const bytes = (b: Blob) => new Promise<Uint8Array>((ok) => {
  const l = new FileReader();
  l.onload = () => ok(new Uint8Array(l.result as ArrayBuffer));
  l.readAsArrayBuffer(b);
});
afterEach(() => vi.restoreAllMocks());

it("baixa o XML igual ao do portal", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ xml: XML });
  const baixados = capturar();
  await baixarNota(nota("a"), "xml");
  expect(baixados[0].nome).toMatch(/^NFS-e 7 - JOÃO +TESTE\.xml$/);
  expect(new TextDecoder().decode(await bytes(baixados[0].blob))).toBe(XML);
});

it("junta vários XMLs num .zip, sem perder nomes repetidos, e informa os que falharam", async () => {
  vi.spyOn(api, "get").mockImplementation(async (c: string) => {
    if (c.includes("/ruim/")) throw new Error("sem arquivo");
    return { xml: XML } as never;
  });
  const baixados = capturar();
  const r = await baixarNotasZip([nota("a", "ANA"), nota("b", "ANA"), nota("ruim")], "xml");
  expect(r.feitos).toBe(2);
  expect(r.falhas.map((f) => f.id)).toEqual(["ruim"]);
  const zip = unzipSync(new Uint8Array(await bytes(baixados[0].blob)));
  expect(Object.keys(zip)).toEqual(["NFS-e 7 - ANA.xml", "NFS-e 7 - ANA (2).xml"]);
  expect(strFromU8(zip["NFS-e 7 - ANA.xml"])).toBe(XML);
});
