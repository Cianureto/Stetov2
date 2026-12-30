import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, FileText, PlugZap, ShieldCheck, Upload, XCircle } from "lucide-react";
import { api } from "@/api/client";
import type { EmitenteNfse, ErroPortalNfse } from "@/api/types";
import { CampoCep } from "@/components/notas-fiscais/comum";
import { Button } from "@/components/ui/button";
import { CampoMascara } from "@/components/ui/campo-mascara";
import { Input, Textarea } from "@/components/ui/input";
import { InputSenha } from "@/components/ui/input-senha";
import { Label } from "@/components/ui/label";
import { MolduraFormulario, TelaDoRegistro } from "@/components/ui/moldura-formulario";
import { SecaoFormulario } from "@/components/ui/secao-formulario";
import { Segmentos } from "@/components/ui/segmentos";
import { Seletor } from "@/components/ui/seletor";
import { useAcao } from "@/hooks/useAcao";
import { useVoltar } from "@/hooks/useVoltar";
import { formatarData, lerNumeroBR, percentualParaCampo } from "@/lib/format";
import { lerComprovanteClinica, tributacaoSugerida } from "@/lib/importacao/comprovante-clinica";
import { textoDoPdf } from "@/lib/importacao/pdf";
import { buscarCep, OPCOES_APURACAO, OPCOES_IBS_CBS, OPCOES_REGIME_ESPECIAL, OPCOES_SIMPLES, PADRAO_IBS_SAUDE } from "@/lib/nfse";
import { formatarCep, formatarCnpj, validarCampos } from "@/lib/mascaras";
import { toast } from "@/lib/toast";

// Só exemplo no campo vazio: cada clínica informa o próprio texto (nem toda clínica é médica).
const EXEMPLO_MODELO = "Ex.: REFERENTE A CONSULTA MEDICA PRESTADA POR {medico} / CRM: {crm} DATA DA CONSULTA: {data}";

/** /notas-fiscais/clinicas/nova e /notas-fiscais/clinicas/:id */
export default function EmitentePage() {
  const { id } = useParams();
  const voltar = useVoltar("/notas-fiscais/clinicas");
  if (!id) return <FormularioEmitente onFechar={voltar} />;
  return (
    <TelaDoRegistro<EmitenteNfse> caminho={`/nfse/emitentes/${id}`} mensagemFalha="Não foi possível carregar a clínica.">
      {(emitente) => <FormularioEmitente emitente={emitente} onFechar={voltar} />}
    </TelaDoRegistro>
  );
}

