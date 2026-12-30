import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Ban, CheckCheck, Download, FileCode, FileSpreadsheet, Send, Trash2, Undo2 } from "lucide-react";
import { api } from "@/api/client";
import type { ListaNotasNfse, NotaNfse, OpcaoApi, ResultadoEmMassa, ResultadoEmissaoNfse, ResumoNotasNfse } from "@/api/types";
import { BadgeSituacaoNota, baixarNota, baixarNotasZip, type FormatoNota } from "@/components/notas-fiscais/comum";
import { AcoesEmLinha } from "@/components/tabela/AcoesTabela";
import { AbasContagem } from "@/components/tabela/AbasContagem";
import { BarraTabela } from "@/components/tabela/BarraTabela";
import { TabelaDados } from "@/components/tabela/TabelaDados";
import { CabecalhoHero, ChipIconeAcao, classeAcaoHero } from "@/components/ui/cabecalho-hero";
import { Seletor } from "@/components/ui/seletor";
import { useAcoesTabela } from "@/hooks/useAcoesTabela";
import { useDadosApi } from "@/hooks/useDadosApi";
import { useParametroUrl } from "@/hooks/useParametroUrl";
import { usePermissao } from "@/hooks/usePermissao";
import { useTabelaServidor } from "@/hooks/useTabelaServidor";
import { emMassa, plural, type AcaoTabela } from "@/lib/acoesTabela";
import { mensagemErro } from "@/lib/erros";
import { formatarData, formatarMoeda } from "@/lib/format";
import { formatarCpf } from "@/lib/mascaras";
import { AVISO_CANCELADA, SITUACOES_NOTA } from "@/lib/nfse";
import type { Coluna } from "@/lib/tabela";

const chave = (n: NotaNfse) => n.id;
const nome = (n: NotaNfse) => n.tomador.nome;
const editavel = (n: NotaNfse) => ["rascunho", "pronta", "recusada"].includes(n.status);

/** Emite em lotes de 20 (limite da Edge Function); cada nota volta emitida ou com o motivo da recusa. */
async function emitir(ids: string[]): Promise<ResultadoEmMassa> {
  const r: ResultadoEmMassa = { feitos: 0, falhas: [] };
  for (let i = 0; i < ids.length; i += 20) {
    const { resultados } = await api.post<ResultadoEmissaoNfse>("/nfse/notas/emitir", { ids: ids.slice(i, i + 20) });
    for (const x of resultados) {
      if (x.status === "emitida") r.feitos++;
      else r.falhas.push({ id: x.id, erro: x.mensagem ?? "Não emitida." });
    }
  }
  return r;
}

/** Uma nota: o arquivo (PDF ou XML). Várias: um .zip com todos. */
async function baixarVarios(formato: FormatoNota, ids: string[], linhas: Map<string, NotaNfse>): Promise<ResultadoEmMassa> {
  const r: ResultadoEmMassa = { feitos: 0, falhas: [] };
  const notas: NotaNfse[] = [];
  for (const id of ids) {
    try {
      notas.push(linhas.get(id) ?? (await api.get<NotaNfse>(`/nfse/notas/${id}`)));
    } catch (e) {
      r.falhas.push({ id, erro: mensagemErro(e, "Não foi possível baixar.") });
    }
  }
  if (notas.length === 1) {
    try {
      await baixarNota(notas[0], formato);
      r.feitos++;
    } catch (e) {
      r.falhas.push({ id: notas[0].id, erro: mensagemErro(e, "Não foi possível baixar.") });
    }
  } else if (notas.length) {
    const z = await baixarNotasZip(notas, formato);
    r.feitos += z.feitos;
    r.falhas.push(...z.falhas);
  }
  return r;
}

const ABAS = ["todas", "rascunho", "pronta", "emitida", "recusada"] as const;
type Aba = (typeof ABAS)[number];

