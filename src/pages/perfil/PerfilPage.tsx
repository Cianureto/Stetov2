import { useRef, useState, type FormEvent } from "react";
import { Camera, LogOut, MonitorSmartphone, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { api } from "@/api/client";
import { supabase } from "@/api/supabase";
import { FormTrocarSenha } from "@/components/conta/FormTrocarSenha";
import { AvatarUsuario } from "@/components/ui/avatar-usuario";
import { Button } from "@/components/ui/button";
import { confirmar } from "@/components/ui/confirmar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/useAuth";
import { useAcao } from "@/hooks/useAcao";
import { recortarFoto } from "@/lib/avatar";
import { papelDoUsuario } from "@/lib/navegacao";

function Secao({ titulo, descricao, children }: { titulo: string; descricao?: string; children: React.ReactNode }) {
  return (
    <section className="card grid gap-4 p-4 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
      <div>
        <h2 className="font-titulo text-[15px] font-semibold">{titulo}</h2>
        {descricao && <p className="mt-0.5 text-[13px] text-foreground-muted">{descricao}</p>}
      </div>
      <div className="min-w-0 max-w-lg">{children}</div>
    </section>
  );
}

/** /perfil — dados pessoais, senha e sessões. */
export default function PerfilPage() {
  const { usuario, logout, recarregarUsuario } = useAuth();
  const [nome, setNome] = useState(usuario?.nome ?? "");
  const salvarNome = useAcao("Não foi possível salvar o nome.");
  const sairTodos = useAcao("Não foi possível encerrar as sessões.");
  const foto = useAcao("Não foi possível trocar a foto.");
  const seletorFoto = useRef<HTMLInputElement>(null);
  if (!usuario) return null;

  async function trocarFoto(arquivo: File | undefined) {
    if (!arquivo) return;
    await foto.executar(async () => {
      await api.put("/perfil/foto", { foto: await recortarFoto(arquivo) });
      await recarregarUsuario();
      toast.success("Foto atualizada", { description: "Ela aparece no seu perfil e nos registros que você lançar." });
    });
  }

  async function removerFoto() {
    if (!(await confirmar({ titulo: "Remover a foto?", descricao: "No lugar dela aparecem as suas iniciais.", acao: "Remover foto" }))) return;
    await foto.executar(async () => {
      await api.delete("/perfil/foto");
      await recarregarUsuario();
      toast.success("Foto removida");
    });
  }

  async function enviarNome(e: FormEvent) {
    e.preventDefault();
    await salvarNome.executar(async () => {
      await api.patch("/perfil", { nome });
      await recarregarUsuario();
      toast.success("Nome atualizado.");
    });
  }

  async function sairDeTodos() {
    if (!(await confirmar({ titulo: "Sair de todos os dispositivos?", descricao: "Você também sai deste aparelho e precisa entrar de novo.", acao: "Sair de todos" }))) return;
    await sairTodos.executar(async () => {
      await supabase.auth.signOut({ scope: "global" });
      await logout();
    });
  }

  return (
    <div className="space-y-6 pb-10">
      <header className="flex items-center gap-4">
        {/* Foto: clicar troca; o lápis da câmera deixa claro que dá para mudar. */}
        <button
          type="button"
          onClick={() => seletorFoto.current?.click()}
          disabled={foto.pendente}
          className="group relative shrink-0 rounded-full outline-none focus-visible:shadow-[var(--anel-foco)]"
          aria-label={usuario.avatarUrl ? "Trocar a foto de perfil" : "Adicionar foto de perfil"}
        >
          <AvatarUsuario nome={usuario.nome} url={usuario.avatarUrl} className={`size-16 text-lg shadow-[var(--shadow-md)] transition-[filter] group-hover:brightness-90 ${foto.pendente ? "animate-pulse" : ""}`} />
          <span aria-hidden className="absolute -bottom-0.5 -right-0.5 grid size-7 place-items-center rounded-full bg-azul-600 text-white shadow-[var(--shadow-sm)] ring-2 ring-white transition-transform group-hover:scale-110">
            <Camera className="size-3.5" />
          </span>
        </button>
        <input ref={seletorFoto} type="file" accept="image/*" className="hidden" onChange={(e) => { void trocarFoto(e.target.files?.[0]); e.target.value = ""; }} />
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Minha conta</p>
          <h1 className="truncate font-titulo text-2xl font-bold">{usuario.nome}</h1>
          <p className="truncate text-sm text-foreground-muted">{papelDoUsuario(usuario)}</p>
        </div>
      </header>

      <Secao titulo="Foto de perfil" descricao="Aparece no seu perfil, no menu e ao lado dos registros financeiros que você lançar ou importar.">
        <div className="space-y-3">
          {foto.erro && <p role="alert" className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{foto.erro}</p>}
          <div className="flex items-center gap-4">
            <AvatarUsuario nome={usuario.nome} url={usuario.avatarUrl} className="size-14 text-base" />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" disabled={foto.pendente} onClick={() => seletorFoto.current?.click()}>
                <Camera className="size-4" aria-hidden /> {foto.pendente ? "Enviando..." : usuario.avatarUrl ? "Trocar foto" : "Escolher foto"}
              </Button>
              {usuario.avatarUrl && (
                <Button type="button" variant="ghost" disabled={foto.pendente} onClick={() => void removerFoto()}>
                  <Trash2 className="size-4" aria-hidden /> Remover
                </Button>
              )}
            </div>
          </div>
          <p className="text-xs text-foreground-muted">JPG, PNG ou WebP. A foto é recortada no centro em formato quadrado.</p>
        </div>
      </Secao>

      <Secao titulo="Dados pessoais" descricao="O e-mail é o seu login; para trocá-lo, fale com o administrador.">
        <form onSubmit={enviarNome} className="space-y-3">
          {salvarNome.erro && <p role="alert" className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{salvarNome.erro}</p>}
          <div>
            <Label htmlFor="perfil-nome">Nome</Label>
            <Input id="perfil-nome" required minLength={2} maxLength={200} value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="perfil-email">E-mail</Label>
            <Input id="perfil-email" value={usuario.email} readOnly className="bg-[var(--areia)]" />
          </div>
          <Button type="submit" variant="accent" disabled={salvarNome.pendente || nome.trim() === usuario.nome}>{salvarNome.pendente ? "Salvando..." : "Salvar nome"}</Button>
        </form>
      </Secao>

      <Secao titulo="Senha">
        <FormTrocarSenha />
      </Secao>

      <Secao titulo="Sessões" descricao="Use se perdeu um aparelho ou entrou num computador que não é seu.">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={sairTodos.pendente} onClick={() => void sairDeTodos()}><MonitorSmartphone aria-hidden /> Sair de todos os dispositivos</Button>
          <Button variant="danger-ghost" onClick={() => void logout()}><LogOut aria-hidden /> Sair</Button>
        </div>
      </Secao>
    </div>
  );
}
