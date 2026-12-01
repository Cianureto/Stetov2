import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, type PanInfo } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { fecharToast, useToasts, type TipoToast, type Toast } from "@/lib/toast";

/**
 * Avisos empilhados no canto (computador: embaixo à direita; celular: acima da barra de abas).
 * - Entram de baixo com mola (sobem, crescem e saem do desfoque) e o ícone se desenha.
 * - Empilhados: o mais novo na frente; os de trás aparecem só como bordas, menores e mais acima.
 * - Passando o mouse (ou com foco), a pilha se abre em lista; o tempo de cada um para enquanto isso.
 * - Arrastar para o lado descarta; o X também. Barra fina embaixo mostra o tempo que falta.
 */
const VISIVEIS = 3;
const ESPACO = 10; // entre avisos com a pilha aberta
const DEGRAU = 12; // quanto cada aviso de trás aparece acima do da frente
const MOLA = { type: "spring", stiffness: 380, damping: 32, mass: 0.9 } as const;

/** Avisos tirados pelo arraste (saem para o lado, na direção do gesto) — lidos na animação de saída. */
const saidaLateral = new Map<number, 1 | -1>();

const ESTILO: Record<TipoToast, { chip: string; barra: string; rotulo: string }> = {
  success: { chip: "bg-azul-600 text-white", barra: "bg-azul-500/45", rotulo: "Sucesso" },
  info: { chip: "bg-azul-100 text-azul-600", barra: "bg-azul-500/35", rotulo: "Aviso" },
  warning: { chip: "bg-aviso-soft text-aviso", barra: "bg-aviso/40", rotulo: "Atenção" },
  error: { chip: "bg-danger-soft text-danger", barra: "bg-danger/40", rotulo: "Erro" },
};

