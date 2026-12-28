import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardPaste, Download, FileSpreadsheet } from "lucide-react";
import { api } from "@/api/client";
import type { EmitenteNfse, OpcaoApi } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MolduraFormulario } from "@/components/ui/moldura-formulario";
import { SecaoFormulario } from "@/components/ui/secao-formulario";
import { Seletor } from "@/components/ui/seletor";
import { useAcao } from "@/hooks/useAcao";
import { useDadosApi } from "@/hooks/useDadosApi";
import { useVoltar } from "@/hooks/useVoltar";
import { deMatriz, lerPlanilha } from "@/lib/importacao/arquivo";
import { formatarData, formatarMoeda } from "@/lib/format";
import { formatarCpf } from "@/lib/mascaras";
import { buscarCep, ehLinhaDeTotal, faltasDoPedido, matrizColada, montarDescricao, pedidoDaLinha, type PedidoNota } from "@/lib/nfse";
import { normalizarBusca } from "@/lib/busca";
import { toast } from "@/lib/toast";

const MODELO = "/modelos/modelo-notas-fiscais-nfse.xlsx";

type Linha = { pedido: PedidoNota; numeroLinha: number };

const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Lê a aba "Notas" do modelo (ou a primeira aba com coluna de CPF). */
async function lerArquivo(arquivo: File): Promise<Record<string, unknown>[]> {
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith(".xlsx")) {
    const { default: lerXlsx } = await import("read-excel-file/browser");
    const abas = await lerXlsx(arquivo);
    const temCpf = (dados: unknown[][]) => dados.slice(0, 5).some((l) => l.some((c) => /cpf/i.test(String(c ?? ""))));
    const aba = abas.find((a) => normalizarBusca(a.sheet) === "notas") ?? abas.find((a) => temCpf(a.data as unknown[][]));
    if (!aba) throw new Error("Não achei a aba \"Notas\" nem uma coluna de CPF na planilha. Use o modelo.");
    return deMatriz(aba.data as unknown[][]).linhas;
  }
  if (nome.endsWith(".csv")) {
    return (await lerPlanilha(arquivo)).linhas;
  }
  throw new Error("Use o arquivo .xlsx do modelo (ou .csv).");
}

