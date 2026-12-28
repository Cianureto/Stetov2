import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { FaturamentoNfse, OpcaoApi } from "@/api/types";
import { EstadoCarga } from "@/components/EstadoCarga";
import { CabecalhoHero } from "@/components/ui/cabecalho-hero";
import { Label } from "@/components/ui/label";
import { Seletor } from "@/components/ui/seletor";
import { useDadosApi } from "@/hooks/useDadosApi";
import { formatarMoeda, formatarPercentual } from "@/lib/format";
import { cn } from "@/lib/cn";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const ANO_ATUAL = new Date().getFullYear();
const ANOS = [ANO_ATUAL, ANO_ATUAL - 1, ANO_ATUAL - 2].map((a) => ({ valor: String(a), rotulo: String(a) }));

const th = "px-3 py-2 font-medium";
const td = "px-3 py-2.5 tabular-nums";

/** /notas-fiscais/faturamento — faturamento das clínicas pelas NFS-e emitidas em produção. Só administradores. */
export default function FaturamentoClinicasPage() {
  const navigate = useNavigate();
  const [ano, setAno] = useState(String(ANO_ATUAL));
  const [emitente, setEmitente] = useState("");
  const opcoes = useDadosApi<OpcaoApi[]>("/nfse/emitentes/opcoes");
  const carga = useDadosApi<FaturamentoNfse>(`/nfse/faturamento?ano=${ano}${emitente ? `&emitente=${emitente}` : ""}`, "Não foi possível carregar o faturamento.");
  const f = carga.dados;
  const total = f?.meses.reduce((s, m) => s + m.total, 0);
  const notas = f?.meses.reduce((s, m) => s + m.quantidade, 0);
  const simples = f?.meses.reduce((s, m) => s + m.simplesEstimado, 0);
  const mesAtual = Number(ano) === ANO_ATUAL ? new Date().getMonth() + 1 : null;

  return (
    <div className="space-y-6">
      <CabecalhoHero
        falhou={!!carga.erro && !f}
        atualizando={carga.carregando && !!f}
        rotulo="Notas fiscais"
        titulo="Faturamento das clínicas"
        descricao="NFS-e emitidas em produção, pelo mês da competência. O Simples é uma estimativa pela alíquota cadastrada na clínica: confira com o DAS."
        numeros={[
          { valor: total === undefined ? undefined : formatarMoeda(total), rotulo: `Faturamento em ${ano}` },
          { valor: f && mesAtual ? formatarMoeda(f.meses[mesAtual - 1].total) : f ? "—" : undefined, rotulo: "Neste mês", tom: "marca" },
          { valor: notas, rotulo: "Notas emitidas" },
          { valor: simples === undefined ? undefined : formatarMoeda(simples), rotulo: "Simples estimado" },
        ]}
      />

      <div className="card grid gap-3 p-4 @container sm:grid-cols-2 sm:p-5">
        <div>
          <Label htmlFor="fat-ano">Ano</Label>
          <Seletor id="fat-ano" rotulo="Ano" valor={ano} onChange={setAno} opcoes={ANOS} />
        </div>
        <div>
          <Label htmlFor="fat-clinica">Clínica</Label>
          <Seletor id="fat-clinica" rotulo="Clínica" valor={emitente} onChange={setEmitente} opcoes={opcoes.dados ?? []} opcaoVazia="Todas as clínicas" />
        </div>
      </div>

      <EstadoCarga carga={carga}>
        {(dados) => (
          <>
            <section className="card overflow-hidden">
              <h2 className="texto-titulo-3 px-4 pt-4 sm:px-5">Mês a mês</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-tinta-25 text-left text-xs text-foreground-muted">
                    <tr><th className={th}>Mês</th><th className={cn(th, "text-right")}>Notas</th><th className={cn(th, "text-right")}>Faturamento</th><th className={cn(th, "text-right")}>Simples estimado</th></tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {dados.meses.map((m) => (
                      <tr key={m.mes} className={cn(m.mes === mesAtual && "bg-azul-50/60", !m.quantidade && "text-foreground-muted")}>
                        <td className="px-3 py-2.5">{MESES[m.mes - 1]}</td>
                        <td className={cn(td, "text-right")}>{m.quantidade || "—"}</td>
                        <td className={cn(td, "text-right font-medium")}>{m.total ? formatarMoeda(m.total) : "—"}</td>
                        <td className={cn(td, "text-right")}>{m.simplesEstimado ? formatarMoeda(m.simplesEstimado) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-borda font-semibold">
                    <tr><td className="px-3 py-2.5">Total {dados.ano}</td><td className={cn(td, "text-right")}>{notas}</td><td className={cn(td, "text-right")}>{formatarMoeda(total ?? 0)}</td><td className={cn(td, "text-right")}>{formatarMoeda(simples ?? 0)}</td></tr>
                  </tfoot>
                </table>
              </div>
            </section>

            {!emitente && dados.clinicas.length > 1 && (
              <section className="card overflow-hidden">
                <h2 className="texto-titulo-3 px-4 pt-4 sm:px-5">Por clínica</h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-tinta-25 text-left text-xs text-foreground-muted">
                      <tr><th className={th}>Clínica</th><th className={cn(th, "text-right")}>Notas</th><th className={cn(th, "text-right")}>Faturamento</th><th className={cn(th, "text-right")}>Alíquota</th><th className={cn(th, "text-right")}>Simples estimado</th></tr>
                    </thead>
                    <tbody className="divide-y divide-borda">
                      {dados.clinicas.map((c) => (
                        <tr key={c.emitenteId} className="linha-hover cursor-pointer" onClick={() => setEmitente(c.emitenteId)}>
                          <td className="px-3 py-2.5 font-medium">{c.nome}</td>
                          <td className={cn(td, "text-right")}>{c.quantidade || "—"}</td>
                          <td className={cn(td, "text-right")}>{c.total ? formatarMoeda(c.total) : "—"}</td>
                          <td className={cn(td, "text-right")}>{c.aliquotaSimples === null ? "—" : formatarPercentual(c.aliquotaSimples)}</td>
                          <td className={cn(td, "text-right")}>{c.simplesEstimado ? formatarMoeda(c.simplesEstimado) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {!notas && (
              <p className="text-sm text-foreground-muted">
                Nenhuma nota emitida em produção em {dados.ano}{emitente ? " para esta clínica" : ""}. Notas de homologação (teste) não entram no faturamento.{" "}
                <button type="button" className="font-medium text-azul-700 hover:underline" onClick={() => navigate("/notas-fiscais?aba=emitida")}>Ver notas emitidas</button>
              </p>
            )}
          </>
        )}
      </EstadoCarga>
    </div>
  );
}
