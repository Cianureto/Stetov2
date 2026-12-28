-- 1) Faturamento das clínicas: NFS-e emitidas em produção, somadas por mês da competência.
--    Só administradores (o RLS por empresa continua valendo: security invoker).
create or replace function public.nfse_faturamento(p_ano int)
returns table (emitente_id uuid, mes int, quantidade bigint, total numeric)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.perfis p where p.id = auth.uid() and p.papel = 'admin' and p.ativo) then
    raise exception 'Só administradores veem o faturamento.' using errcode = '42501';
  end if;
  return query
    select n.emitente_id, extract(month from n.competencia)::int, count(*), sum(n.valor)
    from public.nfse_notas n
    where n.status = 'emitida' and n.ambiente = 'producao'
      and n.competencia >= make_date(p_ano, 1, 1) and n.competencia < make_date(p_ano + 1, 1, 1)
    group by 1, 2;
end $$;

revoke all on function public.nfse_faturamento(int) from public, anon;
grant execute on function public.nfse_faturamento(int) to authenticated;

-- 2) Resumo diário por e-mail (Edge Function "avisos", via Resend), chamado pelo pg_cron.
--    A chamada se autentica com um segredo gerado aqui e guardado no Vault.
create extension if not exists pg_net;
create extension if not exists pg_cron;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'avisos_segredo', 'Segredo da chamada agendada da Edge Function avisos')
where not exists (select 1 from vault.secrets where name = 'avisos_segredo');

create or replace function public.avisos_segredo()
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'avisos_segredo';
$$;

revoke all on function public.avisos_segredo() from public, anon, authenticated;
grant execute on function public.avisos_segredo() to service_role;

-- Todo dia às 8h de Brasília (11h UTC).
select cron.schedule('resumo-diario-avisos', '0 11 * * *', $cron$
  select net.http_post(
    url := 'https://jjnkthegnxhfxsnbsmbe.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos-segredo', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_segredo')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$cron$);