/** /notas-fiscais/planilha — cria rascunhos a partir da planilha modelo que a clínica preenche. */
export default function ImportarNotasFiscaisPage() {
  const voltar = useVoltar("/notas-fiscais");
  const navigate = useNavigate();
  const opcoes = useDadosApi<OpcaoApi[]>("/nfse/emitentes/opcoes", "Não foi possível carregar as clínicas.");
  const [emitenteId, setEmitenteId] = useState("");
  const emitente = useDadosApi<EmitenteNfse>(emitenteId ? `/nfse/emitentes/${emitenteId}` : null).dados;
  const entrada = useRef<HTMLInputElement>(null);
  const [nomeArquivo, setNomeArquivo] = useState("");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [colado, setColado] = useState("");
  // Para planilhas sem coluna de data: vale para as linhas sem data.
  const [dataPadrao, setDataPadrao] = useState("");
  const [progresso, setProgresso] = useState("");
  const leitura = useAcao("Não foi possível ler a planilha.");
  const criacao = useAcao("Não foi possível criar as notas.");

  function carregar(brutas: Record<string, unknown>[]) {
    const lidas = brutas
      .map((l, i) => ({ pedido: pedidoDaLinha(l), numeroLinha: i + 2 }))
      // Linha de exemplo do modelo, linha de TOTAL e linhas só com formatação ficam de fora.
      .filter(({ pedido: p }) => (p.nome || p.cpf || p.valor) && !ehLinhaDeTotal(p));
    if (!lidas.length) throw new Error("Não achei nenhuma nota. Confira se a primeira linha tem os títulos das colunas (Cliente, CPF, Total...).");
    setLinhas(lidas);
  }

  async function escolher(arquivo: File | undefined) {
    setLinhas(null);
    if (!arquivo) return;
    setNomeArquivo(arquivo.name);
    await leitura.executar(async () => carregar(await lerArquivo(arquivo)));
  }

  async function lerColado() {
    setLinhas(null);
    setNomeArquivo("");
    await leitura.executar(async () => carregar(deMatriz(matrizColada(colado)).linhas));
  }

  // Data padrão entra só nas linhas sem data.
  const conferidas = useMemo(
    () => (linhas ?? []).map((l) => {
      const pedido = l.pedido.data || !dataPadrao ? l.pedido : { ...l.pedido, data: dataPadrao };
      return { ...l, pedido, faltas: faltasDoPedido(pedido) };
    }),
    [linhas, dataPadrao],
  );
  const validas = conferidas.filter((l) => !l.faltas.length);
  const semData = linhas?.filter((l) => !l.pedido.data).length ?? 0;
  const total = validas.reduce((s, l) => s + l.pedido.valor, 0);

  async function criar() {
    if (!emitente) return;
    await criacao.executar(async () => {
      // Endereço pelo CEP (uma consulta por CEP diferente).
      const ceps = [...new Set(validas.map((l) => l.pedido.cep).filter((c) => c.length === 8))];
      const enderecos = new Map<string, Awaited<ReturnType<typeof buscarCep>>>();
      for (let i = 0; i < ceps.length; i += 4) {
        setProgresso(`Buscando endereços (${Math.min(i + 4, ceps.length)} de ${ceps.length})…`);
        const lote = ceps.slice(i, i + 4);
        const achados = await Promise.all(lote.map(buscarCep));
        lote.forEach((c, j) => enderecos.set(c, achados[j]));
      }
      const padrao = normalizarBusca(emitente.medicoPadrao ?? "").replace(/^dra?\.?\s*/, "");
      const notas = validas.map(({ pedido: p }) => {
        const e = enderecos.get(p.cep);
        const medico = p.medico || emitente.medicoPadrao || "";
        // CRM padrão só para o médico padrão; outro médico sai sem CRM na descrição.
        const crm = !p.medico || (padrao && normalizarBusca(p.medico).includes(padrao)) ? emitente.crmPadrao ?? "" : "";
        return {
          emitenteId: emitente.id,
          tomador: {
            documento: p.cpf, nome: p.nome, email: p.email || null, cep: p.cep || null, numero: p.numero || null, complemento: p.complemento || null,
            logradouro: p.logradouro || e?.logradouro || null, bairro: p.bairro || e?.bairro || null,
            municipio: e?.cidade || p.cidade || null, uf: e?.uf || p.uf || null, codigoMunicipio: e?.codigoMunicipio ?? null,
          },
          dataServico: p.data, valor: p.valor, descricao: montarDescricao(emitente.descricaoModelo, { medico, crm, data: p.data }),
          observacao: p.observacao || null, origem: "planilha", status: "rascunho",
        };
      });
      let feitas = 0;
      const falhas: string[] = [];
      for (let i = 0; i < notas.length; i += 100) {
        setProgresso(`Criando notas (${Math.min(i + 100, notas.length)} de ${notas.length})…`);
        const r = await api.post<{ feitas: number; falhas: { linha: number; erro: string }[] }>("/nfse/notas/lote", { notas: notas.slice(i, i + 100) });
        feitas += r.feitas;
        falhas.push(...r.falhas.map((f) => `Linha ${validas[i + f.linha].numeroLinha}: ${f.erro}`));
      }
      setProgresso("");
      if (falhas.length) toast.warning(`${feitas} criadas, ${falhas.length} com problema`, { description: falhas.slice(0, 3).join(" · ") });
      else toast.success(`${feitas} notas criadas como rascunho`, { description: "Confira e deixe prontas para emitir." });
      if (feitas) navigate("/notas-fiscais?aba=rascunho");
    });
    setProgresso("");
  }

  return (
    <MolduraFormulario
      rotulo="Notas fiscais"
      titulo="Importar planilha de notas"
      descricao="Envie a planilha da clínica (o modelo ou a dela, com Cliente, CPF e Total) ou cole as linhas. Cada linha vira um rascunho."
      largura="lg"
      onFechar={voltar}
      erro={leitura.erro ?? criacao.erro}
      footer={
        <>
          <Button type="button" variant="secondary" className="flex-1" onClick={voltar}>Cancelar</Button>
          <Button type="button" variant="accent" className="flex-1" disabled={!emitente || !validas.length || criacao.pendente} onClick={criar}>
            {criacao.pendente ? progresso || "Criando..." : `Criar ${validas.length || ""} rascunhos`}
          </Button>
        </>
      }
    >
      <SecaoFormulario titulo="Clínica e arquivo">
        <div className="grid gap-3 @2xl:grid-cols-2">
          <div>
            <Label htmlFor="imp-clinica">Clínica que emite</Label>
            <Seletor id="imp-clinica" rotulo="Clínica que emite" valor={emitenteId} onChange={setEmitenteId} opcoes={opcoes.dados ?? []} />
          </div>
          <div>
            <Label htmlFor="imp-arquivo">Planilha (.xlsx)</Label>
            <input ref={entrada} id="imp-arquivo" type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => escolher(e.target.files?.[0])} />
            <button type="button" onClick={() => entrada.current?.click()} className="input flex items-center gap-2 text-left">
              <FileSpreadsheet className="size-4 shrink-0 text-foreground-muted" aria-hidden />
              <span className={nomeArquivo ? "truncate" : "truncate text-foreground-muted"}>{leitura.pendente ? "Lendo…" : nomeArquivo || "Escolher arquivo…"}</span>
            </button>
          </div>
        </div>
        <div>
          <Label htmlFor="imp-colar">Ou cole as linhas copiadas da planilha (com a linha dos títulos)</Label>
          <Textarea id="imp-colar" rows={4} value={colado} onChange={(e) => setColado(e.target.value)} placeholder={"Cliente\tCPF/CNPJ\tTotal\tCEP\tNúmero\nMARIA EXEMPLO\t111.444.777-35\tR$ 350,00\t60000-000\t123"} />
          <Button type="button" variant="secondary" size="sm" className="mt-2" disabled={!colado.trim() || leitura.pendente} onClick={lerColado}>
            <ClipboardPaste className="size-4" aria-hidden /> Ler linhas coladas
          </Button>
        </div>
        <a href={MODELO} download="Modelo - Notas fiscais (NFS-e).xlsx" className="inline-flex items-center gap-1.5 text-sm font-medium text-azul-700 hover:underline">
          <Download className="size-4" aria-hidden /> Baixar o modelo para enviar à clínica
        </a>
      </SecaoFormulario>

      {linhas && (
        <SecaoFormulario
          titulo="Conferência"
          descricao={`${validas.length} de ${linhas.length} linhas prontas (${formatarMoeda(total)}).${linhas.length > validas.length ? " As com problema ficam de fora: corrija e importe de novo." : ""}`}
        >
          {semData > 0 && (
            <div className="max-w-xs">
              <Label htmlFor="imp-data">Data dos atendimentos ({semData} {semData === 1 ? "linha veio" : "linhas vieram"} sem data)</Label>
              <Input id="imp-data" type="date" max={hoje()} value={dataPadrao} onChange={(e) => setDataPadrao(e.target.value)} />
            </div>
          )}
          <div className="max-h-[28rem] overflow-auto rounded-xl border border-borda">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-tinta-25 text-left text-xs text-foreground-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Linha</th>
                  <th className="px-3 py-2 font-medium">Paciente</th>
                  <th className="px-3 py-2 font-medium">Consulta</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                  <th className="px-3 py-2 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {conferidas.map((l) => (
                  <tr key={l.numeroLinha}>
                    <td className="px-3 py-2 tabular-nums text-foreground-muted">{l.numeroLinha}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{l.pedido.nome || "—"}</div>
                      <div className="text-xs tabular-nums text-foreground-muted">{l.pedido.cpf.length === 11 ? formatarCpf(l.pedido.cpf) : l.pedido.cpf || "sem CPF"}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{l.pedido.data ? formatarData(l.pedido.data) : "—"}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{l.pedido.valor ? formatarMoeda(l.pedido.valor) : "—"}</td>
                    <td className="px-3 py-2 text-xs">
                      {l.faltas.length ? <span className="text-[var(--danger)]">Falta: {l.faltas.join(", ")}</span> : <span className="text-[var(--sucesso)]">OK</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SecaoFormulario>
      )}
    </MolduraFormulario>
  );
}
