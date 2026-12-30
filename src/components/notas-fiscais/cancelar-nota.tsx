import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import type { NotaNfse } from "@/api/types";
import { Button } from "@/components/ui/button";
import { FormModal } from "@/components/ui/form-modal";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Seletor } from "@/components/ui/seletor";
import { useAcao } from "@/hooks/useAcao";
import { formatarMoeda } from "@/lib/format";
import { toast } from "@/lib/toast";

/** Códigos do leiaute nacional (TSCodJustCanc). */
const MOTIVOS = [
  { valor: "1", rotulo: "Erro na emissão" },
  { valor: "2", rotulo: "Serviço não prestado" },
  { valor: "9", rotulo: "Outro" },
];

/** Cancela a nota na Receita. A janela já é a confirmação: diz qual nota é e que não tem volta. */
export function CancelarNota({ nota, onFechar, onCancelada }: { nota: NotaNfse; onFechar: () => void; onCancelada: () => void }) {
  const [motivo, setMotivo] = useState("1");
  const [justificativa, setJustificativa] = useState("");
  const { pendente, erro, executar } = useAcao("Não foi possível cancelar a nota.");
  const fechar = () => { if (!pendente) onFechar(); };

  async function cancelar(ev: FormEvent) {
    ev.preventDefault();
    await executar(async () => {
      await api.post(`/nfse/notas/${nota.id}/cancelar`, { motivo: Number(motivo), justificativa });
      toast.success("Nota cancelada na Receita", { description: nota.tomador.nome });
      onCancelada();
    });
  }

  return (
    <FormModal
      titulo={nota.numeroNfse ? `Cancelar a NFS-e nº ${nota.numeroNfse}?` : "Cancelar a nota?"}
      descricao={`${nota.tomador.nome}, ${formatarMoeda(nota.valor)}. O pedido vai para a Receita e não dá para desfazer.`}
      onFechar={fechar}
      onSubmit={cancelar}
      erro={erro}
      footer={
        <>
          <Button type="button" variant="secondary" className="flex-1" onClick={fechar} disabled={pendente}>Voltar</Button>
          <Button type="submit" variant="danger" className="flex-1" disabled={pendente}>{pendente ? "Cancelando..." : "Cancelar nota"}</Button>
        </>
      }
    >
      <div>
        <Label htmlFor="cn-motivo">Motivo</Label>
        <Seletor id="cn-motivo" rotulo="Motivo" valor={motivo} onChange={setMotivo} opcoes={MOTIVOS} />
      </div>
      <div>
        <Label htmlFor="cn-justificativa">Justificativa</Label>
        <Textarea
          id="cn-justificativa" required rows={3} minLength={15} maxLength={255} value={justificativa} onChange={(v) => setJustificativa(v.target.value)}
          placeholder="Ex.: valor da consulta informado errado" aria-describedby="cn-ajuda"
        />
        <p id="cn-ajuda" className="mt-1 text-xs text-foreground-muted">Vai no registro da Receita. De 15 a 255 letras; não escreva dados de saúde do paciente.</p>
      </div>
    </FormModal>
  );
}
