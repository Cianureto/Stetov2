-- Foto de perfil dos usuários e quem lançou/importou cada registro financeiro.

-- ── Foto de perfil ───────────────────────────────────────────────────────
-- Guarda o caminho no bucket "avatares" (<id do usuário>/<arquivo>); a URL pública é montada no app.
alter table public.perfis add column avatar_url text
  check (avatar_url is null or avatar_url ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$');
grant update (avatar_url) on public.perfis to authenticated;

-- Bucket público (só imagens pequenas; o app já envia recortada em 256×256 WebP). Cada um mexe só na própria pasta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "avatares: ver a própria pasta" on storage.objects for select to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatares: enviar na própria pasta" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatares: trocar na própria pasta" on storage.objects for update to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatares: apagar da própria pasta" on storage.objects for delete to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── Autor do registro financeiro ────────────────────────────────────────
-- FK para perfis (e não auth.users) para a API trazer nome e foto junto com o registro.
alter table public.registros_financeiros
  add column criado_por uuid default auth.uid() references public.perfis (id) on delete set null;
create index on public.registros_financeiros (criado_por) where criado_por is not null;

-- Quem lança é quem está logado (não dá para atribuir a outro); depois de criado, o autor não muda.
-- Sem usuário logado (migração de dados pelo servidor), vale o que veio.
create or replace function private.fixar_autor_registro() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.criado_por := coalesce((select auth.uid()), new.criado_por);
  elsif (select auth.uid()) is not null then
    new.criado_por := old.criado_por;
  end if;
  return new;
end $$;
create trigger fixar_autor_registro before insert or update on public.registros_financeiros
  for each row execute function private.fixar_autor_registro();
revoke all on function private.fixar_autor_registro() from public, anon, authenticated;

-- Registros que já existem (sem gerar "alterou" na auditoria): o autor vem da auditoria ("criou") ou, se vieram de importação, de quem importou.
alter table public.registros_financeiros disable trigger auditar;

update public.registros_financeiros r set criado_por = a.usuario_id
from public.auditoria a
where r.criado_por is null and a.tabela = 'registros_financeiros' and a.acao = 'criou' and a.registro_id = r.id::text
  and exists (select 1 from public.perfis p where p.id = a.usuario_id);

update public.registros_financeiros r set criado_por = h.criado_por
from public.historico_importacoes h
where r.criado_por is null and r.importacao_id = h.id
  and exists (select 1 from public.perfis p where p.id = h.criado_por);

alter table public.registros_financeiros enable trigger auditar;
