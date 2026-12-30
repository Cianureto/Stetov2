// Campos do DANFSe v2.0 lidos do XML da NFS-e (leiaute nacional 1.01), já formatados, na ordem do Anexo I da NT 008 v1.02.
// O desenho fica em `danfse-pdf.ts`.
import { ufDoIbge as ufDe } from "@/lib/importacao/nfse";
import { formatarCnpj, formatarCpf } from "@/lib/mascaras";

export type DadosDanfse = {
  xml: string;
  cancelada: boolean;
  /** O XML traz só o código IBGE do município do tomador; o nome vem do cadastro da nota (usado se o código for o mesmo). */
  tomador: { codigoMunicipio: string | null; municipio: string | null };
};

/** Rótulo, valor, coluna (0 a 3), quantas colunas ocupa e se tem fundo cinza. */
export type CampoDanfse = [rotulo: string, valor: string, coluna: number, vaos?: number, destaque?: boolean];
export type BlocoDanfse = { frase: string } | { titulo: string; linhas: CampoDanfse[][]; descricao?: { codigo: string; servico: string } };

const EMITENTE: Record<string, string> = { 1: "Prestador", 2: "Tomador", 3: "Intermediário" };
const SITUACAO: Record<string, string> = { 100: "NFS-e Gerada", 102: "NFS-e de Decisão Judicial", 103: "NFS-e Avulsa", 107: "NFS-e MEI" };
const SIMPLES: Record<string, string> = {
  1: "Não optante", 2: "Optante - Microempreendedor Individual (MEI)", 3: "Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)",
};
const APURACAO: Record<string, string> = {
  1: "Regime de apuração dos tributos federais e municipal pelo Simples Nacional",
  2: "Regime de apuração dos tributos federais pelo SN e ISSQN por fora do SN conforme respectiva legislação municipal do tributo",
  3: "Regime de apuração dos tributos federais e municipal por fora do SN conforme respectivas legislações de cada tributo",
};
const TRIB_ISSQN: Record<string, string> = { 1: "Operação Tributável", 2: "Imunidade", 3: "Exportação de Serviço", 4: "Não Incidência" };
const REGIME_ESPECIAL: Record<string, string> = {
  1: "Ato Cooperado (Cooperativa)", 2: "Estimativa", 3: "Microempresa Municipal", 4: "Notário ou Registrador", 5: "Profissional Autônomo", 6: "Sociedade de Profissionais", 9: "Outros",
};
const IMUNIDADE: Record<string, string> = {
  0: "Imunidade (tipo não informado)", 1: "Patrimônio, renda ou serviços, uns dos outros", 2: "Templos de qualquer culto",
  3: "Patrimônio, renda ou serviços dos partidos políticos, sindicatos, educação e assistência social", 4: "Livros, jornais, periódicos e o papel", 5: "Fonogramas e videofonogramas musicais",
};
const SUSPENSAO: Record<string, string> = { 1: "Exigibilidade Suspensa por Decisão Judicial", 2: "Exigibilidade Suspensa por Processo Administrativo" };
const BENEFICIO: Record<string, string> = { 1: "Isenção", 2: "Redução da BC em percentual", 3: "Redução da BC em valor", 4: "Alíquota Diferenciada" };
const RETENCAO_ISSQN: Record<string, string> = { 1: "Não Retido", 2: "Retido pelo Tomador", 3: "Retido pelo Intermediário" };
const RETENCAO_FEDERAL: Record<string, string> = {
  0: "PIS/COFINS/CSLL Não Retidos", 1: "PIS/COFINS Retidos", 2: "PIS/COFINS Não Retidos", 3: "PIS/COFINS/CSLL Retidos", 4: "PIS/COFINS Retidos, CSLL Não Retido",
  5: "PIS Retido, COFINS/CSLL Não Retido", 6: "COFINS Retido, PIS/CSLL Não Retido", 7: "PIS Não Retido, COFINS/CSLL Retidos", 8: "PIS/COFINS Não Retidos, CSLL Retido",
  9: "COFINS Não Retido, PIS/CSLL Retidos",
};

