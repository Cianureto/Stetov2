-- Correções da auditoria de segurança (run-1, 2026-12-03).

-- 1) Referências entre cadastros só dentro da mesma empresa.
--    O RLS confere só o empresa_id da própria linha; as chaves estrangeiras não. Sem isto, um usuário da
--    empresa A podia apontar um registro/vínculo para um cliente/prestador da empresa B (bloqueando exclusões
--    e vínculos da B). Argumentos do gatilho: pares (coluna, tabela referenciada).
create or replace function private.conferir_mesma_empresa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_linha jsonb := to_jsonb(new);
  v_id uuid;
  v_empresa uuid;
begin
  for i in 0 .. tg_nargs / 2 - 1 loop
    v_id := (v_linha ->> tg_argv[i * 2])::uuid;
    continue when v_id is null;
    execute format('select empresa_id from public.%I where id = $1', tg_argv[i * 2 + 1]) into v_empresa using v_id;
    if v_empresa is not null and v_empresa is distinct from new.empresa_id then
      raise exception 'O cadastro escolhido (%) é de outra empresa.', tg_argv[i * 2] using errcode = '23503';
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.conferir_mesma_empresa() from public, anon, authenticated;

create trigger mesma_empresa before insert or update on public.registros_financeiros
  for each row execute function private.conferir_mesma_empresa(
    'cliente_id', 'clientes', 'prestador_id', 'prestadores', 'empresa_contabil_id', 'empresas_contabeis', 'importacao_id', 'historico_importacoes');
create trigger mesma_empresa before insert or update on public.prestador_clientes
  for each row execute function private.conferir_mesma_empresa('prestador_id', 'prestadores', 'cliente_id', 'clientes');
create trigger mesma_empresa before insert or update on public.prestador_empresas_contabeis
  for each row execute function private.conferir_mesma_empresa('prestador_id', 'prestadores', 'empresa_contabil_id', 'empresas_contabeis');
create trigger mesma_empresa before insert or update on public.subcategorias_contas
  for each row execute function private.conferir_mesma_empresa('categoria_id', 'categorias_contas');
create trigger mesma_empresa before insert or update on public.contas
  for each row execute function private.conferir_mesma_empresa(
    'categoria_id', 'categorias_contas', 'subcategoria_id', 'subcategorias_contas', 'empresa_contabil_id', 'empresas_contabeis');
create trigger mesma_empresa before insert or update on public.clientes
  for each row execute function private.conferir_mesma_empresa('importacao_id', 'historico_importacoes');
create trigger mesma_empresa before insert or update on public.prestadores
  for each row execute function private.conferir_mesma_empresa('importacao_id', 'historico_importacoes');
create trigger mesma_empresa before insert or update on public.empresas_contabeis
  for each row execute function private.conferir_mesma_empresa('importacao_id', 'historico_importacoes');

-- 2) Auditoria: o "quem" vem do e-mail do perfil (fixo), não do e-mail de login (que o próprio usuário
--    pode trocar no Supabase Auth). Sem perfil (chave de serviço, operações internas), usa o de login.
create or replace function private.auditar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_antes jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_depois jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_linha jsonb := coalesce(v_depois, v_antes);
begin
  -- Alteração que só mexeu em updated_at não vale registro.
  if tg_op = 'UPDATE' and (v_antes - 'updated_at') = (v_depois - 'updated_at') then
    return new;
  end if;
  insert into public.auditoria (empresa_id, usuario_id, usuario_email, tabela, registro_id, acao, antes, depois)
  values (
    coalesce((v_linha ->> 'empresa_id')::uuid, case when tg_table_name = 'empresas' then (v_linha ->> 'id')::uuid end),
    auth.uid(),
    coalesce((select p.email::text from public.perfis p where p.id = auth.uid()), (select u.email from auth.users u where u.id = auth.uid())),
    tg_table_name,
    coalesce(v_linha ->> 'id', concat_ws(':', v_linha ->> 'prestador_id', v_linha ->> 'cliente_id', v_linha ->> 'empresa_contabil_id')),
    case tg_op when 'INSERT' then 'criou' when 'UPDATE' then 'alterou' else 'excluiu' end,
    v_antes,
    v_depois
  );
  return coalesce(new, old);
end $$;

-- 3) Pedido de acesso: dois pedidos simultâneos do mesmo e-mail não podem dar erro 23505 (o erro só
--    aparecia quando o e-mail NÃO tinha conta, revelando isso). Corpo igual ao anterior, com
--    "on conflict do nothing" no insert final.
create or replace function public.solicitar_acesso(p_nome text, p_email text, p_telefone text default null, p_mensagem text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_cabecalhos json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_ip text := coalesce(
    nullif(v_cabecalhos ->> 'cf-connecting-ip', ''),
    nullif(btrim(split_part(v_cabecalhos ->> 'x-forwarded-for', ',', 1)), ''),
    nullif(v_cabecalhos ->> 'x-real-ip', ''),
    'desconhecido'
  );
  v_empresa uuid;
begin
  -- Limpa o que já não conta para limite nenhum (mais de 1 dia).
  delete from private.tentativas_pedido_acesso where criado_em < now() - interval '1 day';

  if (select count(*) from private.tentativas_pedido_acesso where ip = v_ip and criado_em > now() - interval '1 hour') >= 3
     or (select count(*) from private.tentativas_pedido_acesso where ip = v_ip) >= 10 then
    raise exception 'Você já enviou vários pedidos. Tente de novo mais tarde.' using errcode = 'P0429';
  end if;
  if (select count(*) from private.tentativas_pedido_acesso where criado_em > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos pedidos de acesso agora. Tente de novo em alguns minutos.' using errcode = 'P0429';
  end if;

  insert into private.tentativas_pedido_acesso (ip) values (v_ip);

  if char_length(v_nome) < 2 or char_length(v_nome) > 120 then
    raise exception 'Informe o seu nome.' using errcode = '22023';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' or char_length(v_email) > 200 then
    raise exception 'Informe um e-mail válido.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_telefone, '')) > 30 or char_length(coalesce(p_mensagem, '')) > 500 then
    raise exception 'Texto longo demais.' using errcode = '22023';
  end if;

  -- Já tem conta ou já tem pedido em aberto: não faz nada (e não conta isso a quem pediu).
  if exists (select 1 from auth.users u where lower(u.email) = v_email)
     or exists (select 1 from public.solicitacoes_acesso s where s.email = v_email::extensions.citext and s.status = 'pendente') then
    return;
  end if;

  select id into v_empresa from public.empresas where is_steto order by created_at limit 1;
  if v_empresa is null then
    raise exception 'Pedidos de acesso indisponíveis no momento.' using errcode = 'P0001';
  end if;

  insert into public.solicitacoes_acesso (empresa_id, nome, email, telefone, mensagem)
  values (v_empresa, v_nome, v_email, nullif(btrim(p_telefone), ''), nullif(btrim(p_mensagem), ''))
  on conflict (email) where status = 'pendente' do nothing;
end
$$;

revoke all on function public.solicitar_acesso(text, text, text, text) from public;
grant execute on function public.solicitar_acesso(text, text, text, text) to anon, authenticated;

-- 4) Privilégios que a API nunca usa.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
