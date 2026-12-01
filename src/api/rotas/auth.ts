import { erroHttp, rota } from "@/api/client";
import { supabase } from "@/api/supabase";
import type { Usuario } from "@/context/useAuth";
import { urlAvatar } from "@/lib/avatar";
import { permissoesDoPapel } from "@/lib/permissoes";

/** Usuário logado com empresa e permissões. 404 = logado, mas sem perfil (conta não vinculada). */
rota("GET", "/auth/me", async () => {
  const { data: sessao } = await supabase.auth.getUser();
  if (!sessao.user) throw erroHttp(401, "Sua sessão terminou. Entre de novo para continuar.");
  const { data, error } = await supabase
    .from("perfis")
    // "*": ativo e trocar_senha só existem depois da migration de usuários; sem elas, vale ativo e sem troca.
    .select("*, empresa:empresas(id, nome, is_steto)")
    .eq("id", sessao.user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.empresa) throw erroHttp(404, "Sua conta ainda não está vinculada a uma empresa.");
  const extra = data as { ativo?: boolean; trocar_senha?: boolean };
  if (extra.ativo === false) throw erroHttp(404, "Sua conta está inativa. Fale com o administrador da sua empresa.");
  const usuario: Usuario = {
    id: data.id,
    nome: data.nome || data.email,
    email: data.email,
    papel: data.papel,
    empresa: { id: data.empresa.id, nome: data.empresa.nome, isSteto: data.empresa.is_steto },
    permissoes: permissoesDoPapel(data.papel),
    trocarSenha: !!extra.trocar_senha,
    avatarUrl: urlAvatar(data.avatar_url),
  };
  return usuario;
});
