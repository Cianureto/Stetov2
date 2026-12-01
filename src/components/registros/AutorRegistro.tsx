import type { Registro } from "@/api/types";
import { AvatarUsuario } from "@/components/ui/avatar-usuario";
import { cn } from "@/lib/cn";

/**
 * Foto de quem lançou ou importou o registro, ao lado da linha. Sem autor conhecido (registros antigos ou usuário
 * removido), um círculo tracejado ocupa o mesmo espaço para a coluna não desalinhar.
 */
export function AutorRegistro({ autor, className, grande = false }: { autor: Registro["autor"]; className?: string; grande?: boolean }) {
  const tamanho = grande ? "size-10 text-xs" : "size-8";
  if (!autor)
    return (
      <span title="Quem lançou não foi registrado" className={cn("inline-block shrink-0 rounded-full border border-dashed border-borda-forte", tamanho, className)}>
        <span className="sr-only">Quem lançou não foi registrado.</span>
      </span>
    );
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <AvatarUsuario nome={autor.nome} url={autor.avatarUrl} title={`Lançado por ${autor.nome}`} className={cn(tamanho, "shadow-[var(--shadow-xs)]")} />
      <span className="sr-only">Lançado por {autor.nome}.</span>
    </span>
  );
}