function FormularioEmitente({ emitente: inicial, onFechar }: { emitente?: EmitenteNfse; onFechar: () => void }) {
  const navigate = useNavigate();
  const [emitente, setEmitente] = useState(inicial);
  const e = emitente;
  const [cnpj, setCnpj] = useState(e ? formatarCnpj(e.cnpj) : "");
  const [razaoSocial, setRazaoSocial] = useState(e?.razaoSocial ?? "");
  const [nomeFantasia, setNomeFantasia] = useState(e?.nomeFantasia ?? "");
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState(e?.inscricaoMunicipal ?? "");
  const [email, setEmail] = useState(e?.email ?? "");
  const [telefone, setTelefone] = useState(e?.telefone ?? "");
  const [cep, setCep] = useState(e?.cep ? formatarCep(e.cep) : "");
  const [logradouro, setLogradouro] = useState(e?.logradouro ?? "");
  const [numero, setNumero] = useState(e?.numero ?? "");
  const [complemento, setComplemento] = useState(e?.complemento ?? "");
  const [bairro, setBairro] = useState(e?.bairro ?? "");
  const [municipio, setMunicipio] = useState(e?.municipio ?? "");
  const [uf, setUf] = useState(e?.uf ?? "");
  const [codigoMunicipio, setCodigoMunicipio] = useState(e?.codigoMunicipio ?? "");
  const [opSimples, setOpSimples] = useState(String(e?.opSimples ?? 3));
  const [regimeApuracaoSn, setRegimeApuracaoSn] = useState(String(e?.regimeApuracaoSn ?? 1));
  const [regimeEspecial, setRegimeEspecial] = useState(String(e?.regimeEspecial ?? 0));
  const [codigoTributacaoNacional, setCodigoTributacaoNacional] = useState(e?.codigoTributacaoNacional ?? "040301");
  const [codigoTributacaoMunicipal, setCodigoTributacaoMunicipal] = useState(e?.codigoTributacaoMunicipal ?? "");
  const [codigoNbs, setCodigoNbs] = useState(e?.codigoNbs ?? "123011900");
  const [aliquota, setAliquota] = useState(e?.aliquotaSimples != null ? percentualParaCampo(e.aliquotaSimples) : "");
  const campoPct = (v: number | null | undefined) => (v != null ? percentualParaCampo(v) : "");
  const [classificacaoIbsCbs, setClassificacaoIbsCbs] = useState(e?.classificacaoIbsCbs ?? "");
  const [indicadorOperacao, setIndicadorOperacao] = useState(e?.indicadorOperacao ?? "");
  // "Outro" fica escolhido enquanto a pessoa digita, mesmo que os códigos coincidam com um padrão.
  const [outroIbsCbs, setOutroIbsCbs] = useState(false);
  const ehSaude = classificacaoIbsCbs === PADRAO_IBS_SAUDE.classificacao && indicadorOperacao === PADRAO_IBS_SAUDE.indicador;
  const padraoIbsCbs = outroIbsCbs ? "outro" : ehSaude ? "saude" : classificacaoIbsCbs || indicadorOperacao ? "outro" : opSimples === "1" ? "" : "nenhum";
  function escolherIbsCbs(v: string) {
    setOutroIbsCbs(v === "outro");
    if (v === "outro") return;
    setClassificacaoIbsCbs(v === "saude" ? PADRAO_IBS_SAUDE.classificacao : "");
    setIndicadorOperacao(v === "saude" ? PADRAO_IBS_SAUDE.indicador : "");
  }
  const [tribFederal, setTribFederal] = useState(campoPct(e?.tribFederal));
  const [tribEstadual, setTribEstadual] = useState(campoPct(e?.tribEstadual ?? (e ? null : 0)));
  const [tribMunicipal, setTribMunicipal] = useState(campoPct(e?.tribMunicipal));
  const [descricaoModelo, setDescricaoModelo] = useState(e?.descricaoModelo ?? "");
  const [medicoPadrao, setMedicoPadrao] = useState(e?.medicoPadrao ?? "");
  const [crmPadrao, setCrmPadrao] = useState(e?.crmPadrao ?? "");
  const [medicos, setMedicos] = useState(e?.medicos ?? "");
  const [ambiente, setAmbiente] = useState<EmitenteNfse["ambiente"]>(e?.ambiente ?? "homologacao");
  const [serieDps, setSerieDps] = useState(String(e?.serieDps ?? 1));
  const [status, setStatus] = useState<EmitenteNfse["status"]>(e?.status ?? "ativo");
  const { pendente, erro, executar } = useAcao("Não foi possível salvar a clínica.");
  const comprovante = useRef<HTMLInputElement>(null);
  const leitura = useAcao("Não foi possível ler o PDF.");

  /** Preenche o formulário pelo comprovante de inscrição da prefeitura (ou cartão CNPJ) em PDF. */
  function preencherPeloPdf(arquivo?: File) {
    if (!arquivo) return;
    void leitura.executar(async () => {
      const d = lerComprovanteClinica(await textoDoPdf(arquivo));
      if (!d.cnpj && !d.razaoSocial) throw new Error("Não reconheci este PDF. Use o comprovante de inscrição da prefeitura ou o cartão CNPJ.");
      if (d.cnpj) setCnpj(formatarCnpj(d.cnpj));
      if (d.razaoSocial) setRazaoSocial(d.razaoSocial);
      if (d.nomeFantasia) setNomeFantasia(d.nomeFantasia);
      if (d.inscricaoMunicipal) setInscricaoMunicipal(d.inscricaoMunicipal);
      if (d.logradouro) setLogradouro(d.logradouro);
      if (d.numero) setNumero(d.numero);
      if (d.complemento) setComplemento(d.complemento);
      if (d.bairro) setBairro(d.bairro);
      if (d.municipio) setMunicipio(d.municipio);
      if (d.uf) setUf(d.uf);
      if (d.opSimples) setOpSimples(String(d.opSimples));
      const trib = tributacaoSugerida(d.atividade);
      if (trib) setCodigoTributacaoNacional(trib);
      if (d.cep) {
        setCep(formatarCep(d.cep));
        const end = await buscarCep(d.cep); // o PDF não traz o código IBGE do município
        if (end) { setCodigoMunicipio(end.codigoMunicipio); if (!d.municipio) setMunicipio(end.cidade); if (!d.uf) setUf(end.uf); }
      }
      toast.success("Dados preenchidos pelo comprovante", {
        description: "Confira e complete o que o PDF não traz: códigos de tributação, NBS e, fora do Simples, os tributos aproximados.",
      });
    });
    if (comprovante.current) comprovante.current.value = "";
  }

  async function salvar(ev: FormEvent) {
    ev.preventDefault();
    const problema = validarCampos([
      { tipo: "cnpj", valor: cnpj, rotulo: "CNPJ", obrigatorio: true },
      { tipo: "cep", valor: cep, rotulo: "CEP" },
      { tipo: "email", valor: email, rotulo: "E-mail" },
    ]);
    await executar(async () => {
      if (problema) throw new Error(problema);
      const aliq = aliquota.trim() ? lerNumeroBR(aliquota) : null;
      if (aliq !== null && Number.isNaN(aliq)) throw new Error("Alíquota do Simples inválida.");
      const pct = (v: string, nome: string) => {
        if (!v.trim()) return null;
        const n = lerNumeroBR(v);
        if (Number.isNaN(n)) throw new Error(`Tributos aproximados (${nome}) inválido.`);
        return n;
      };
      const tribFed = pct(tribFederal, "federal"), tribEst = pct(tribEstadual, "estadual"), tribMun = pct(tribMunicipal, "municipal");
      const corpo = {
        cnpj, razaoSocial, nomeFantasia, inscricaoMunicipal, email, telefone, cep, logradouro, numero, complemento, bairro, municipio, uf, codigoMunicipio,
        opSimples: Number(opSimples), regimeApuracaoSn: opSimples === "3" ? Number(regimeApuracaoSn) : null, regimeEspecial: Number(regimeEspecial),
        codigoTributacaoNacional, codigoTributacaoMunicipal, codigoNbs, classificacaoIbsCbs, indicadorOperacao, aliquotaSimples: aliq, tribFederal: tribFed, tribEstadual: tribEst, tribMunicipal: tribMun, descricaoModelo, medicoPadrao, crmPadrao, medicos,
        ambiente, serieDps: Number(serieDps), status,
      };
      const salvo = emitente ? await api.patch<EmitenteNfse>(`/nfse/emitentes/${emitente.id}`, corpo) : await api.post<EmitenteNfse>("/nfse/emitentes", corpo);
      toast.success(emitente ? "Clínica atualizada" : "Clínica cadastrada", { description: emitente ? salvo.razaoSocial : "Agora envie o certificado A1 dela." });
      if (emitente) onFechar();
      else navigate(`/notas-fiscais/clinicas/${salvo.id}`, { replace: true });
    });
  }

  return (
    <MolduraFormulario
      rotulo="Notas fiscais"
      titulo={emitente ? emitente.nomeFantasia || emitente.razaoSocial : "Nova clínica emitente"}
      descricao="Dados que vão em toda nota da clínica. Confira com uma nota já emitida no Emissor Nacional."
      largura="lg"
      onFechar={onFechar}
      onSubmit={salvar}
      erro={erro}
      footer={
        <>
          <Button type="button" variant="secondary" className="flex-1" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" variant="accent" className="flex-1" disabled={pendente}>
            {pendente ? "Salvando..." : emitente ? "Salvar alterações" : "Cadastrar clínica"}
          </Button>
        </>
      }
    >
      {!emitente && (
        <SecaoFormulario titulo="Preencher pelo comprovante" descricao="Envie o PDF do comprovante de inscrição da prefeitura (ou o cartão CNPJ): os campos abaixo se preenchem sozinhos.">
          <div>
            <input ref={comprovante} id="em-comprovante" type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(v) => preencherPeloPdf(v.target.files?.[0])} />
            <button type="button" onClick={() => comprovante.current?.click()} disabled={leitura.pendente} className="input flex items-center gap-2 text-left">
              <FileText className="size-4 shrink-0 text-foreground-muted" aria-hidden />
              <span className="truncate text-foreground-muted">{leitura.pendente ? "Lendo o PDF…" : "Escolher PDF do comprovante…"}</span>
            </button>
            {leitura.erro && <p className="mt-1 text-xs text-[var(--danger)]">{leitura.erro}</p>}
          </div>
        </SecaoFormulario>
      )}

      <SecaoFormulario titulo="Identificação">
        <div className="grid gap-3 @2xl:grid-cols-[14rem_minmax(0,1fr)]">
          <div>
            <Label htmlFor="em-cnpj">CNPJ</Label>
            <CampoMascara id="em-cnpj" tipo="cnpj" obrigatorio rotulo="o CNPJ" valor={cnpj} onChange={setCnpj} />
          </div>
          <div>
            <Label htmlFor="em-razao">Razão social</Label>
            <Input id="em-razao" required minLength={2} maxLength={200} value={razaoSocial} onChange={(v) => setRazaoSocial(v.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-3">
          <div>
            <Label htmlFor="em-fantasia">Nome fantasia (opcional)</Label>
            <Input id="em-fantasia" maxLength={200} value={nomeFantasia} onChange={(v) => setNomeFantasia(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-im">Inscrição municipal</Label>
            <Input id="em-im" maxLength={15} value={inscricaoMunicipal} onChange={(v) => setInscricaoMunicipal(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-status">Situação</Label>
            <Seletor id="em-status" rotulo="Situação" valor={status} onChange={(v) => setStatus(v as EmitenteNfse["status"])} opcoes={[{ valor: "ativo", rotulo: "Ativa" }, { valor: "inativo", rotulo: "Inativa" }]} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-2">
          <div>
            <Label htmlFor="em-email">E-mail (opcional)</Label>
            <CampoMascara id="em-email" tipo="email" rotulo="o e-mail" valor={email} onChange={setEmail} />
          </div>
          <div>
            <Label htmlFor="em-tel">Telefone (opcional)</Label>
            <CampoMascara id="em-tel" tipo="telefone" rotulo="o telefone" valor={telefone} onChange={setTelefone} />
          </div>
        </div>
      </SecaoFormulario>

      <SecaoFormulario titulo="Endereço" descricao="O CEP preenche o resto e o código IBGE do município.">
        <div className="grid gap-3 @2xl:grid-cols-[10rem_minmax(0,1fr)_8rem]">
          <CampoCep id="em-cep" valor={cep} onChange={setCep} onEndereco={(d) => { setLogradouro(d.logradouro); setBairro(d.bairro); setMunicipio(d.municipio); setUf(d.uf); setCodigoMunicipio(d.codigoMunicipio); }} />
          <div>
            <Label htmlFor="em-rua">Rua</Label>
            <Input id="em-rua" maxLength={200} value={logradouro} onChange={(v) => setLogradouro(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-num">Número</Label>
            <Input id="em-num" maxLength={20} value={numero} onChange={(v) => setNumero(v.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5rem_8rem]">
          <div>
            <Label htmlFor="em-compl">Complemento</Label>
            <Input id="em-compl" maxLength={100} value={complemento} onChange={(v) => setComplemento(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-bairro">Bairro</Label>
            <Input id="em-bairro" maxLength={100} value={bairro} onChange={(v) => setBairro(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-mun">Município</Label>
            <Input id="em-mun" required maxLength={100} value={municipio} onChange={(v) => setMunicipio(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-uf">UF</Label>
            <Input id="em-uf" required maxLength={2} value={uf} onChange={(v) => setUf(v.target.value.toUpperCase())} />
          </div>
          <div>
            <Label htmlFor="em-ibge">Código IBGE</Label>
            <Input id="em-ibge" required inputMode="numeric" pattern="\d{7}" title="7 dígitos" maxLength={7} value={codigoMunicipio} onChange={(v) => setCodigoMunicipio(v.target.value.replace(/\D/g, ""))} />
          </div>
        </div>
      </SecaoFormulario>

      <SecaoFormulario titulo="Tributação" descricao="Copie de uma nota já emitida pela clínica no Emissor Nacional.">
        <div className="grid gap-3 @2xl:grid-cols-3">
          <div>
            <Label htmlFor="em-sn">Regime</Label>
            <Seletor id="em-sn" rotulo="Regime" valor={opSimples} onChange={setOpSimples} opcoes={OPCOES_SIMPLES} />
          </div>
          {opSimples === "3" && (
            <div>
              <Label htmlFor="em-apur">Apuração dos tributos</Label>
              <Seletor id="em-apur" rotulo="Apuração dos tributos" valor={regimeApuracaoSn} onChange={setRegimeApuracaoSn} opcoes={OPCOES_APURACAO} />
            </div>
          )}
          <div>
            <Label htmlFor="em-reg">Regime especial</Label>
            <Seletor id="em-reg" rotulo="Regime especial" valor={regimeEspecial} onChange={setRegimeEspecial} opcoes={OPCOES_REGIME_ESPECIAL} />
          </div>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-4">
          <div>
            <Label htmlFor="em-ctn">Cód. tributação nacional</Label>
            <Input id="em-ctn" required inputMode="numeric" maxLength={8} placeholder="04.03.01" value={codigoTributacaoNacional} onChange={(v) => setCodigoTributacaoNacional(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-ctm">Cód. tributação municipal</Label>
            <Input id="em-ctm" inputMode="numeric" maxLength={3} placeholder="000" value={codigoTributacaoMunicipal} onChange={(v) => setCodigoTributacaoMunicipal(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-nbs">Código NBS</Label>
            <Input id="em-nbs" inputMode="numeric" maxLength={13} placeholder="1.2301.19.00" value={codigoNbs} onChange={(v) => setCodigoNbs(v.target.value)} />
          </div>
          {opSimples === "3" && (
            <div>
              <Label htmlFor="em-aliq">Alíquota do Simples (%)</Label>
              <Input id="em-aliq" inputMode="decimal" maxLength={6} placeholder="6,00" value={aliquota} onChange={(v) => setAliquota(v.target.value)} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <div className="grid gap-3 @2xl:grid-cols-3">
            <div>
              <Label htmlFor="em-ibs">Padrão de IBS/CBS</Label>
              <Seletor id="em-ibs" rotulo="Padrão de IBS/CBS" obrigatorio valor={padraoIbsCbs} onChange={escolherIbsCbs} opcoes={opSimples === "1" ? OPCOES_IBS_CBS.filter((o) => o.valor !== "nenhum") : OPCOES_IBS_CBS} />
            </div>
            {padraoIbsCbs === "outro" && (<>
            <div>
              <Label htmlFor="em-class">Classificação tributária (cClassTrib)</Label>
              <Input id="em-class" required inputMode="numeric" maxLength={6} placeholder="200029" value={classificacaoIbsCbs} onChange={(v) => setClassificacaoIbsCbs(v.target.value)} />
            </div>
            <div>
              <Label htmlFor="em-indop">Indicador da operação</Label>
              <Input id="em-indop" required inputMode="numeric" maxLength={6} placeholder="030101" value={indicadorOperacao} onChange={(v) => setIndicadorOperacao(v.target.value)} />
            </div>
            </>)}
          </div>
          <p className="text-sm text-foreground-muted">
            {padraoIbsCbs === "outro"
              ? 'Na nota já emitida, copie o número depois da barra em "CST / cClassTrib" e o "Indicador de Operação".'
              : padraoIbsCbs === "nenhum"
                ? "A nota sai sem o quadro de IBS/CBS."
                : `A nota sai com o quadro de IBS/CBS${opSimples === "2" ? "" : ' e, para pessoa física, com "PIS/COFINS/CSLL Não Retidos"'}.`}
          </p>
        </div>
        {opSimples === "1" && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Tributos aproximados que vão impressos na nota (Lei 12.741). Use os mesmos percentuais das notas que a clínica já emite no Emissor Nacional.
            </p>
            <div className="grid gap-3 @2xl:grid-cols-3">
              <div>
                <Label htmlFor="em-tfed">Tributos federais (%)</Label>
                <Input id="em-tfed" inputMode="decimal" maxLength={6} placeholder="13,45" value={tribFederal} onChange={(v) => setTribFederal(v.target.value)} />
              </div>
              <div>
                <Label htmlFor="em-test">Tributos estaduais (%)</Label>
                <Input id="em-test" inputMode="decimal" maxLength={6} placeholder="0,00" value={tribEstadual} onChange={(v) => setTribEstadual(v.target.value)} />
              </div>
              <div>
                <Label htmlFor="em-tmun">Tributos municipais (%)</Label>
                <Input id="em-tmun" inputMode="decimal" maxLength={6} placeholder="5,00" value={tribMunicipal} onChange={(v) => setTribMunicipal(v.target.value)} />
              </div>
            </div>
          </div>
        )}
      </SecaoFormulario>

      <SecaoFormulario titulo="Descrição das notas" descricao="O sistema troca {medico}, {crm}, {data}, {local}, {paciente} e {cpf_paciente} pelos dados de cada nota.">
        <div>
          <Label htmlFor="em-modelo">Modelo da descrição</Label>
          <Textarea id="em-modelo" required rows={3} maxLength={1000} placeholder={EXEMPLO_MODELO} value={descricaoModelo} onChange={(v) => setDescricaoModelo(v.target.value)} />
        </div>
        <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_12rem]">
          <div>
            <Label htmlFor="em-med">Médico(a) padrão (opcional)</Label>
            <Input id="em-med" maxLength={200} placeholder="DRA. NOME SOBRENOME" value={medicoPadrao} onChange={(v) => setMedicoPadrao(v.target.value)} />
          </div>
          <div>
            <Label htmlFor="em-crm">CRM padrão</Label>
            <Input id="em-crm" maxLength={30} value={crmPadrao} onChange={(v) => setCrmPadrao(v.target.value)} />
          </div>
        </div>
        <div>
          <Label htmlFor="em-medicos">Médicos da clínica (opcional, um por linha)</Label>
          <Textarea id="em-medicos" rows={4} maxLength={5000} placeholder={"Dra. Nome Completo, CRM 0000-CE\nDr. Outro Nome, CRM 0000-CE"} value={medicos} onChange={(v) => setMedicos(v.target.value)} />
          <p className="mt-1 text-xs text-foreground-muted">Se o pedido trouxer só "Dra. Nome", a nota sai com o nome completo e o CRM desta lista.</p>
        </div>
      </SecaoFormulario>

      <SecaoFormulario titulo="Emissão" descricao="Homologação é o ambiente de teste do portal: a nota não vale. Produção emite nota de verdade.">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <Label>Ambiente</Label>
            <div className="mt-1">
              <Segmentos
                opcoes={[{ id: "homologacao", label: "Homologação (teste)" }, { id: "producao", label: "Produção" }]}
                valor={ambiente}
                onChange={(v) => {
                  if (v === "producao" && !emitente?.certificado) return toast.warning("Envie o certificado e teste a emissão antes de passar para produção.");
                  setAmbiente(v);
                }}
              />
            </div>
          </div>
          <div className="w-32">
            <Label htmlFor="em-serie">Série da DPS</Label>
            <Input id="em-serie" inputMode="numeric" required maxLength={5} value={serieDps} onChange={(v) => setSerieDps(v.target.value.replace(/\D/g, ""))} />
          </div>
        </div>
        {ambiente === "producao" && inicial?.ambiente !== "producao" && (
          <p className="rounded-xl bg-[var(--aviso-soft)] px-4 py-3 text-sm text-[var(--aviso)]">
            Ao salvar, as próximas notas desta clínica serão emitidas de verdade no Portal Nacional.
          </p>
        )}
      </SecaoFormulario>

      {emitente ? (
        <SecaoCertificado emitente={emitente} onAtualizado={setEmitente} />
      ) : (
        <SecaoFormulario titulo="Certificado digital A1">
          <p className="text-sm text-foreground-secondary">Cadastre a clínica primeiro; depois desta tela você envia o certificado (.pfx).</p>
        </SecaoFormulario>
      )}
    </MolduraFormulario>
  );
}

const paraBase64 = (arquivo: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    r.readAsDataURL(arquivo);
  });

function SecaoCertificado({ emitente, onAtualizado }: { emitente: EmitenteNfse; onAtualizado: (e: EmitenteNfse) => void }) {
  const arquivo = useRef<HTMLInputElement>(null);
  const [nomeArquivo, setNomeArquivo] = useState("");
  const [senha, setSenha] = useState("");
  const envio = useAcao("Não foi possível enviar o certificado.");
  const teste = useAcao("Não foi possível testar a conexão.");
  const [resultado, setResultado] = useState<{ ok: boolean; mensagem: string; detalhe?: ErroPortalNfse[] } | null>(null);
  const cert = emitente.certificado;
  const venceu = !!cert?.validade && new Date(cert.validade).getTime() < Date.now();

  async function enviar() {
    await envio.executar(async () => {
      const f = arquivo.current?.files?.[0];
      if (!f) throw new Error("Escolha o arquivo do certificado (.pfx ou .p12).");
      if (f.size > 140_000) throw new Error("Arquivo grande demais para um certificado A1.");
      const r = await api.post<{ titular: string; validade: string }>(`/nfse/emitentes/${emitente.id}/certificado`, { pfxBase64: await paraBase64(f), senha });
      setSenha("");
      setNomeArquivo("");
      if (arquivo.current) arquivo.current.value = "";
      toast.success("Certificado guardado", { description: `Válido até ${formatarData(r.validade)}.` });
      onAtualizado(await api.get<EmitenteNfse>(`/nfse/emitentes/${emitente.id}`));
    });
  }

  async function testar() {
    setResultado(null);
    await teste.executar(async () => setResultado(await api.post(`/nfse/emitentes/${emitente.id}/testar`, {})));
  }

  return (
    <SecaoFormulario titulo="Certificado digital A1" descricao="O arquivo e a senha ficam guardados criptografados no servidor; ninguém consegue baixá-los de volta.">
      {cert ? (
        <div className={`flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${venceu ? "bg-[var(--danger-soft)] text-[var(--danger)]" : "bg-[var(--sucesso-soft)] text-[var(--sucesso)]"}`}>
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <div className="font-medium">{venceu ? "Certificado vencido" : "Certificado guardado"}</div>
            <div className="text-xs opacity-90">{cert.titular} · {venceu ? "venceu em" : "válido até"} {formatarData(cert.validade)} · enviado em {formatarData(cert.enviadoEm)}</div>
          </div>
        </div>
      ) : (
        <p className="text-sm text-foreground-secondary">Nenhum certificado enviado ainda. Peça o arquivo .pfx (A1) e a senha à clínica e envie aqui; não mande por WhatsApp.</p>
      )}

      <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_14rem_auto] @2xl:items-end">
        <div>
          <Label htmlFor="cert-arquivo">{cert ? "Trocar certificado (.pfx)" : "Arquivo do certificado (.pfx)"}</Label>
          <input ref={arquivo} id="cert-arquivo" type="file" accept=".pfx,.p12,application/x-pkcs12" className="sr-only" onChange={(v) => setNomeArquivo(v.target.files?.[0]?.name ?? "")} />
          <button type="button" onClick={() => arquivo.current?.click()} className="input flex items-center gap-2 text-left">
            <Upload className="size-4 shrink-0 text-foreground-muted" aria-hidden />
            <span className={nomeArquivo ? "truncate" : "truncate text-foreground-muted"}>{nomeArquivo || "Escolher arquivo…"}</span>
          </button>
        </div>
        <div>
          <Label htmlFor="cert-senha">Senha do certificado</Label>
          <InputSenha id="cert-senha" autoComplete="off" maxLength={200} value={senha} onChange={(v) => setSenha(v.target.value)} />
        </div>
        <Button type="button" variant="accent" onClick={enviar} disabled={envio.pendente || !nomeArquivo}>
          {envio.pendente ? "Enviando..." : "Enviar certificado"}
        </Button>
      </div>
      {envio.erro && <p role="alert" className="text-sm text-[var(--danger)]">{envio.erro}</p>}

      {cert && (
        <div className="space-y-2 border-t border-borda pt-4">
          <Button type="button" variant="secondary" onClick={testar} disabled={teste.pendente}>
            <PlugZap className="size-4" aria-hidden /> {teste.pendente ? "Testando..." : `Testar conexão (${emitente.ambiente === "producao" ? "produção" : "homologação"})`}
          </Button>
          {teste.erro && <p role="alert" className="text-sm text-[var(--danger)]">{teste.erro}</p>}
          {resultado && (
            <div className={`flex items-start gap-2 text-sm ${resultado.ok ? "text-[var(--sucesso)]" : "text-[var(--danger)]"}`}>
              {resultado.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
              <div>
                <div>{resultado.mensagem}</div>
                {resultado.detalhe?.map((d, i) => <div key={i} className="text-xs opacity-90">{[d.codigo, d.descricao, d.complemento].filter(Boolean).join(" · ")}</div>)}
              </div>
            </div>
          )}
        </div>
      )}
    </SecaoFormulario>
  );
}
