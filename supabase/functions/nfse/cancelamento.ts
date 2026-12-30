// Pedido de cancelamento da NFS-e (evento e101101) do Sistema Nacional, leiaute 1.01. Funções puras.
//
// Regras do Anexo II aplicadas aqui (código do erro do portal entre parênteses):
//  - Id: "PRE" + chave de acesso (50) + tipo do evento (6) (E1827)
//  - tpAmb do ambiente onde a nota foi emitida (E1845) e dhEvento não posterior ao recebimento (E1843)
//  - CNPJAutor = clínica emitente, a mesma do certificado que assina (E0812/E0813)
//  - xMotivo de 15 a 255 caracteres, só Latin-1
// Prazo, valor máximo e bloqueios são de cada prefeitura (E0822, E0823, E0844): quem confere é o portal.
import { dataHoraBrasilia, NS_NFSE, paraLatin1, tag, VER_APLIC, VERSAO_LEIAUTE } from "./dps.ts";

export const TIPO_CANCELAMENTO = "101101";
export const MOTIVOS = [1, 2, 9] as const;
export type Motivo = (typeof MOTIVOS)[number];

export type EntradaCancelamento = { tpAmb: 1 | 2; dhEvento: Date; cnpj: string; chave: string; motivo: Motivo; justificativa: string };

/** Pedido sem assinatura. Lança erro se os dados não servem. */
export function montarCancelamento(e: EntradaCancelamento): string {
  if (!/^\d{50}$/.test(e.chave)) throw new Error("Chave de acesso da nota inválida.");
  if (!MOTIVOS.includes(e.motivo)) throw new Error("Escolha o motivo do cancelamento.");
  const justificativa = paraLatin1(e.justificativa);
  if (justificativa.length < 15 || justificativa.length > 255) throw new Error("A justificativa deve ter de 15 a 255 caracteres.");
  return `<pedRegEvento xmlns="${NS_NFSE}" versao="${VERSAO_LEIAUTE}"><infPedReg Id="PRE${e.chave}${TIPO_CANCELAMENTO}">` +
    tag("tpAmb", e.tpAmb) + tag("verAplic", VER_APLIC) + tag("dhEvento", dataHoraBrasilia(e.dhEvento)) + tag("CNPJAutor", e.cnpj) + tag("chNFSe", e.chave) +
    `<e101101>${tag("xDesc", "Cancelamento de NFS-e")}${tag("cMotivo", e.motivo)}${tag("xMotivo", justificativa)}</e101101>` +
    `</infPedReg></pedRegEvento>`;
}

/** O XML é o registro do cancelamento desta nota? */
export const cancelaANota = (xml: string, chave: string) => xml.includes("<infEvento") && /<e101101[ >]/.test(xml) && xml.includes(`<chNFSe>${chave}</chNFSe>`);