export function Toaster() {
  const toasts = useToasts();
  const [aberto, setAberto] = useState(false);
  const [oculta, setOculta] = useState(false);
  const [alturas, setAlturas] = useState<Record<number, number>>({});
  const visiveis = toasts.slice(0, VISIVEIS);

  // Aba em segundo plano: os tempos param (ninguém viu o aviso ainda).
  useEffect(() => {
    const ver = () => setOculta(document.hidden);
    document.addEventListener("visibilitychange", ver);
    return () => document.removeEventListener("visibilitychange", ver);
  }, []);
  // Sem avisos, a pilha volta a ficar fechada para o próximo.
  const vazio = toasts.length === 0;
  const [eraVazio, setEraVazio] = useState(vazio);
  if (vazio !== eraVazio) {
    setEraVazio(vazio);
    if (vazio) setAberto(false);
  }

  const alturaFrente = visiveis[0] ? alturas[visiveis[0].id] : undefined;
  // Com a pilha aberta, cada aviso sobe a soma das alturas dos mais novos (mais o espaço entre eles).
  const deslocamentos = visiveis.map((_, i) => visiveis.slice(0, i).reduce((soma, t) => soma + (alturas[t.id] ?? 0) + ESPACO, 0));

  return (
    <section
      aria-label="Notificações"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-[100] flex justify-center lg:inset-x-auto lg:bottom-6 lg:right-6"
    >
      <ol
        className="pointer-events-auto relative w-full max-w-[380px] lg:w-[380px]"
        style={{ height: alturaFrente ?? 0 }}
        onMouseEnter={() => setAberto(true)}
        onMouseLeave={() => setAberto(false)}
        onFocus={() => setAberto(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAberto(false)}
      >
        <AnimatePresence initial={false}>
          {visiveis.map((t, i) => (
            <ItemToast
              key={t.id}
              toast={t}
              indice={i}
              aberto={aberto}
              pausado={aberto || oculta}
              deslocamento={deslocamentos[i]}
              alturaFrente={alturaFrente}
              altura={alturas[t.id]}
              onAltura={(h) => setAlturas((a) => (a[t.id] === h ? a : { ...a, [t.id]: h }))}
            />
          ))}
        </AnimatePresence>
      </ol>
    </section>
  );
}

function ItemToast({ toast: t, indice, aberto, pausado, deslocamento, alturaFrente, altura, onAltura }: {
  toast: Toast;
  indice: number;
  aberto: boolean;
  pausado: boolean;
  deslocamento: number;
  alturaFrente?: number;
  altura?: number;
  onAltura: (h: number) => void;
}) {
  const conteudo = useRef<HTMLDivElement>(null);
  const tempo = useMotionValue(1);
  const restante = useRef(t.duracao);
  const estilo = ESTILO[t.tipo];
  const atras = !aberto && indice > 0;

  // Altura natural do conteúdo (a pilha usa para empilhar e para abrir).
  useLayoutEffect(() => {
    const el = conteudo.current;
    if (!el) return;
    onAltura(el.offsetHeight);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => onAltura(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mede uma vez e acompanha pelo observer
  }, []);

  // Depois de sair (fim da animação de saída), esquece a direção do arraste.
  useEffect(() => () => void saidaLateral.delete(t.id), [t.id]);

  // Tempo na tela: corre só sem pausa; a barra acompanha o que falta.
  useEffect(() => {
    if (pausado) return;
    const inicio = performance.now();
    const barra = animate(tempo, 0, { duration: restante.current / 1000, ease: "linear" });
    const timer = window.setTimeout(() => fecharToast(t.id), restante.current);
    return () => {
      window.clearTimeout(timer);
      barra.stop();
      restante.current = Math.max(400, restante.current - (performance.now() - inicio));
    };
  }, [pausado, t.id, tempo]);

  function soltar(_: unknown, info: PanInfo) {
    if (Math.abs(info.offset.x) > 90 || Math.abs(info.velocity.x) > 600) {
      saidaLateral.set(t.id, info.offset.x > 0 ? 1 : -1);
      fecharToast(t.id);
    }
  }

  const y = aberto ? -deslocamento : -indice * DEGRAU;
  return (
    <motion.li
      role={t.tipo === "error" ? "alert" : "status"}
      aria-live={t.tipo === "error" ? "assertive" : "polite"}
      aria-atomic
      className="group absolute inset-x-0 bottom-0 touch-pan-y select-none after:absolute after:inset-x-0 after:top-full after:h-[10px]"
      style={{ zIndex: VISIVEIS - indice, transformOrigin: "50% 0%" }}
      initial={{ y: 48, scale: 0.9, opacity: 0, filter: "blur(6px)" }}
      animate={{
        y,
        scale: aberto ? 1 : 1 - indice * 0.05,
        opacity: 1,
        filter: "blur(0px)",
        height: atras && alturaFrente ? alturaFrente : altura ?? "auto",
      }}
      variants={{
        // Saída: para o lado quando foi arrastado; senão desce um pouco, encolhe e some.
        saida: () => {
          const lado = saidaLateral.get(t.id);
          return lado
            ? { x: lado * 420, opacity: 0, transition: { duration: 0.25, ease: "easeOut" } }
            : { y: y + 16, scale: 0.92, opacity: 0, filter: "blur(4px)", transition: { duration: 0.22, ease: "easeIn" } };
        },
      }}
      exit="saida"
      transition={MOLA}
      drag="x"
      dragSnapToOrigin
      dragElastic={0.6}
      onDragEnd={soltar}
    >
      <div className="relative h-full overflow-hidden rounded-2xl border border-borda bg-areia-card shadow-[var(--shadow-lg)]">
        <motion.div
          ref={conteudo}
          className="flex items-start gap-3 py-3.5 pl-3.5 pr-10"
          animate={{ opacity: atras ? 0 : 1 }}
          transition={{ duration: 0.18 }}
        >
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", estilo.chip)}>
            <IconeToast tipo={t.tipo} />
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <p className="text-[13.5px] font-semibold leading-snug text-foreground">
              <span className="sr-only">{estilo.rotulo}: </span>
              {t.titulo}
            </p>
            {t.descricao && <p className="mt-0.5 whitespace-pre-line text-[12.5px] leading-snug text-foreground-muted">{t.descricao}</p>}
          </div>
        </motion.div>
        <button
          type="button"
          aria-label="Fechar aviso"
          onClick={() => fecharToast(t.id)}
          className="absolute right-2 top-2 grid size-7 place-items-center rounded-full text-foreground-muted transition hover:bg-azul-50 hover:text-foreground focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
        >
          <X className="size-3.5" aria-hidden />
        </button>
        <motion.span aria-hidden className={cn("absolute inset-x-4 bottom-1 h-[2px] origin-left rounded-full", estilo.barra)} style={{ scaleX: tempo }} />
      </div>
    </motion.li>
  );
}

/** Ícone desenhado à mão: o traço aparece depois que o aviso chega. */
function IconeToast({ tipo }: { tipo: TipoToast }) {
  const traco = (d: string, atraso = 0) => (
    <motion.path
      d={d}
      initial={{ pathLength: 0 }}
      animate={{ pathLength: 1 }}
      transition={{ duration: 0.32, delay: 0.14 + atraso, ease: [0.16, 1, 0.3, 1] }}
    />
  );
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {tipo === "success" && traco("M5 12.5l4.5 4.5L19 7.5")}
      {tipo === "error" && (
        <>
          {traco("M7 7l10 10")}
          {traco("M17 7L7 17", 0.1)}
        </>
      )}
      {tipo === "warning" && (
        <>
          {traco("M12 6v8")}
          {traco("M12 18.2v0.1", 0.2)}
        </>
      )}
      {tipo === "info" && (
        <>
          {traco("M12 5.8v0.1")}
          {traco("M12 10.5v8", 0.1)}
        </>
      )}
    </svg>
  );
}
