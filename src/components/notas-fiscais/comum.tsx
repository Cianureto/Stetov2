import { useState } from "react";
import { api } from "@/api/client";
import type { NotaNfse } from "@/api/types";
import logoNfse from "@/assets/nfse/logo-nfse.png";
import { Badge } from "@/components/ui/badge";
import { CampoMascara } from "@/components/ui/campo-mascara";
import { Label } from "@/components/ui/label";
import { buscarCep, SITUACOES_NOTA } from "@/lib/nfse";
import { somenteDigitos } from "@/lib/mascaras";
import { mensagemErro } from "@/lib/erros";
import type { DadosDanfse } from "@/lib/danfse-campos";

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

export type FormatoNota = "pdf" | "xml";
type NotaParaBaixar = Pick<NotaNfse, "id" | "numeroNfse" | "tomador">;

/**
 * XML: o arquivo assinado, exatamente como o portal devolveu (mudar qualquer coisa invalida a assinatura).
 * PDF: o DANFSe montado a partir dele; o gerador e o logotipo só são carregados aqui.
 */
async function arquivoDaNota(id: string, formato: FormatoNota): Promise<Uint8Array<ArrayBuffer>> {
  if (formato === "xml") return new TextEncoder().encode((await api.get<DadosDanfse>(`/nfse/notas/${id}/danfse`)).xml);
  const [dados, { gerarDanfse }, logo] = await Promise.all([
    api.get<DadosDanfse>(`/nfse/notas/${id}/danfse`),
    import("@/lib/danfse-pdf"),
    fetch(logoNfse).then((r) => r.arrayBuffer()),
  ]);
  return gerarDanfse(dados, logo);
}

const nomeArquivo = (nota: NotaParaBaixar) => `NFS-e ${nota.numeroNfse ?? nota.id.slice(0, 8)} - ${nota.tomador.nome}`.replace(/[\\/:*?"<>|]+/g, " ").trim();

function baixarArquivo(conteudo: Blob, nome: string) {
  const url = URL.createObjectURL(conteudo);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function baixarNota(nota: NotaParaBaixar, formato: FormatoNota) {
  baixarArquivo(new Blob([await arquivoDaNota(nota.id, formato)], { type: `application/${formato}` }), `${nomeArquivo(nota)}.${formato}`);
}

/**
 * Várias notas num .zip só (3 baixados por vez). Os que falharem voltam com o erro; o .zip sai com os que deram certo.
 */
export async function baixarNotasZip(notas: NotaParaBaixar[], formato: FormatoNota, aoAvancar?: (feitos: number) => void): Promise<{ feitos: number; falhas: { id: string; erro: string }[] }> {
  const { zipSync } = await import("fflate");
  const arquivos: Record<string, Uint8Array> = {};
  const falhas: { id: string; erro: string }[] = [];
  let feitos = 0;
  for (let i = 0; i < notas.length; i += 3) {
    await Promise.all(notas.slice(i, i + 3).map(async (n) => {
      try {
        const arquivo = await arquivoDaNota(n.id, formato);
        let nome = `${nomeArquivo(n)}.${formato}`;
        for (let k = 2; arquivos[nome]; k++) nome = `${nomeArquivo(n)} (${k}).${formato}`;
        arquivos[nome] = arquivo;
        feitos++;
      } catch (e) {
        falhas.push({ id: n.id, erro: mensagemErro(e, "Não foi possível baixar.") });
      }
    }));
    aoAvancar?.(feitos);
  }
  if (feitos) {
    // PDF já vem comprimido: guarda sem comprimir de novo (mais rápido, mesmo tamanho).
    const zip = zipSync(arquivos, { level: formato === "pdf" ? 0 : 6 });
    const hoje = new Date().toLocaleDateString("pt-BR").replace(/\//g, "-");
    baixarArquivo(new Blob([zip], { type: "application/zip" }), `Notas fiscais ${formato.toUpperCase()} ${hoje} (${feitos}).zip`);
  }
  return { feitos, falhas };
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
