import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, Ban, ClipboardPaste, Download, FileCode, RefreshCw } from "lucide-react";
import { api } from "@/api/client";
import type { EmitenteNfse, NotaNfse, OpcaoApi, ResultadoEmissaoNfse, ResultadoEmMassa, TomadorNfse } from "@/api/types";
import { BadgeAmbiente, BadgeSituacaoNota, baixarNota, CampoCep, type FormatoNota } from "@/components/notas-fiscais/comum";
import { CancelarNota } from "@/components/notas-fiscais/cancelar-nota";
import { PreviaNota } from "@/components/notas-fiscais/previa-nota";
import { Button } from "@/components/ui/button";
import { CampoMascara } from "@/components/ui/campo-mascara";
import { CampoMoeda } from "@/components/ui/campo-moeda";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmar } from "@/components/ui/confirmar";
import { MolduraFormulario, TelaDoRegistro } from "@/components/ui/moldura-formulario";
import { SecaoFormulario } from "@/components/ui/secao-formulario";
import { Seletor } from "@/components/ui/seletor";
import { useAcao } from "@/hooks/useAcao";
import { useDadosApi } from "@/hooks/useDadosApi";
import { usePermissao } from "@/hooks/usePermissao";
import { useVoltar } from "@/hooks/useVoltar";
import { formatarData, formatarMoeda } from "@/lib/format";
import { cpfValido, formatarCep, formatarCnpj, formatarCpf, somenteDigitos } from "@/lib/mascaras";
import { acharMedico, AVISO_CANCELADA, lerPedidoWhatsApp, matrizColada, montarDescricao, pacienteDaObservacao } from "@/lib/nfse";
import { fichasDaMatriz } from "@/lib/importacao/fichas-notas";
import { mensagemErro } from "@/lib/erros";
import { toast } from "@/lib/toast";

/** /notas-fiscais/nova e /notas-fiscais/:id */
export default function NotaFiscalPage() {
  const { id } = useParams();
  const voltar = useVoltar("/notas-fiscais");
  if (!id) return <FormularioNota onFechar={voltar} />;
  return (
    <TelaDoRegistro<NotaNfse> caminho={`/nfse/notas/${id}`} mensagemFalha="Não foi possível carregar a nota.">
      {(nota) => (["enviando", "emitida", "cancelada"].includes(nota.status) ? <NotaEnviada nota={nota} onFechar={voltar} /> : <FormularioNota nota={nota} onFechar={voltar} />)}
    </TelaDoRegistro>
  );
}

const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

