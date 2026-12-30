import type { ReactNode } from "react";
import type { EmitenteNfse, TomadorNfse } from "@/api/types";
import { SecaoFormulario } from "@/components/ui/secao-formulario";
import { formatarData, formatarDocumento, formatarMoeda, formatarPercentual } from "@/lib/format";
import { formatarCep, formatarCnpj } from "@/lib/mascaras";
import { OPCOES_APURACAO, OPCOES_REGIME_ESPECIAL, OPCOES_SIMPLES } from "@/lib/nfse";
import { calcularPrevia } from "@/lib/nfse-previa";

const PORTAL = "Calculado pelo portal na emissão";
const rotuloDe = (opcoes: { valor: string; rotulo: string }[], valor: number | null) => opcoes.find((o) => o.valor === String(valor))?.rotulo;
const codigo = (v: string | null, re: RegExp, formato: string) => v?.replace(re, formato);

type Endereco = Pick<TomadorNfse, "logradouro" | "numero" | "complemento" | "bairro" | "municipio" | "uf" | "cep">;
const endereco = (e: Endereco) =>
  [e.logradouro, e.numero, e.complemento, e.bairro, e.municipio && `${e.municipio}/${e.uf}`, e.cep && `CEP ${formatarCep(e.cep)}`].filter(Boolean).join(", ");

function Quadro({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0 border-t border-borda pt-4 first:border-t-0 first:pt-0">
      <h3 className="texto-sobretitulo mb-2">{titulo}</h3>
      <dl className="grid gap-x-6 gap-y-3 @md:grid-cols-2 @3xl:grid-cols-4">{children}</dl>
    </div>
  );
}

function Dado({ rotulo, largo, children }: { rotulo: string; largo?: boolean; children: ReactNode }) {
  return (
    <div className={largo ? "min-w-0 @md:col-span-2" : "min-w-0"}>
      <dt className="text-xs text-foreground-muted">{rotulo}</dt>
      <dd className="break-words text-sm tabular-nums">{children || "—"}</dd>
    </div>
  );
}

