import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardPaste, Download, FileSpreadsheet, Send } from "lucide-react";
import { api } from "@/api/client";
import type { EmitenteNfse, OpcaoApi, ResultadoEmissaoNfse } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MolduraFormulario } from "@/components/ui/moldura-formulario";
import { SecaoFormulario } from "@/components/ui/secao-formulario";
import { Seletor } from "@/components/ui/seletor";
import { confirmar } from "@/components/ui/confirmar";
import { useAcao } from "@/hooks/useAcao";
import { useDadosApi } from "@/hooks/useDadosApi";
import { useVoltar } from "@/hooks/useVoltar";
import { deMatriz, lerPlanilha } from "@/lib/importacao/arquivo";
import { fichasDaMatriz } from "@/lib/importacao/fichas-notas";
import { formatarData, formatarMoeda } from "@/lib/format";
import { formatarCpf } from "@/lib/mascaras";
import { acharMedico, buscarCep, ehLinhaDeTotal, faltasDoPedido, matrizColada, montarDescricao, pedidoDaLinha, type PedidoNota } from "@/lib/nfse";
import { normalizarBusca } from "@/lib/busca";
import { toast } from "@/lib/toast";
import { mensagemErro } from "@/lib/erros";

const MODELO = "/modelos/modelo-notas-fiscais-nfse.xlsx";

/** `onde`: número da linha ou, na planilha em fichas, a célula onde a ficha começa. */
type Linha = { pedido: PedidoNota; onde: string };
type Aba = { nome: string; linhas: Linha[] };

const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

const daTabela = (brutas: Record<string, unknown>[]): Linha[] =>
  brutas
    .map((l, i) => ({ pedido: pedidoDaLinha(l), onde: String(i + 2) }))
    // Linha de exemplo do modelo, linha de TOTAL e linhas só com formatação ficam de fora.
    .filter(({ pedido: p }) => (p.nome || p.cpf || p.valor) && !ehLinhaDeTotal(p));
const dasFichas = (matriz: unknown[][]): Linha[] => fichasDaMatriz(matriz).map((f) => ({ pedido: f.pedido, onde: f.celula }));