const decimal = (v: string | number) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reais = (v: string | number) => (v === "" ? "-" : `R$ ${decimal(v)}`);
const porcento = (v: string) => (v === "" ? "-" : `${decimal(v)} %`);
const data = (v: string) => v.slice(0, 10).split("-").reverse().join("/");
const dataHora = (v: string) => (v ? `${data(v)} ${v.slice(11, 19)}` : "");
const juntar = (...partes: string[]) => (partes.some(Boolean) ? partes.map((p) => p || "-").join(" / ") : "-");
const cep = (v: string) => v.replace(/^(\d{2})(\d{3})(\d{3})$/, "$1.$2-$3");
const telefone = (v: string) => v.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");

/** Leitor por caminho ("DPS/infDPS/tpAmb"), sem depender do prefixo do namespace. Vazio se não existir. */
function leitor(raiz: Element | null) {
  const no = (caminho: string) =>
    caminho.split("/").reduce<Element | null>((e, nome) => (e ? (Array.from(e.children).find((f) => f.localName === nome) ?? null) : null), raiz);
  return { no, t: (caminho: string) => no(caminho)?.textContent?.trim() ?? "" };
}

/** Soma os valores informados; "" se nenhum foi. */
function somar(...valores: string[]) {
  const ha = valores.filter((v) => v !== "");
  return ha.length ? ha.reduce((s, v) => s + Number(v), 0) : "";
}

