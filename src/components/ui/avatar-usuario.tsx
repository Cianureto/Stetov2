import * as AvatarPrimitive from "@radix-ui/react-avatar";
import { cn } from "@/lib/cn";
import { iniciais } from "@/lib/format";

/**
 * Foto do usuário (ou as iniciais num círculo azul, enquanto carrega ou sem foto). O tamanho vem pela `className`
 * (ex.: `size-6 text-[9px]`). `title` mostra o nome no hover. É decorativa para leitor de tela: quem usa diz o nome em texto.
 */
export function AvatarUsuario({ nome, url, className, title }: { nome: string; url?: string; className?: string; title?: string }) {
  return (
    <AvatarPrimitive.Root
      aria-hidden
      title={title}
      className={cn("relative inline-flex size-8 shrink-0 overflow-hidden rounded-full text-[11px] ring-2 ring-white", className)}
    >
      {url && <AvatarPrimitive.Image src={url} alt="" className="size-full object-cover" />}
      <AvatarPrimitive.Fallback
        delayMs={url ? 300 : undefined}
        className="grid size-full place-items-center bg-[linear-gradient(140deg,var(--azul-600),var(--azul-400))] font-semibold text-white"
      >
        {iniciais(nome)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}