/** Abas em fichas ("Paciente: / CPF: ..."); senão, a aba "Notas" do modelo (ou a primeira com coluna de CPF). */
async function lerArquivo(arquivo: File): Promise<Aba[]> {
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith(".xlsx")) {
    const { default: lerXlsx } = await import("read-excel-file/browser");
    const abas = await lerXlsx(arquivo);
    const emFichas = abas.map((a) => ({ nome: a.sheet, linhas: dasFichas(a.data as unknown[][]) })).filter((a) => a.linhas.length);
    if (emFichas.length) return emFichas;
    const temCpf = (dados: unknown[][]) => dados.slice(0, 5).some((l) => l.some((c) => /cpf/i.test(String(c ?? ""))));
    const aba = abas.find((a) => normalizarBusca(a.sheet) === "notas") ?? abas.find((a) => temCpf(a.data as unknown[][]));
    if (!aba) throw new Error("Não achei a aba \"Notas\" nem uma coluna de CPF na planilha. Use o modelo.");
    return [{ nome: aba.sheet, linhas: daTabela(deMatriz(aba.data as unknown[][]).linhas) }];
  }
  if (nome.endsWith(".csv")) {
    return [{ nome: arquivo.name, linhas: daTabela((await lerPlanilha(arquivo)).linhas) }];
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
  const [abas, setAbas] = useState<Aba[]>([]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [colado, setColado] = useState("");
  // Para planilhas sem coluna de data: vale para as linhas sem data.
  const [dataPadrao, setDataPadrao] = useState("");
  const [progresso, setProgresso] = useState("");
  const leitura = useAcao("Não foi possível ler a planilha.");
  const criacao = useAcao("Não foi possível criar as notas.");

  function carregar(lidas: Aba[]) {
    if (!lidas.some((a) => a.linhas.length)) throw new Error("Não achei nenhuma nota. Confira se a primeira linha tem os títulos das colunas (Cliente, CPF, Total...).");
    setAbas(lidas);
    // Mais de uma aba com notas (uma por quinzena, por exemplo): a pessoa escolhe, para não emitir as antigas de novo.
    if (lidas.length === 1) setLinhas(lidas[0].linhas);
  }

  async function escolher(arquivo: File | undefined) {
    setLinhas(null);
    setAbas([]);
    if (!arquivo) return;
    setNomeArquivo(arquivo.name);
    await leitura.executar(async () => carregar(await lerArquivo(arquivo)));
  }

  async function lerColado() {
    setLinhas(null);
    setAbas([]);
    setNomeArquivo("");
    await leitura.executar(async () => {
      const matriz = matrizColada(colado);
      const fichas = dasFichas(matriz);
      carregar([{ nome: "", linhas: fichas.length ? fichas : daTabela(deMatriz(matriz).linhas) }]);
    });
  }

  // Data padrão entra só nas linhas sem data.
  const conferidas = useMemo(
    () => (linhas ?? []).map((l) => {
      const pedido = l.pedido.data || !dataPadrao ? l.pedido : { ...l.pedido, data: dataPadrao };
      // Clínica com lista de médicos: avisa quando o nome da planilha não bate com um só.
      const semMedico = !!emitente?.medicos && !!pedido.medico && !acharMedico(emitente.medicos, pedido.medico);
      return { ...l, pedido, semMedico, faltas: faltasDoPedido(pedido) };
    }),
    [linhas, dataPadrao, emitente],
  );
  const validas = conferidas.filter((l) => !l.faltas.length);
  const semData = linhas?.filter((l) => !l.pedido.data).length ?? 0;
  const total = validas.reduce((s, l) => s + l.pedido.valor, 0);

  async function criar(emitir: boolean) {
    if (!emitente) return;
    if (emitir) {
      const producao = emitente.ambiente === "producao";
      const ok = await confirmar({
        titulo: `Criar e emitir ${validas.length} ${validas.length === 1 ? "nota" : "notas"} (${formatarMoeda(total)})?`,
        descricao: producao
          ? `Vão para a Receita em PRODUÇÃO pela ${emitente.razaoSocial}: as notas valem de verdade e só se desfazem cancelando.`
          : "A clínica está em homologação: as notas vão para o ambiente de teste e não valem.",
        acao: "Criar e emitir",
      });
      if (!ok) return;
    }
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
        const cadastrado = acharMedico(emitente.medicos, p.medico);
        const medico = cadastrado?.nome || p.medico || emitente.medicoPadrao || "";
        // CRM padrão só para o médico padrão; outro médico sai sem CRM na descrição.
        const crm = cadastrado?.crm ? cadastrado.crm : !p.medico || (padrao && normalizarBusca(p.medico).includes(padrao)) ? emitente.crmPadrao ?? "" : "";
        return {
          emitenteId: emitente.id,
          tomador: {
            documento: p.cpf, nome: p.nome, email: p.email || null, cep: p.cep || null, numero: p.numero || null, complemento: p.complemento || null,
            logradouro: p.logradouro || e?.logradouro || null, bairro: p.bairro || e?.bairro || null,
            municipio: e?.cidade || p.cidade || null, uf: e?.uf || p.uf || null, codigoMunicipio: e?.codigoMunicipio ?? null,
          },
          dataServico: p.data, valor: p.valor, descricao: montarDescricao(emitente.descricaoModelo, {
            medico, crm, data: p.data, local: p.local, paciente: p.paciente || p.nome, cpfPaciente: p.paciente ? p.cpfPaciente : p.cpf,
          }),
          observacao: p.observacao || null, origem: "planilha", status: emitir ? "pronta" : "rascunho",
        };
      });
      let feitas = 0;
      const ids: string[] = [];
      const falhas: string[] = [];
      for (let i = 0; i < notas.length; i += 100) {
        setProgresso(`Criando notas (${Math.min(i + 100, notas.length)} de ${notas.length})…`);
        const r = await api.post<{ feitas: number; ids: string[]; falhas: { linha: number; erro: string }[] }>("/nfse/notas/lote", { notas: notas.slice(i, i + 100) });
        feitas += r.feitas;
        ids.push(...r.ids);
        falhas.push(...r.falhas.map((f) => `Linha ${validas[i + f.linha].onde}: ${f.erro}`));
      }
      if (!emitir) {
        setProgresso("");
        if (falhas.length) toast.warning(`${feitas} criadas, ${falhas.length} com problema`, { description: falhas.slice(0, 3).join(" · ") });
        else toast.success(`${feitas} notas criadas como rascunho`, { description: "Confira e deixe prontas para emitir." });
        if (feitas) navigate("/notas-fiscais?aba=rascunho");
        return;
      }
      if (falhas.length) toast.warning(`${falhas.length} ${falhas.length === 1 ? "linha não foi criada" : "linhas não foram criadas"}`, { description: falhas.slice(0, 3).join(" · ") });
      // Emite em lotes de 20 (limite do serviço). Se a conexão cair no meio, o resto fica em "Prontas".
      let emitidas = 0;
      let recusadas = 0;
      try {
        for (let i = 0; i < ids.length; i += 20) {
          setProgresso(`Emitindo na Receita (${Math.min(i + 20, ids.length)} de ${ids.length})…`);
          const { resultados } = await api.post<ResultadoEmissaoNfse>("/nfse/notas/emitir", { ids: ids.slice(i, i + 20) });
          for (const x of resultados) {
            if (x.status === "emitida") emitidas++;
            else recusadas++;
          }
        }
      } catch (e) {
        setProgresso("");
        toast.error(`${emitidas} emitidas; o envio parou no meio`, { description: `${mensagemErro(e, "Falha de conexão.")} As que faltam estão em "Prontas": emita de lá.` });
        navigate("/notas-fiscais?aba=pronta");
        return;
      }
      setProgresso("");
      if (recusadas) {
        toast.warning(`${emitidas} emitidas, ${recusadas} recusadas pela Receita`, { description: "Veja o motivo em \"Recusadas\", corrija e emita de novo." });
        navigate("/notas-fiscais?aba=recusada");
      } else {
        toast.success(`${emitidas} notas emitidas`, { description: "Baixe os PDFs selecionando as notas na lista." });
        navigate("/notas-fiscais?aba=emitida");
      }
    });
    setProgresso("");
  }

  return (
    <MolduraFormulario
      rotulo="Notas fiscais"
      titulo="Importar planilha de notas"
      descricao="Envie a planilha da clínica (o modelo, uma tabela com Cliente, CPF e Total ou fichas com Paciente, CPF e Valor) ou cole as linhas. Cada nota vira um rascunho."
      largura="lg"
      onFechar={voltar}
      erro={leitura.erro ?? criacao.erro}
      footer={
        <>
          <Button type="button" variant="secondary" className="flex-1" disabled={!emitente || !validas.length || criacao.pendente} onClick={() => criar(false)}>
            {`Só criar ${validas.length || ""} rascunhos`}
          </Button>
          <Button type="button" variant="accent" className="flex-1" disabled={!emitente?.certificado || !validas.length || criacao.pendente} onClick={() => criar(true)}>
            <Send className="size-4" aria-hidden />
            {criacao.pendente ? progresso || "Aguarde..." : `Criar e emitir ${validas.length || ""}`}
          </Button>
        </>
      }
    >
      <SecaoFormulario titulo="Clínica e arquivo">
        <div className="grid gap-3 @2xl:grid-cols-2">
          <div>
            <Label htmlFor="imp-clinica">Clínica que emite</Label>
            <Seletor id="imp-clinica" rotulo="Clínica que emite" valor={emitenteId} onChange={setEmitenteId} opcoes={opcoes.dados ?? []} />
            {emitente && !emitente.certificado && <p className="mt-1 text-xs text-[var(--aviso)]">Esta clínica ainda não tem certificado: dá para criar rascunhos, mas não emitir.</p>}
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
        {abas.length > 1 && (
          <div className="max-w-xs">
            <Label htmlFor="imp-aba">Aba da planilha ({abas.length} têm notas)</Label>
            <Seletor id="imp-aba" rotulo="Aba da planilha" valor={String(abas.findIndex((a) => a.linhas === linhas))} onChange={(v) => setLinhas(abas[Number(v)]?.linhas ?? null)} opcoes={abas.map((a, i) => ({ valor: String(i), rotulo: a.nome, descricao: `${a.linhas.length} ${a.linhas.length === 1 ? "nota" : "notas"}` }))} />
          </div>
        )}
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
                  <th className="px-3 py-2 font-medium">Quem paga</th>
                  <th className="px-3 py-2 font-medium">Consulta</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                  <th className="px-3 py-2 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {conferidas.map((l) => (
                  <tr key={l.onde}>
                    <td className="px-3 py-2 tabular-nums text-foreground-muted">{l.onde}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{l.pedido.nome || "—"}</div>
                      <div className="text-xs tabular-nums text-foreground-muted">{l.pedido.cpf.length === 11 ? formatarCpf(l.pedido.cpf) : l.pedido.cpf || "sem CPF"}</div>
                      {l.pedido.paciente && <div className="text-xs text-foreground-muted">Paciente: {l.pedido.paciente}</div>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{l.pedido.data ? formatarData(l.pedido.data) : "—"}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{l.pedido.valor ? formatarMoeda(l.pedido.valor) : "—"}</td>
                    <td className="px-3 py-2 text-xs">
                      {l.faltas.length ? <span className="text-[var(--danger)]">Falta: {l.faltas.join(", ")}</span> : l.semMedico ? <span className="text-[var(--aviso)]">Sem CRM: {l.pedido.medico} não está na lista de médicos da clínica</span> : <span className="text-[var(--sucesso)]">OK</span>}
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