/** Tudo o que vai na NFS-e, nos mesmos quadros do PDF oficial, antes de emitir. Acompanha o que está digitado. */
export function PreviaNota({ emitente: em, tomador: t, enderecoVai, dataServico, valor, descricao }: {
  emitente: EmitenteNfse;
  tomador: Omit<TomadorNfse, "id" | "codigoMunicipio">;
  enderecoVai: boolean;
  dataServico: string;
  valor: number;
  descricao: string;
}) {
  const { iss, federaisNaoRetidos, ibsCbs } = calcularPrevia(em, valor, dataServico, t.documento);
  const v = ibsCbs?.valores;
  const pct = (n: number | null) => (n === null ? null : formatarPercentual(n));
  return (
    <SecaoFormulario titulo="Prévia da nota" descricao="Todos os dados que vão na NFS-e. Os tributos são uma estimativa: o valor oficial é calculado pelo portal na emissão.">
      <Quadro titulo="Prestador">
        <Dado rotulo="Razão social" largo>{em.razaoSocial}</Dado>
        <Dado rotulo="CNPJ">{formatarCnpj(em.cnpj)}</Dado>
        <Dado rotulo="Regime">{rotuloDe(OPCOES_SIMPLES, em.opSimples)}</Dado>
        <Dado rotulo="Endereço" largo>{endereco(em)}</Dado>
        <Dado rotulo="Regime especial">{rotuloDe(OPCOES_REGIME_ESPECIAL, em.regimeEspecial)}</Dado>
        {em.opSimples === 3 && <Dado rotulo="Apuração dos tributos">{rotuloDe(OPCOES_APURACAO, em.regimeApuracaoSn)}</Dado>}
      </Quadro>
      <Quadro titulo="Tomador (quem paga)">
        <Dado rotulo="Nome" largo>{t.nome}</Dado>
        <Dado rotulo="CPF/CNPJ">{t.documento && formatarDocumento(t.documento)}</Dado>
        <Dado rotulo="E-mail">{t.email}</Dado>
        <Dado rotulo="Endereço" largo>{enderecoVai ? endereco(t) : "Incompleto: a nota sai sem o endereço"}</Dado>
      </Quadro>
      <Quadro titulo="Serviço">
        <Dado rotulo="Competência">{dataServico && formatarData(dataServico)}</Dado>
        <Dado rotulo="Tributação nacional / municipal">
          {[codigo(em.codigoTributacaoNacional, /^(\d{2})(\d{2})(\d{2})$/, "$1.$2.$3"), em.codigoTributacaoMunicipal].filter(Boolean).join(" / ")}
        </Dado>
        <Dado rotulo="Código NBS">{codigo(em.codigoNbs, /^(\d)(\d{4})(\d{2})(\d{2})$/, "$1.$2.$3.$4")}</Dado>
        <Dado rotulo="Local da prestação">{em.municipio}/{em.uf}</Dado>
        <Dado rotulo="Descrição" largo>{descricao}</Dado>
      </Quadro>
      <Quadro titulo="ISS (municipal)">
        <Dado rotulo="Base de cálculo">{formatarMoeda(valor)}</Dado>
        <Dado rotulo="Alíquota">{iss ? formatarPercentual(iss.aliquota) : PORTAL}</Dado>
        <Dado rotulo="ISS estimado">{iss ? formatarMoeda(iss.valor) : PORTAL}</Dado>
        <Dado rotulo="Retenção">Não retido</Dado>
      </Quadro>
      <Quadro titulo="Tributação federal (exceto CBS)">
        <Dado rotulo="IRRF">Não retido</Dado>
        <Dado rotulo="Contribuição previdenciária">Não retida</Dado>
        <Dado rotulo="PIS/COFINS/CSLL" largo>{federaisNaoRetidos ? "0 - PIS/COFINS/CSLL Não Retidos" : "Não informado na nota"}</Dado>
      </Quadro>
      <Quadro titulo="IBS / CBS">
        {ibsCbs ? (
          <>
            <Dado rotulo="CST / classificação">{ibsCbs.cst} / {ibsCbs.classificacao}</Dado>
            <Dado rotulo="Indicador da operação">{ibsCbs.indicador}</Dado>
            <Dado rotulo="Base de cálculo">{v ? formatarMoeda(v.base) : PORTAL}</Dado>
            <Dado rotulo="Redução das alíquotas">{v ? formatarPercentual(v.reducao) : PORTAL}</Dado>
            <Dado rotulo="IBS estimado">{v ? `${formatarMoeda(v.ibs)} (${formatarPercentual(v.aliquotaIbs)})` : PORTAL}</Dado>
            <Dado rotulo="CBS estimada">{v ? `${formatarMoeda(v.cbs)} (${formatarPercentual(v.aliquotaCbs)})` : PORTAL}</Dado>
            <Dado rotulo="Total IBS/CBS">{v ? formatarMoeda(v.total) : PORTAL}</Dado>
          </>
        ) : (
          <Dado rotulo="Situação" largo>{em.opSimples === 1 ? "Falta configurar na clínica: a nota não será enviada" : "Não vai na nota: escolha o padrão de IBS/CBS no cadastro da clínica"}</Dado>
        )}
      </Quadro>
      <Quadro titulo="Tributos aproximados (Lei 12.741)">
        {em.opSimples === 1 ? (
          <>
            <Dado rotulo="Federais">{pct(em.tribFederal)}</Dado>
            <Dado rotulo="Estaduais">{pct(em.tribEstadual)}</Dado>
            <Dado rotulo="Municipais">{pct(em.tribMunicipal)}</Dado>
          </>
        ) : (
          <Dado rotulo="Simples Nacional">{em.opSimples === 3 ? pct(em.aliquotaSimples) : "Não informado (MEI)"}</Dado>
        )}
      </Quadro>
      <Quadro titulo="Valor total">
        <Dado rotulo="Valor do serviço">{formatarMoeda(valor)}</Dado>
        <Dado rotulo="Descontos">Nenhum</Dado>
        <Dado rotulo="Retenções">Nenhuma</Dado>
        <Dado rotulo="Valor líquido"><span className="font-semibold">{formatarMoeda(valor)}</span></Dado>
      </Quadro>
    </SecaoFormulario>
  );
}