export function lerCamposDanfse({ xml, tomador }: Pick<DadosDanfse, "xml" | "tomador">) {
  const inf = Array.from(new DOMParser().parseFromString(xml, "text/xml").getElementsByTagNameNS("*", "infNFSe"))[0];
  if (!inf) throw new Error("O arquivo guardado desta nota não é uma NFS-e válida.");
  const { t, no } = leitor(inf);
  const d = leitor(no("DPS/infDPS"));
  const chave = (inf.getAttribute("Id") ?? "").replace(/^NFS/, "");
  const competencia = d.t("dCompet");

  /** Nome do município pelo que o próprio XML traz; o do tomador, pelo cadastro da nota. */
  const nomes: Record<string, string> = {
    [tomador.codigoMunicipio ?? ""]: tomador.municipio ?? "",
    [d.t("serv/locPrest/cLocPrestacao")]: t("xLocPrestacao"),
    [t("cLocIncid")]: t("xLocIncid"),
    [d.t("cLocEmi")]: t("xLocEmi"),
  };

  /** Prestador, tomador, destinatário e intermediário têm os mesmos campos (o endereço do emitente tem outra estrutura). */
  function pessoa(titulo: string, e: Element | null, extras: CampoDanfse[][] = [], comInscricao = true): BlocoDanfse {
    const p = leitor(e);
    const emitente = p.no("enderNac") !== null;
    const rua = emitente ? "enderNac/" : "end/";
    const lugar = emitente ? "enderNac/" : "end/endNac/";
    const cMun = p.t(`${lugar}cMun`);
    const exterior = p.t("end/endExt/xCidade");
    const doc = p.t("CNPJ") ? formatarCnpj(p.t("CNPJ")) : p.t("CPF") ? formatarCpf(p.t("CPF")) : p.t("NIF");
    return {
      titulo,
      linhas: [
        [["CNPJ / CPF / NIF", doc, 1], ...(comInscricao ? [["Indicador Municipal (Inscrição)", p.t("IM"), 2] as CampoDanfse] : []), ["Telefone", telefone(p.t("fone")), 3]],
        [
          ["Nome / Nome Empresarial", p.t("xNome"), 0, 2],
          ["Município / Sigla UF", exterior ? juntar(exterior, p.t("end/endExt/cPais")) : cMun ? juntar(nomes[cMun] ?? "", ufDe(cMun)) : "", 2],
          ["Código IBGE / CEP", exterior ? p.t("end/endExt/cEndPost") : juntar(cMun, cep(p.t(`${lugar}CEP`))), 3],
        ],
        [
          ["Endereço", ["xLgr", "nro", "xCpl", "xBairro"].map((c) => p.t(rua + c)).filter(Boolean).join(", "), 0, 2],
          ["E-mail", p.t("email"), 2, 2],
        ],
        ...extras,
      ],
    };
  }

  const blocos: BlocoDanfse[] = [];
  const emit = no("emit");
  const prest = d.no("prest");
  blocos.push(pessoa("PRESTADOR / FORNECEDOR", d.t("tpEmit") === "1" || !prest ? emit : prest, [[
    ["Simples Nacional na Data de Competência", SIMPLES[d.t("prest/regTrib/opSimpNac")] ?? "", 0],
    ["Regime de Apuração Tributária pelo SN", APURACAO[d.t("prest/regTrib/regApTribSN")] ?? "", 1, 3],
  ]]));
  blocos.push(d.no("toma") ? pessoa("TOMADOR / ADQUIRENTE", d.no("toma")) : { frase: "TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e" });
  blocos.push(
    d.no("IBSCBS/dest") ? pessoa("DESTINATÁRIO DA OPERAÇÃO", d.no("IBSCBS/dest"), [], false)
      : d.t("IBSCBS/indDest") === "0" ? { frase: "O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO" }
        : { frase: "DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e" },
  );
  blocos.push(d.no("interm") ? pessoa("INTERMEDIÁRIO DA OPERAÇÃO", d.no("interm")) : { frase: "INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e" });

  const cServ = leitor(d.no("serv/cServ"));
  const cPrest = d.t("serv/locPrest/cLocPrestacao");
  blocos.push({
    titulo: "SERVIÇO PRESTADO",
    linhas: [[
      ["Código de Tributação Nacional/Municipal", juntar(cServ.t("cTribNac").replace(/^(\d{2})(\d{2})(\d{2})$/, "$1.$2.$3"), cServ.t("cTribMun")), 1],
      ["Código da NBS", cServ.t("cNBS").replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, "$1.$2.$3.$4"), 2],
      ["Local da Prestação / Sigla UF / País", juntar(t("xLocPrestacao"), ufDe(cPrest), d.t("serv/locPrest/cPaisPrestacao")), 3],
    ]],
    descricao: { codigo: t("xTribMun") || t("xTribNac"), servico: cServ.t("xDescServ") },
  });

  // ISSQN: as linhas de regime especial/imunidade/suspensão e de benefício/deduções só aparecem se tiverem algum dado.
  const mun = leitor(d.no("valores/trib/tribMun"));
  const regime = REGIME_ESPECIAL[d.t("prest/regTrib/regEspTrib")] ?? "";
  const imunidade = IMUNIDADE[mun.t("tpImunidade")] ?? "";
  const suspensao = SUSPENSAO[mun.t("exigSusp/tpSusp")] ?? "";
  const beneficio = BENEFICIO[t("valores/tpBM")] ?? "";
  const calculoBm = t("valores/vCalcBM") || mun.t("BM/vRedBCBM");
  const reembolsos = t("IBSCBS/valores/vCalcReeRepRes");
  const deducoes = somar(t("valores/vCalcAjusteBCISSQN"), t("valores/vCalcDR"), Number(reembolsos) ? reembolsos : "");
  const incondicionado = d.t("valores/vDescCondIncond/vDescIncond");
  blocos.push(mun.t("tribISSQN") === "4" ? { frase: "TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN" } : {
    titulo: "TRIBUTAÇÃO MUNICIPAL (ISSQN)",
    linhas: [
      [
        ["Tipo de Tributação do ISSQN", TRIB_ISSQN[mun.t("tribISSQN")] ?? "", 1],
        ["Município / Sigla UF / País de Incidência do ISSQN", juntar(t("xLocIncid"), ufDe(t("cLocIncid")), mun.t("cPaisResult")), 2, 2],
      ],
      ...(regime || imunidade || suspensao ? [[
        ["Regime Especial de Tributação do ISSQN", regime, 0], ["Tipo de Imunidade do ISSQN", imunidade, 1],
        ["Suspensão da Exigibilidade do ISSQN", suspensao, 2], ["Número Processo Suspensão", mun.t("exigSusp/nProcesso"), 3],
      ] as CampoDanfse[]] : []),
      ...(beneficio || calculoBm || deducoes || incondicionado ? [[
        ["Benefício Municipal", beneficio, 0], ["Cálculo do BM", reais(calculoBm), 1],
        ["Total Deduções/Reduções", reais(deducoes), 2], ["Desconto Incondicionado", reais(incondicionado), 3],
      ] as CampoDanfse[]] : []),
      [
        ["BC ISSQN", reais(t("valores/vBC")), 0], ["Alíquota Aplicada", porcento(t("valores/pAliqAplic")), 1],
        ["Retenção do ISSQN", RETENCAO_ISSQN[mun.t("tpRetISSQN")] ?? "", 2], ["ISSQN Apurado", reais(t("valores/vISSQN")), 3],
      ],
    ],
  });

  // Federal: com PIS/COFINS retidos (código 1) eles entram na soma das retidas e o débito próprio fica zerado (NT 008 v1.02).
  const fed = leitor(d.no("valores/trib/tribFed"));
  const [pis, cofins, codigoRet] = ["vPis", "vCofins", "tpRetPisCofins"].map((c) => fed.t(`piscofins/${c}`));
  const retidos = codigoRet === "1";
  const proprio = (v: string) => (retidos && v ? "0" : v);
  blocos.push({
    titulo: "TRIBUTAÇÃO FEDERAL (EXCETO CBS)",
    linhas: [
      [
        ["IRRF", reais(fed.t("vRetIRRF")), 1], ["Contribuição Previdenciária - Retida", reais(fed.t("vRetCP")), 2],
        ["Contribuições Sociais - Retidas", reais(retidos ? somar(fed.t("vRetCSLL"), pis, cofins) : fed.t("vRetCSLL")), 3],
      ],
      ...(competencia < "2027" ? [[
        ["PIS - Débito Apuração Própria", reais(proprio(pis)), 0], ["COFINS - Débito Apuração Própria", reais(proprio(cofins)), 1],
        ["Descrição Contrib. Sociais - Retidas", RETENCAO_FEDERAL[codigoRet] ? `${codigoRet} - ${RETENCAO_FEDERAL[codigoRet]}` : "", 2, 2],
      ] as CampoDanfse[]] : []),
    ],
  });

  const ibs = leitor(no("IBSCBS"));
  const tem = no("IBSCBS") !== null;
  const situacao = leitor(d.no("IBSCBS/valores/trib/gIBSCBS"));
  const totalIbs = ibs.t("totCIBS/gIBS/vIBSTot");
  const totalCbs = ibs.t("totCIBS/gCBS/vCBS");
  const cIncid = ibs.t("cLocalidadeIncid");
  blocos.push({
    titulo: "TRIBUTAÇÃO IBS / CBS",
    linhas: [
      [
        ["CST / cClassTrib", juntar(situacao.t("CST"), situacao.t("cClassTrib")), 1],
        ["Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF", juntar(d.t("IBSCBS/cIndOp"), cIncid, ibs.t("xLocalidadeIncid"), ufDe(cIncid)), 2, 2],
      ],
      [
        ["Exclusões e Reduções da Base de Cálculo", tem ? reais(somar("0", incondicionado, reembolsos, t("valores/vISSQN"), pis, cofins)) : "", 0],
        ["Base de Cálculo Após Exclusões e Reduções", reais(ibs.t("valores/vBC")), 1],
        ["Red. Alíquota IBS / Red. Alíquota CBS", tem ? ["uf/pRedAliqUF", "mun/pRedAliqMun", "fed/pRedAliqCBS"].map((c) => porcento(ibs.t(`valores/${c}`))).join(" / ") : "", 2],
        ["Alíquota - IBS UF / IBS Mun", tem ? `${porcento(ibs.t("valores/uf/pIBSUF"))} / ${porcento(ibs.t("valores/mun/pIBSMun"))}` : "", 3],
      ],
      [
        ["Alíq. Efetiva Municipal - IBS", porcento(ibs.t("valores/mun/pAliqEfetMun")), 0], ["Valor Apurado Municipal - IBS", reais(ibs.t("totCIBS/gIBS/gIBSMunTot/vIBSMun")), 1],
        ["Alíq. Efetiva Estadual - IBS", porcento(ibs.t("valores/uf/pAliqEfetUF")), 2], ["Valor Apurado Estadual - IBS", reais(ibs.t("totCIBS/gIBS/gIBSUFTot/vIBSUF")), 3],
      ],
      [
        ["Valor Total Apurado - IBS", reais(totalIbs), 0], ["Alíquota - CBS", porcento(ibs.t("valores/fed/pCBS")), 1],
        ["Alíquota Efetiva - CBS", porcento(ibs.t("valores/fed/pAliqEfetCBS")), 2], ["Valor Total Apurado - CBS", reais(totalCbs), 3],
      ],
    ],
  });

  blocos.push({
    titulo: "VALOR TOTAL DA NFS-e",
    linhas: [
      [
        ["VALOR DA OPERAÇÃO / SERVIÇO", reais(d.t("valores/vServPrest/vServ")), 1], ["Desconto Incondicionado", reais(incondicionado), 2],
        ["Desconto Condicionado", reais(d.t("valores/vDescCondIncond/vDescCond")), 3],
      ],
      [
        ["Total das Retenções (ISSQN / Federais)", reais(t("valores/vTotalRet")), 0], ["VALOR LÍQUIDO DA NFS-e", reais(t("valores/vLiq")), 1],
        ["Total do IBS/CBS", reais(somar(totalIbs, totalCbs)), 2], ["VALOR LÍQUIDO DA NFS-e + IBS/CBS", reais(ibs.t("totCIBS/vTotNF")), 3, 1, true],
      ],
    ],
  });

  const compl = leitor(d.no("serv/infoCompl"));
  const complementares = ([
    ["Inf. Cont.", compl.t("xInfComp")], ["NFS-e Subst.", d.t("subst/chSubstda")], ["Doc. Ref.", compl.t("docRef")],
    ["Cod. Obra", d.t("serv/obra/cObra")], ["Insc. Imob.", d.t("serv/obra/inscImobFisc") || d.t("IBSCBS/imovel/inscImobFisc")], ["Cod. Evt.", d.t("serv/atvEvento/idAtvEvt")],
    ["Doc. Tec.", compl.t("idDocTec")], ["Núm. Ped.", compl.t("xPed")],
    ["Item Ped.", Array.from(compl.no("gItemPed")?.children ?? []).map((i) => i.textContent?.trim()).join(", ")], ["Inf. A. T. Mun.", t("xOutInf")],
  ] as const).filter(([, v]) => v).map(([r, v]) => `${r}: ${v}`).join(" | ");

  const tot = leitor(d.no("valores/trib/totTrib"));
  const esfera = (nome: string) => (tot.t(`vTotTrib/vTotTrib${nome}`) ? reais(tot.t(`vTotTrib/vTotTrib${nome}`)) : porcento(tot.t(`pTotTrib/pTotTrib${nome}`)));
  const simples = tot.t("pTotTribSN");
  const totaisTributos = `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: ${
    simples ? `Alíquota no Simples Nacional: ${porcento(simples)}` : `Federais: ${esfera("Fed")}; Estaduais: ${esfera("Est")}; Municipais: ${esfera("Mun")};`}`;

  const cEmi = d.t("cLocEmi");
  return {
    chave,
    numero: t("nNFSe"),
    homologacao: d.t("tpAmb") === "2",
    municipioEmitente: `${t("xLocEmi")} - ${ufDe(cEmi)}`,
    ambienteGerador: t("ambGer"),
    tipoAmbiente: d.t("tpAmb"),
    identificacao: [
      ["NÚMERO DA NFS-e", t("nNFSe")], ["COMPETÊNCIA DA NFS-e", data(competencia)], ["DATA E HORA DA EMISSÃO DA NFS-e", dataHora(t("dhProc"))],
      ["NÚMERO DA DPS", d.t("nDPS")], ["SÉRIE DA DPS", d.t("serie")], ["DATA E HORA DA EMISSÃO DA DPS", dataHora(d.t("dhEmi"))],
      ["EMITENTE DA NFS-e", EMITENTE[d.t("tpEmit")] ?? ""], ["SITUAÇÃO DA NFS-e", SITUACAO[t("cStat")] ?? ""],
      ["FINALIDADE", d.t("IBSCBS/finNFSe") === "0" ? "NFS-e regular" : ""],
    ] as [string, string][],
    blocos,
    complementares,
    totaisTributos,
  };
}
