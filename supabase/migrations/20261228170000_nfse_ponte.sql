-- Ponte NFS-e: o portal pede o certificado numa renegociação TLS que o Deno não faz, então a Edge Function
-- "nfse" conecta pela função em Node na Vercel (api/nfse-portal.ts). As duas se autenticam por um segredo
-- gerado aqui e guardado no Vault (a Vercel recebe o mesmo valor na variável PONTE_NFSE_SEGREDO).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'nfse_ponte_segredo', 'Segredo da ponte NFS-e (Edge Function nfse -> Vercel api/nfse-portal)')
where not exists (select 1 from vault.secrets where name = 'nfse_ponte_segredo');

create or replace function public.nfse_segredo_ponte()
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'nfse_ponte_segredo';
$$;

revoke all on function public.nfse_segredo_ponte() from public, anon, authenticated;
grant execute on function public.nfse_segredo_ponte() to service_role;