/** /notas-fiscais — notas de todas as clínicas: rascunhos, prontas, emitidas e recusadas. */
export default function NotasFiscaisPage() {
  const [aba, setAba] = useParametroUrl<Aba>("aba", "todas", ABAS);
  const [clinica, setClinica] = useParametroUrl<string>("clinica", "");
  const clinicas = useDadosApi<OpcaoApi[]>("/nfse/emitentes/opcoes");
  const recorte = [aba !== "todas" && `recorte=${aba}`, clinica && `emitente=${clinica}`].filter(Boolean).join("&");
  const caminho = `/nfse/notas${recorte && `?${recorte}`}`;
  const tabela = useTabelaServidor<NotaNfse, ListaNotasNfse>(caminho, "notas", { ordemPadrao: "-criadoEm", naUrl: "", mensagemFalha: "Não foi possível carregar as notas." });
  const resumo = useDadosApi<ResumoNotasNfse>(`/nfse/notas/resumo${clinica && `?emitente=${clinica}`}`);
  const { recarregar } = tabela;
  const navigate = useNavigate();
  const podeConfigurar = usePermissao("notas_fiscais.configurar");
  const abrir = useCallback((n: NotaNfse) => navigate(`/notas-fiscais/${n.id}`), [navigate]);
  const aoConcluir = useCallback(() => {
    recarregar?.();
    resumo.recarregar();
  }, [recarregar, resumo]);

  // Linhas da página, para o nome do arquivo do PDF (as de outras páginas são buscadas).
  const linhas = useMemo(() => new Map(tabela.visiveis.map((n) => [n.id, n])), [tabela.visiveis]);

  const acoes = useMemo<AcaoTabela<NotaNfse>[]>(() => [
    {
      chave: "emitir", rotulo: "Emitir", Icone: Send, permissao: "notas_fiscais.emitir", aplicavel: (n) => n.status === "pronta",
      confirmar: (ns) => ({
        titulo: ns.length === 1 ? `Emitir a nota de ${nome(ns[0])}?` : `Emitir ${ns.length} notas?`,
        descricao: "Vão para o Portal Nacional no ambiente de cada clínica (em produção, a nota vale de verdade). Pode levar alguns segundos por nota.",
        acao: "Emitir",
      }),
      executar: emitir, sucesso: (n) => `${plural(n, "nota emitida", "notas emitidas")}.`,
    },
    {
      chave: "pronta", rotulo: "Deixar pronta", Icone: CheckCheck, permissao: "notas_fiscais.emitir", aplicavel: (n) => n.status === "rascunho" || n.status === "recusada",
      executar: emMassa("/nfse/notas/em-massa", "pronta"), sucesso: (n) => `${plural(n, "nota pronta", "notas prontas")} para emitir.`,
    },
    {
      chave: "rascunho", rotulo: "Voltar a rascunho", Icone: Undo2, permissao: "notas_fiscais.emitir", aplicavel: (n) => n.status === "pronta" || n.status === "recusada",
      executar: emMassa("/nfse/notas/em-massa", "rascunho"), sucesso: (n) => `${plural(n, "nota voltou", "notas voltaram")} a rascunho.`,
    },
    {
      chave: "pdf", rotulo: "Baixar PDF (.zip se forem várias)", Icone: Download, permissao: "notas_fiscais.emitir", aplicavel: (n) => n.status === "emitida" || n.status === "cancelada",
      executar: (ids) => baixarVarios("pdf", ids, linhas), sucesso: (n) => (n === 1 ? "PDF baixado." : `${n} PDFs baixados num .zip.`),
    },
    {
      chave: "xml", rotulo: "Baixar XML (.zip se forem várias)", Icone: FileCode, permissao: "notas_fiscais.emitir", aplicavel: (n) => n.status === "emitida" || n.status === "cancelada",
      executar: (ids) => baixarVarios("xml", ids, linhas), sucesso: (n) => (n === 1 ? "XML baixado." : `${n} XMLs baixados num .zip.`),
    },
    {
      chave: "cancelada", rotulo: "Marcar como cancelada", Icone: Ban, perigo: true, permissao: "notas_fiscais.emitir", aplicavel: (n) => n.status === "emitida",
      confirmar: (ns) => ({ titulo: ns.length === 1 ? `Marcar a nota de ${nome(ns[0])} como cancelada?` : `Marcar ${ns.length} notas como canceladas?`, descricao: AVISO_CANCELADA, acao: "Marcar como cancelada" }),
      executar: emMassa("/nfse/notas/em-massa", "cancelada"), sucesso: (n) => `${plural(n, "nota marcada como cancelada", "notas marcadas como canceladas")}.`,
    },
    {
      chave: "excluir", rotulo: "Excluir", Icone: Trash2, perigo: true, permissao: "notas_fiscais.emitir", aplicavel: editavel,
      confirmar: (ns) => ({ titulo: ns.length === 1 ? `Excluir a nota de ${nome(ns[0])}?` : `Excluir ${ns.length} notas?`, descricao: "Só notas que ainda não foram emitidas.", acao: "Excluir" }),
      executar: emMassa("/nfse/notas/em-massa", "excluir"), sucesso: (n) => `${plural(n, "nota excluída", "notas excluídas")}.`,
    },
  ], [linhas]);
  const controle = useAcoesTabela({ acoes, chave, nome, aoConcluir });
  /** Trocar de clínica desmarca as notas: senão, as de outra clínica seguiriam marcadas sem aparecer na lista. */
  function trocarClinica(id: string) {
    controle.limpar();
    setClinica(id);
  }

  const colunas = useMemo<Coluna<NotaNfse>[]>(
    () => [
      {
        chave: "tomadorNome", titulo: "Quem paga", filtro: { tipo: "texto" },
        render: (n) => (
          <div className="min-w-0">
            <div className="truncate font-medium">{n.tomador.nome}</div>
            <div className="truncate text-xs tabular-nums text-foreground-muted">{n.tomador.documento.length === 11 ? formatarCpf(n.tomador.documento) : n.tomador.documento}</div>
          </div>
        ),
      },
      { chave: "tomadorDocumento", titulo: "CPF", filtro: { tipo: "texto" }, soFiltro: true },
      { chave: "dataServico", titulo: "Consulta", filtro: { tipo: "data" }, ordemInicial: "desc", render: (n) => formatarData(n.dataServico), className: "whitespace-nowrap text-foreground-secondary" },
      { chave: "valor", titulo: "Valor", filtro: { tipo: "moeda" }, alinhar: "direita", render: (n) => formatarMoeda(n.valor), className: "whitespace-nowrap tabular-nums" },
      { chave: "clinica", titulo: "Clínica", ordenavel: false, render: (n) => n.emitente?.nomeFantasia || n.emitente?.razaoSocial, className: "hidden lg:table-cell max-w-56 truncate text-foreground-secondary" },
      {
        chave: "status", titulo: "Situação", filtro: { tipo: "opcoes", opcoes: SITUACOES_NOTA },
        render: (n) => (
          <div className="flex flex-col items-start gap-1">
            <BadgeSituacaoNota status={n.status} />
            {n.status === "recusada" && n.erros?.[0] && <span className="line-clamp-1 max-w-56 text-xs text-[var(--danger)]">{n.erros[0].descricao}</span>}
          </div>
        ),
      },
      { chave: "numeroNfse", titulo: "Nº NFS-e", filtro: { tipo: "texto" }, render: (n) => n.numeroNfse ?? "—", className: "hidden md:table-cell whitespace-nowrap tabular-nums text-foreground-secondary" },
      { chave: "origem", titulo: "Origem", filtro: { tipo: "opcoes", opcoes: { manual: "Digitada", whatsapp: "WhatsApp", planilha: "Planilha" } }, soFiltro: true },
      { chave: "criadoEm", titulo: "Criada em", filtro: { tipo: "data" }, soFiltro: true },
      { chave: "acoes", titulo: "Ações", ordenavel: false, alinhar: "direita" as const, render: (n: NotaNfse) => <div className="flex justify-end"><AcoesEmLinha controle={controle} linha={n} /></div> },
    ],
    [controle],
  );
  const r = resumo.dados;

  return (
    <div className="space-y-6">
      <CabecalhoHero
        falhou={!!resumo.erro && !r}
        atualizando={resumo.carregando && !!r}
        rotulo="Notas fiscais"
        titulo="Notas fiscais (NFS-e)"
        descricao="Lance os pedidos das clínicas (WhatsApp ou planilha), deixe prontos e emita no Portal Nacional em lote."
        acao={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => navigate("/notas-fiscais/nova")} className={classeAcaoHero}>
              <ChipIconeAcao /> Nova nota
            </button>
            <button type="button" onClick={() => navigate("/notas-fiscais/planilha")} className={classeAcaoHero}>
              <FileSpreadsheet className="size-4" aria-hidden /> Importar planilha
            </button>
            {podeConfigurar && (
              <button type="button" onClick={() => navigate("/notas-fiscais/clinicas")} className={classeAcaoHero}>
                Clínicas
              </button>
            )}
          </div>
        }
        numeros={[
          { valor: r?.pronta, rotulo: "Prontas para emitir", tom: "marca" },
          { valor: r?.emitida, rotulo: "Emitidas" },
          { valor: r?.recusada, rotulo: "Recusadas" },
          { valor: r ? formatarMoeda(r.valorEmitidoMes) : undefined, rotulo: "Emitido este mês" },
        ]}
      />
      <AbasContagem rotulo="Situação" valor={aba} onChange={setAba} abas={[
        { id: "todas", label: "Todas", total: r?.total },
        { id: "rascunho", label: "Rascunhos", total: r?.rascunho },
        { id: "pronta", label: "Prontas", total: r?.pronta },
        { id: "emitida", label: "Emitidas", total: r?.emitida },
        { id: "recusada", label: "Recusadas", total: r?.recusada },
      ]} />
      <div className="card overflow-hidden">
        <BarraTabela tabela={tabela} colunas={colunas} placeholder="Pesquisar paciente, CPF ou número da nota…" className="border-b border-borda p-4">
          <Seletor className="sm:w-80" rotulo="Clínica" valor={clinica} onChange={trocarClinica} opcoes={clinicas.dados ?? []} opcaoVazia="Todas as clínicas" />
        </BarraTabela>
        <TabelaDados
          tabela={tabela}
          colunas={colunas}
          chaveLinha={chave}
          acoes={controle}
          onLinha={abrir}
          vazio="Nenhuma nota por aqui. Clique em Nova nota ou importe a planilha."
          renderCelular={(n) => (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium">{n.tomador.nome}</div>
                <div className="text-xs text-foreground-muted">{formatarData(n.dataServico)} · {formatarMoeda(n.valor)}{n.numeroNfse ? ` · nº ${n.numeroNfse}` : ""}</div>
              </div>
              <BadgeSituacaoNota status={n.status} />
            </div>
          )}
        />
      </div>
    </div>
  );
}