function FormularioNota({ nota, onFechar }: { nota?: NotaNfse; onFechar: () => void }) {
  const navigate = useNavigate();
  const opcoes = useDadosApi<OpcaoApi[]>("/nfse/emitentes/opcoes", "Não foi possível carregar as clínicas.");
  const [emitenteId, setEmitenteId] = useState(nota?.emitenteId ?? "");
  const emitente = useDadosApi<EmitenteNfse>(emitenteId ? `/nfse/emitentes/${emitenteId}` : null).dados;
  const t = nota?.tomador;
  const [cpf, setCpf] = useState(t ? (t.documento.length === 11 ? formatarCpf(t.documento) : formatarCnpj(t.documento)) : "");
  const [nome, setNome] = useState(t?.nome ?? "");
  const [email, setEmail] = useState(t?.email ?? "");
  const [cep, setCep] = useState(t?.cep ? formatarCep(t.cep) : "");
  const [logradouro, setLogradouro] = useState(t?.logradouro ?? "");
  const [numero, setNumero] = useState(t?.numero ?? "");
  const [complemento, setComplemento] = useState(t?.complemento ?? "");
  const [bairro, setBairro] = useState(t?.bairro ?? "");
  const [municipio, setMunicipio] = useState(t?.municipio ?? "");
  const [uf, setUf] = useState(t?.uf ?? "");
  const [codigoMunicipio, setCodigoMunicipio] = useState(t?.codigoMunicipio ?? "");
  const [dataServico, setDataServico] = useState(nota?.dataServico ?? "");
  const [valor, setValor] = useState(nota?.valor ?? 0);
  const [medico, setMedico] = useState("");
  const [crm, setCrm] = useState("");
  // Paciente quando não é quem paga, e local: só entram na descrição (se o modelo da clínica usar).
  const [atendido, setAtendido] = useState(() => pacienteDaObservacao(nota?.observacao ?? ""));
  const [descricao, setDescricao] = useState(nota?.descricao ?? "");
  // Nota nova: a descrição acompanha médico/CRM/data até a pessoa editá-la à mão.
  const [descricaoAutomatica, setDescricaoAutomatica] = useState(!nota);
  const [observacao, setObservacao] = useState(nota?.observacao ?? "");
  const [origem, setOrigem] = useState<NotaNfse["origem"]>(nota?.origem ?? "manual");
  const [colado, setColado] = useState("");
  const { pendente, erro, executar } = useAcao("Não foi possível salvar a nota.");
  const acaoEnvio = useRef<"rascunho" | "pronta" | "emitir">("rascunho");

  // Uma clínica só: já vem escolhida.
  useEffect(() => {
    if (!emitenteId && opcoes.dados?.length === 1) setEmitenteId(opcoes.dados[0].valor);
  }, [emitenteId, opcoes.dados]);

  // Médico e CRM padrão da clínica (nota nova). Ao trocar de clínica, o padrão da anterior sai; o que foi digitado fica.
  const padraoAplicado = useRef({ medico: "", crm: "" });
  useEffect(() => {
    if (!emitente || nota) return;
    const anterior = padraoAplicado.current;
    const novo = { medico: emitente.medicoPadrao ?? "", crm: emitente.crmPadrao ?? "" };
    padraoAplicado.current = novo;
    setMedico((m) => (!m || m === anterior.medico ? novo.medico : m));
    setCrm((c) => (!c || c === anterior.crm ? novo.crm : c));
  }, [emitente, nota]);

  useEffect(() => {
    if (descricaoAutomatica && emitente) setDescricao(montarDescricao(emitente.descricaoModelo, {
      medico, crm, data: dataServico, local: atendido.local,
      paciente: atendido.paciente || nome, cpfPaciente: somenteDigitos(atendido.paciente ? atendido.cpfPaciente : cpf),
    }));
  }, [descricaoAutomatica, emitente, medico, crm, dataServico, atendido, nome, cpf]);

  /** "DRA LENORA" vira o nome completo e o CRM da lista de médicos da clínica. */
  function completarMedico(curto: string) {
    const m = acharMedico(emitente?.medicos ?? null, curto);
    if (m) {
      setMedico(m.nome);
      if (m.crm) setCrm(m.crm);
    }
    return !!m;
  }

  function preencherEndereco(tm: Pick<TomadorNfse, "cep" | "logradouro" | "numero" | "complemento" | "bairro" | "municipio" | "uf" | "codigoMunicipio">) {
    setCep(tm.cep ? formatarCep(tm.cep) : "");
    setLogradouro(tm.logradouro ?? "");
    setNumero(tm.numero ?? "");
    setComplemento(tm.complemento ?? "");
    setBairro(tm.bairro ?? "");
    setMunicipio(tm.municipio ?? "");
    setUf(tm.uf ?? "");
    setCodigoMunicipio(tm.codigoMunicipio ?? "");
  }

  /** CPF completo: se a clínica já atendeu essa pessoa, completa nome, e-mail e endereço. */
  async function aoMudarCpf(v: string) {
    setCpf(v);
    const d = somenteDigitos(v);
    if (d.length !== 11 || !cpfValido(d) || !emitenteId) return;
    const tm = await api.get<TomadorNfse | null>(`/nfse/tomadores/busca?emitente=${emitenteId}&documento=${d}`).catch(() => null);
    if (!tm) return;
    setNome((n) => n || tm.nome);
    setEmail((e) => e || tm.email || "");
    if (!somenteDigitos(cep)) preencherEndereco(tm);
    toast.info("Paciente já atendido", { description: "Nome e endereço preenchidos da última nota." });
  }

  async function colarPedido() {
    if (fichasDaMatriz(matrizColada(colado)).length > 1)
      return toast.warning("Tem mais de uma nota no texto", { description: "Use Notas fiscais > Importar planilha e cole lá: cada ficha vira uma nota." });
    const { pedido: p, reconhecidos } = lerPedidoWhatsApp(colado);
    if (!reconhecidos) return toast.warning("Não reconheci o pedido", { description: "Use o modelo: uma informação por linha, como \"Valor: 350,00\"." });
    if (p.data) setDataServico(p.data);
    if (p.valor) setValor(p.valor);
    if (p.nome) setNome(p.nome);
    if (p.email) setEmail(p.email);
    setAtendido({ paciente: p.paciente, cpfPaciente: p.cpfPaciente, local: p.local });
    if (p.medico && !completarMedico(p.medico)) {
      setMedico(p.medico);
      // Outro médico: o CRM padrão não vale para ele.
      if (emitente?.medicoPadrao && !p.medico.toLowerCase().includes(emitente.medicoPadrao.toLowerCase().replace(/^dra?\.?\s*/, ""))) setCrm("");
    }
    if (p.observacao) setObservacao(p.observacao);
    if (p.numero) setNumero(p.numero);
    if (p.complemento) setComplemento(p.complemento);
    if (p.cep) setCep(formatarCep(p.cep));
    setOrigem("whatsapp");
    setColado("");
    if (p.cpf) await aoMudarCpf(p.cpf.length === 11 ? formatarCpf(p.cpf) : p.cpf);
    toast.success(`${reconhecidos} informações preenchidas`, { description: "Confira antes de salvar." });
  }

  async function salvar(ev: FormEvent) {
    ev.preventDefault();
    const acao = acaoEnvio.current;
    await executar(async () => {
      if (!emitenteId) throw new Error("Escolha a clínica.");
      if (!cpfValido(somenteDigitos(cpf))) throw new Error("CPF de quem paga inválido.");
      if (!dataServico) throw new Error("Informe a data da consulta.");
      if (!(valor > 0)) throw new Error("Informe o valor.");
      const corpo = {
        emitenteId,
        tomador: { documento: cpf, nome, email, cep, logradouro, numero, complemento, bairro, codigoMunicipio, municipio, uf },
        dataServico, valor, descricao, observacao, origem, status: acao === "rascunho" ? "rascunho" : "pronta",
      };
      const salva = nota ? await api.patch<NotaNfse>(`/nfse/notas/${nota.id}`, corpo) : await api.post<NotaNfse>("/nfse/notas", corpo);
      if (acao !== "emitir") {
        toast.success(acao === "pronta" ? "Nota pronta para emitir" : "Rascunho salvo", { description: `${salva.tomador.nome} · ${formatarMoeda(salva.valor)}` });
        return onFechar();
      }
      // A nota já está salva: aconteça o que acontecer no envio, a tela passa a ser a dela (sem criar outra no 2º clique).
      try {
        const { resultados } = await api.post<ResultadoEmissaoNfse>("/nfse/notas/emitir", { ids: [salva.id] });
        const r = resultados[0];
        if (r?.status === "emitida") toast.success(`NFS-e ${r.numero ?? ""} emitida`, { description: salva.tomador.nome });
        else toast.error("O portal recusou a nota", { description: r?.mensagem ?? "Veja o motivo na nota." });
      } catch (e) {
        toast.error("A nota foi salva, mas o envio falhou", { description: mensagemErro(e, "Tente emitir de novo pela lista.") });
      }
      if (nota) onFechar();
      else navigate(`/notas-fiscais/${salva.id}`, { replace: true });
    });
  }

  const recusada = nota?.status === "recusada";
  const enderecoIncompleto = !!somenteDigitos(cep) && !codigoMunicipio;

  return (
    <MolduraFormulario
      rotulo="Notas fiscais"
      titulo={nota ? `Nota de ${nota.tomador.nome}` : "Nova nota fiscal"}
      descricao={nota ? `Criada em ${formatarData(nota.criadoEm)}.` : "Cole o pedido do WhatsApp ou preencha. Salve como rascunho, deixe pronta ou emita na hora."}
      largura="lg"
      onFechar={onFechar}
      onSubmit={salvar}
      erro={erro}
      footer={
        <>
          <Button type="button" variant="ghost" className="flex-1" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" variant="secondary" className="flex-1" disabled={pendente} onClick={() => (acaoEnvio.current = "rascunho")}>Salvar rascunho</Button>
          <Button type="submit" variant="secondary" className="flex-1" disabled={pendente} onClick={() => (acaoEnvio.current = "pronta")}>Deixar pronta</Button>
          <Button type="submit" variant="accent" className="flex-1" disabled={pendente} onClick={() => (acaoEnvio.current = "emitir")}>
            {pendente ? "Aguarde..." : recusada ? "Corrigir e emitir" : "Emitir agora"}
          </Button>
        </>
      }
    >
      {recusada && nota.erros?.length ? (
        <div role="alert" className="rounded-2xl border border-[var(--danger)]/20 bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]">
          <div className="flex items-center gap-2 font-medium"><AlertCircle className="size-4" aria-hidden /> O portal recusou esta nota</div>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-6">
            {nota.erros.map((e, i) => <li key={i}>{[e.codigo, e.descricao, e.complemento].filter(Boolean).join(" — ")}</li>)}
          </ul>
          <p className="mt-1.5 text-xs opacity-90">Corrija o que for preciso e emita de novo.</p>
        </div>
      ) : null}

      <SecaoFormulario titulo="Clínica">
        <div>
          <Label htmlFor="nf-clinica">Clínica que emite</Label>
          <Seletor
            id="nf-clinica"
            rotulo="Clínica que emite"
            valor={emitenteId}
            onChange={setEmitenteId}
            desabilitado={!!nota}
            obrigatorio
            placeholder={opcoes.dados?.length === 0 ? "Cadastre uma clínica em Clínicas emitentes" : "Selecione..."}
            opcoes={opcoes.dados ?? []}
          />
          {emitente && <div className="mt-1.5"><BadgeAmbiente ambiente={emitente.ambiente} /></div>}
          {emitente && !emitente.certificado && <p className="mt-1 text-xs text-[var(--aviso)]">Esta clínica ainda não tem certificado: dá para salvar, mas não emitir.</p>}
        </div>
      </SecaoFormulario>

      {!nota && (
        <SecaoFormulario titulo="Pedido do WhatsApp" descricao="Cole a mensagem do modelo e clique em Preencher.">
          <Textarea
            aria-label="Mensagem do pedido"
            rows={5}
            placeholder={"Data da consulta: 18/12/2026\nValor: 350,00\nNome de quem paga: ...\nCPF de quem paga: ...\nCEP: ...\nNúmero e complemento: ..."}
            value={colado}
            onChange={(v) => setColado(v.target.value)}
          />
          <div>
            <Button type="button" variant="secondary" onClick={colarPedido} disabled={!colado.trim()}>
              <ClipboardPaste className="size-4" aria-hidden /> Preencher
            </Button>
          </div>
        </SecaoFormulario>
      )}

      <SecaoFormulario titulo="Quem paga" descricao="Paciente ou responsável (tomador da nota).">
        <div className="grid gap-3 @2xl:grid-cols-[12rem_minmax(0,1fr)]">
          <div>
            <Label htmlFor="nf-cpf">CPF</Label>
            <CampoMascara id="nf-cpf" tipo="cpf" obrigatorio rotulo="o CPF" valor={cpf} onChange={aoMudarCpf} />
          </div>
          <div>
            <Label htmlFor="nf-nome">Nome completo</Label>
            <Input id="nf-nome" required minLength={2} maxLength={300} value={nome} onChange={(v) => setNome(v.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_10rem_8rem]">
          <div>
            <Label htmlFor="nf-email">E-mail (opcional)</Label>
            <CampoMascara id="nf-email" tipo="email" rotulo="o e-mail" valor={email} onChange={setEmail} />
          </div>
          <CampoCep id="nf-cep" valor={cep} onChange={(v) => { setCep(v); if (!somenteDigitos(v)) setCodigoMunicipio(""); }} onEndereco={(d) => { setLogradouro(d.logradouro); setBairro(d.bairro); setMunicipio(d.municipio); setUf(d.uf); setCodigoMunicipio(d.codigoMunicipio); }} />
          <div>
            <Label htmlFor="nf-num">Número</Label>
            <Input id="nf-num" maxLength={20} value={numero} onChange={(v) => setNumero(v.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <Label htmlFor="nf-rua">Rua</Label>
            <Input id="nf-rua" maxLength={200} value={logradouro} onChange={(v) => setLogradouro(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="nf-compl">Complemento</Label>
            <Input id="nf-compl" maxLength={100} value={complemento} onChange={(v) => setComplemento(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="nf-bairro">Bairro</Label>
            <Input id="nf-bairro" maxLength={100} value={bairro} onChange={(v) => setBairro(v.target.value)} />
          </div>
        </div>
        {municipio && <p className="text-xs text-foreground-muted">{municipio}/{uf}</p>}
        {enderecoIncompleto && <p className="text-xs text-[var(--aviso)]">Sem o município do CEP, a nota sai sem o endereço de quem paga (é permitido para CPF).</p>}
      </SecaoFormulario>

      <SecaoFormulario titulo="Serviço">
        <div className="grid gap-3 @2xl:grid-cols-[12rem_12rem]">
          <div>
            <Label htmlFor="nf-data">Data da consulta</Label>
            <Input id="nf-data" type="date" required max={hoje()} value={dataServico} onChange={(v) => setDataServico(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="nf-valor">Valor</Label>
            <CampoMoeda id="nf-valor" valor={valor} onChange={setValor} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_12rem]">
          <div>
            <Label htmlFor="nf-medico">Médico(a)</Label>
            <Input id="nf-medico" maxLength={200} value={medico} onChange={(v) => setMedico(v.target.value)} onBlur={() => completarMedico(medico)} />
          </div>
          <div>
            <Label htmlFor="nf-crm">CRM</Label>
            <Input id="nf-crm" maxLength={30} value={crm} onChange={(v) => setCrm(v.target.value)} />
          </div>
        </div>
        {/\{(local|paciente|cpf_paciente)\}/i.test(emitente?.descricaoModelo ?? "") && (
          <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_12rem_12rem]">
            <div>
              <Label htmlFor="nf-paciente">Paciente (se não for quem paga)</Label>
              <Input id="nf-paciente" maxLength={200} placeholder={nome} value={atendido.paciente} onChange={(v) => setAtendido({ ...atendido, paciente: v.target.value })} />
            </div>
            <div>
              <Label htmlFor="nf-cpf-paciente">CPF do paciente</Label>
              <CampoMascara id="nf-cpf-paciente" tipo="cpf" rotulo="o CPF do paciente" valor={formatarCpf(atendido.cpfPaciente)} onChange={(v) => setAtendido({ ...atendido, cpfPaciente: somenteDigitos(v) })} />
            </div>
            <div>
              <Label htmlFor="nf-local">Local</Label>
              <Input id="nf-local" maxLength={60} placeholder="Ambulatorial" value={atendido.local} onChange={(v) => setAtendido({ ...atendido, local: v.target.value })} />
            </div>
          </div>
        )}
        <div>
          <div className="flex items-end justify-between gap-2">
            <Label htmlFor="nf-desc">Descrição do serviço</Label>
            {!descricaoAutomatica && emitente && (
              <button type="button" onClick={() => setDescricaoAutomatica(true)} className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-azul-700 hover:underline">
                <RefreshCw className="size-3" aria-hidden /> Gerar pelo modelo
              </button>
            )}
          </div>
          <Textarea id="nf-desc" required rows={3} maxLength={2000} value={descricao} onChange={(v) => { setDescricao(v.target.value); setDescricaoAutomatica(false); }} />
        </div>
        <div>
          <Label htmlFor="nf-obs">Observação interna (não vai na nota)</Label>
          <Input id="nf-obs" maxLength={1000} value={observacao} onChange={(v) => setObservacao(v.target.value)} />
        </div>
      </SecaoFormulario>

      {emitente && (
        <PreviaNota
          emitente={emitente}
          tomador={{ documento: somenteDigitos(cpf), nome, email, cep, logradouro, numero, complemento, bairro, municipio, uf }}
          enderecoVai={!!(codigoMunicipio && somenteDigitos(cep).length === 8 && logradouro.trim() && numero.trim() && bairro.trim())}
          dataServico={dataServico}
          valor={valor}
          descricao={descricao}
        />
      )}
    </MolduraFormulario>
  );
}

/** Nota já enviada ao portal: só leitura, com o PDF. */
function NotaEnviada({ nota, onFechar }: { nota: NotaNfse; onFechar: () => void }) {
  const [baixando, setBaixando] = useState<FormatoNota | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const podeEmitir = usePermissao("notas_fiscais.emitir");
  const { pendente, erro, executar } = useAcao("Não foi possível marcar a nota como cancelada.");
  async function marcarCancelada() {
    if (!(await confirmar({ titulo: "Marcar a nota como cancelada?", descricao: AVISO_CANCELADA, acao: "Marcar como cancelada" }))) return;
    await executar(async () => {
      const r = await api.post<ResultadoEmMassa>("/nfse/notas/em-massa", { acao: "cancelada", ids: [nota.id] });
      if (r.falhas.length) throw new Error(r.falhas[0].erro);
      toast.success("Nota marcada como cancelada", { description: nota.tomador.nome });
      onFechar();
    });
  }
  async function baixar(formato: FormatoNota) {
    setBaixando(formato);
    try {
      await baixarNota(nota, formato);
    } catch (e) {
      toast.error(`Não foi possível baixar o ${formato.toUpperCase()}`, { description: mensagemErro(e, "Tente de novo em instantes.") });
    } finally {
      setBaixando(null);
    }
  }
  const linha = (rotulo: string, valor: ReactNode) => (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
      <dt className="w-44 shrink-0 text-sm text-foreground-muted">{rotulo}</dt>
      <dd className="min-w-0 break-words text-sm">{valor || "—"}</dd>
    </div>
  );
  const t = nota.tomador;
  return (
    <MolduraFormulario
      rotulo="Notas fiscais"
      titulo={nota.numeroNfse ? `NFS-e nº ${nota.numeroNfse}` : `Nota de ${t.nome}`}
      descricao={nota.status === "enviando" ? "A nota está sendo enviada ao portal. Atualize em instantes." : undefined}
      erro={erro}
      onFechar={onFechar}
      footer={
        <>
          <Button type="button" variant="secondary" className="flex-1" onClick={onFechar}>Voltar</Button>
          {nota.status === "emitida" && podeEmitir && (
            <Button type="button" variant="danger" className="flex-1" onClick={() => setCancelando(true)} disabled={pendente}>
              <Ban className="size-4" aria-hidden /> Cancelar nota
            </Button>
          )}
          {(nota.status === "emitida" || nota.status === "cancelada") && (
            <>
              <Button type="button" variant="secondary" className="flex-1" onClick={() => baixar("xml")} disabled={!!baixando}>
                <FileCode className="size-4" aria-hidden /> {baixando === "xml" ? "Baixando..." : "Baixar XML"}
              </Button>
              <Button type="button" variant="accent" className="flex-1" onClick={() => baixar("pdf")} disabled={!!baixando}>
                <Download className="size-4" aria-hidden /> {baixando === "pdf" ? "Baixando..." : "Baixar PDF"}
              </Button>
            </>
          )}
        </>
      }
    >
      <SecaoFormulario titulo="Nota">
        <dl className="divide-y divide-borda">
          {linha("Situação", <span className="inline-flex flex-wrap gap-2"><BadgeSituacaoNota status={nota.status} /><BadgeAmbiente ambiente={nota.ambiente} /></span>)}
          {linha("Clínica", nota.emitente ? `${nota.emitente.nomeFantasia || nota.emitente.razaoSocial} · ${formatarCnpj(nota.emitente.cnpj)}` : null)}
          {linha("Emitida em", nota.emitidaEm ? new Date(nota.emitidaEm).toLocaleString("pt-BR") : null)}
          {linha("Chave de acesso", nota.chaveAcesso && <span className="font-mono text-xs">{nota.chaveAcesso}</span>)}
          {linha("Número da DPS", nota.numeroDps)}
        </dl>
        {nota.status === "emitida" && podeEmitir && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-muted">
            Já cancelou no Portal Nacional?
            <Button type="button" variant="secondary" onClick={marcarCancelada} disabled={pendente}>{pendente ? "Marcando..." : "Marcar como cancelada"}</Button>
          </div>
        )}
        {cancelando && <CancelarNota nota={nota} onFechar={() => setCancelando(false)} onCancelada={onFechar} />}
      </SecaoFormulario>
      <SecaoFormulario titulo="Serviço">
        <dl className="divide-y divide-borda">
          {linha("Quem paga", `${t.nome} · ${t.documento.length === 11 ? formatarCpf(t.documento) : formatarCnpj(t.documento)}`)}
          {linha("Data da consulta", formatarData(nota.dataServico))}
          {linha("Valor", formatarMoeda(nota.valor))}
          {linha("Descrição", nota.descricao)}
          {linha("Observação interna", nota.observacao)}
        </dl>
      </SecaoFormulario>
    </MolduraFormulario>
  );
}
