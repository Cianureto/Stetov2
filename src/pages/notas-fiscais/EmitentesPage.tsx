import { useNavigate } from "react-router-dom";
import { ChevronRight, ShieldAlert, ShieldCheck } from "lucide-react";
import type { EmitenteNfse } from "@/api/types";
import { EstadoCarga } from "@/components/EstadoCarga";
import { BadgeAmbiente } from "@/components/notas-fiscais/comum";
import { CabecalhoHero, ChipIconeAcao, classeAcaoHero } from "@/components/ui/cabecalho-hero";
import { useDadosApi } from "@/hooks/useDadosApi";
import { formatarData } from "@/lib/format";
import { formatarCnpj } from "@/lib/mascaras";

const vencido = (e: EmitenteNfse) => !!e.certificado?.validade && new Date(e.certificado.validade).getTime() < Date.now();

/** /notas-fiscais/clinicas — clínicas que emitem NFS-e pelo sistema (dados fiscais + certificado A1). */
export default function EmitentesPage() {
  const carga = useDadosApi<EmitenteNfse[]>("/nfse/emitentes", "Não foi possível carregar as clínicas.");
  const navigate = useNavigate();
  const lista = carga.dados;

  return (
    <div className="space-y-6">
      <CabecalhoHero
        falhou={!!carga.erro && !lista}
        atualizando={carga.carregando && !!lista}
        rotulo="Notas fiscais"
        titulo="Clínicas emitentes"
        descricao="Cada clínica emite com o próprio certificado A1. Comece em homologação (teste) e passe para produção depois da primeira nota de teste."
        acao={
          <button type="button" onClick={() => navigate("/notas-fiscais/clinicas/nova")} className={classeAcaoHero}>
            <ChipIconeAcao /> Nova clínica
          </button>
        }
        numeros={[
          { valor: lista?.length, rotulo: "Clínicas" },
          { valor: lista?.filter((e) => e.certificado && !vencido(e)).length, rotulo: "Com certificado válido", tom: "marca" },
          { valor: lista?.filter((e) => e.ambiente === "producao").length, rotulo: "Em produção" },
        ]}
      />
      <EstadoCarga carga={carga} vazio={(l) => l.length === 0} mensagemVazio="Nenhuma clínica cadastrada. Cadastre a primeira para emitir notas.">
        {(emitentes) => (
          <ul className="card divide-y divide-borda overflow-hidden">
            {emitentes.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => navigate(`/notas-fiscais/clinicas/${e.id}`)} className="flex w-full items-center gap-4 px-4 py-4 text-left transition hover:bg-tinta-25 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{e.nomeFantasia || e.razaoSocial}</div>
                    <div className="text-xs tabular-nums text-foreground-muted">{formatarCnpj(e.cnpj)} · {e.municipio}/{e.uf}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <BadgeAmbiente ambiente={e.ambiente} />
                      {e.status === "inativo" && <span className="text-foreground-muted">Inativa</span>}
                      {e.certificado ? (
                        <span className={vencido(e) ? "inline-flex items-center gap-1 text-[var(--danger)]" : "inline-flex items-center gap-1 text-[var(--sucesso)]"}>
                          <ShieldCheck className="size-3.5" aria-hidden />
                          Certificado {vencido(e) ? "venceu" : "válido até"} {formatarData(e.certificado.validade)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--aviso)]"><ShieldAlert className="size-3.5" aria-hidden /> Sem certificado</span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-foreground-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </EstadoCarga>
    </div>
  );
}
