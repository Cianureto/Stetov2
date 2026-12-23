import { useState } from "react";
import { api } from "@/api/client";
import type { NotaNfse } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { CampoMascara } from "@/components/ui/campo-mascara";
import { Label } from "@/components/ui/label";
import { buscarCep, SITUACOES_NOTA } from "@/lib/nfse";
import { somenteDigitos } from "@/lib/mascaras";

const COR: Record<NotaNfse["status"], "neutral" | "marca" | "info" | "sucesso" | "perigo" | "outline"> = {
  rascunho: "neutral",
  pronta: "marca",
  enviando: "info",
  emitida: "sucesso",
  recusada: "perigo",
  cancelada: "outline",
};

export function BadgeSituacaoNota({ status }: { status: NotaNfse["status"] }) {
  return <Badge variant={COR[status]} dot>{status === "pronta" ? "Pronta" : SITUACOES_NOTA[status]}</Badge>;
}

export function BadgeAmbiente({ ambiente }: { ambiente: "homologacao" | "producao" | null }) {
  if (!ambiente) return null;
  return ambiente === "producao" ? <Badge variant="sucesso">Produção</Badge> : <Badge variant="aviso">Homologação (teste)</Badge>;
}

/** Baixa o PDF (DANFSe) da nota emitida, gerado pelo Portal Nacional. */
export async function baixarPdfNota(nota: Pick<NotaNfse, "id" | "numeroNfse" | "tomador">) {
  const { pdfBase64 } = await api.get<{ pdfBase64: string }>(`/nfse/notas/${nota.id}/pdf`);
  const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `NFS-e ${nota.numeroNfse ?? nota.id.slice(0, 8)} - ${nota.tomador.nome}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export type Endereco = { cep: string; logradouro: string; numero: string; complemento: string; bairro: string; municipio: string; uf: string; codigoMunicipio: string };

/** CEP que, ao completar os 8 dígitos, busca o endereço (ViaCEP) e devolve rua, bairro, cidade, UF e código IBGE. */
export function CampoCep({ id, valor, onChange, onEndereco, obrigatorio }: {
  id: string;
  valor: string;
  onChange: (v: string) => void;
  onEndereco: (e: Omit<Endereco, "cep" | "numero" | "complemento">) => void;
  obrigatorio?: boolean;
}) {
  const [estado, setEstado] = useState<"" | "buscando" | "naoAchou">("");
  async function mudar(v: string) {
    onChange(v);
    if (somenteDigitos(v).length !== 8) return setEstado("");
    setEstado("buscando");
    const e = await buscarCep(v);
    if (!e) return setEstado("naoAchou");
    setEstado("");
    onEndereco({ logradouro: e.logradouro, bairro: e.bairro, municipio: e.cidade, uf: e.uf, codigoMunicipio: e.codigoMunicipio });
  }
  return (
    <div>
      <Label htmlFor={id}>CEP</Label>
      <CampoMascara id={id} tipo="cep" obrigatorio={obrigatorio} rotulo="o CEP" valor={valor} onChange={mudar} />
      {estado === "buscando" && <p className="mt-1 text-xs text-foreground-muted">Buscando endereço…</p>}
      {estado === "naoAchou" && <p className="mt-1 text-xs text-[var(--aviso)]">CEP não encontrado. Preencha o endereço à mão.</p>}
    </div>
  );
}
