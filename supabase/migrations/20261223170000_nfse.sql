-- Emissão de NFS-e pelo Sistema Nacional (aba "Notas fiscais").
--
-- nfse_emitentes  clínicas/empresas que emitem nota (cadastro fiscal + certificado A1 no Vault)
-- nfse_tomadores  quem recebe a nota (paciente/empresa), por emitente, para preencher sozinho na próxima
-- nfse_notas      pedidos de nota: rascunho → pronta → emitida | recusada (| cancelada)
-- nfse_documentos XML enviado e XML devolvido (fora da auditoria, para não inflar o log)
--
-- Estas tabelas NÃO são apagadas pela cópia do Base44 (scripts/migracao/base44.mjs) e não dependem
-- das tabelas copiadas (nada de chave estrangeira para empresas_contabeis/clientes).
-- Situação final (emitida/cancelada), número, chave e certificado só mudam pela Edge Function `nfse`
-- (chave de serviço): o navegador não consegue marcar uma nota como emitida.

-- ── Emitentes ───────────────────────────────────────────────────────────
create table public.nfse_emitentes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default private.minha_empresa_id() references public.empresas (id),
  cnpj text not null check (cnpj ~ '^\d{14}$'),
  razao_social text not null check (char_length(razao_social) between 2 and 200),
  nome_fantasia text,
  inscricao_municipal text check (inscricao_municipal is null or char_length(inscricao_municipal) <= 15),
  telefone text,
  email text,
  cep text check (cep is null or cep ~ '^\d{8}$'),
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  codigo_municipio text not null check (codigo_municipio ~ '^\d{7}$'),
  municipio text not null,
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  -- Simples Nacional (opSimpNac): 1 = não optante, 2 = MEI, 3 = ME/EPP.
  op_simples smallint not null check (op_simples in (1, 2, 3)),
  -- Só ME/EPP (regApTribSN): 1 = tributos federais e municipal pelo SN.
  regime_apuracao_sn smallint check (regime_apuracao_sn in (1, 2, 3)),
  regime_especial smallint not null default 0 check (regime_especial in (0, 1, 2, 3, 4, 5, 6, 9)),
  codigo_tributacao_nacional text not null check (codigo_tributacao_nacional ~ '^\d{6}$'),
  codigo_tributacao_municipal text check (codigo_tributacao_municipal is null or codigo_tributacao_municipal ~ '^\d{3}$'),
  codigo_nbs text check (codigo_nbs is null or codigo_nbs ~ '^\d{9}$'),
  -- Alíquota aproximada do Simples (pTotTribSN), exigida para ME/EPP.
  aliquota_simples numeric(5, 2) check (aliquota_simples is null or (aliquota_simples >= 0 and aliquota_simples < 100)),
  descricao_modelo text not null default 'REFERENTE A CONSULTA MEDICA PRESTADA POR {medico} / CRM: {crm} DATA DA CONSULTA: {data}',
  medico_padrao text,
  crm_padrao text,
  ambiente text not null default 'homologacao' check (ambiente in ('homologacao', 'producao')),
  serie_dps integer not null default 1 check (serie_dps between 1 and 49999),
  proximo_dps_homologacao bigint not null default 1,
  proximo_dps_producao bigint not null default 1,
  certificado_secret_id uuid,
  certificado_titular text,
  certificado_validade timestamptz,
  certificado_enviado_em timestamptz,
  status text not null default 'ativo' check (status in ('ativo', 'inativo')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (empresa_id, cnpj)
);

-- ── Tomadores ───────────────────────────────────────────────────────────
create table public.nfse_tomadores (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default private.minha_empresa_id() references public.empresas (id),
  emitente_id uuid not null references public.nfse_emitentes (id) on delete cascade,
  documento text not null check (documento ~ '^(\d{11}|\d{14})$'),
  nome text not null check (char_length(nome) between 2 and 300),
  email text,
  telefone text,
  cep text check (cep is null or cep ~ '^\d{8}$'),
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  codigo_municipio text check (codigo_municipio is null or codigo_municipio ~ '^\d{7}$'),
  municipio text,
  uf text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (emitente_id, documento)
);

-- ── Notas ───────────────────────────────────────────────────────────────
create table public.nfse_notas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default private.minha_empresa_id() references public.empresas (id),
  emitente_id uuid not null references public.nfse_emitentes (id),
  tomador_id uuid references public.nfse_tomadores (id) on delete set null,
  -- Cópia do tomador no momento do pedido (a nota não muda se o cadastro mudar depois).
  tomador_documento text not null check (tomador_documento ~ '^(\d{11}|\d{14})$'),
  tomador_nome text not null check (char_length(tomador_nome) between 2 and 300),
  tomador_email text,
  tomador_cep text check (tomador_cep is null or tomador_cep ~ '^\d{8}$'),
  tomador_logradouro text,
  tomador_numero text,
  tomador_complemento text,
  tomador_bairro text,
  tomador_codigo_municipio text check (tomador_codigo_municipio is null or tomador_codigo_municipio ~ '^\d{7}$'),
  tomador_municipio text,
  tomador_uf text,
  data_servico date not null,
  competencia date not null,
  valor numeric(14, 2) not null check (valor > 0),
  descricao text not null check (char_length(descricao) between 1 and 2000),
  observacao text,
  origem text not null default 'manual' check (origem in ('manual', 'whatsapp', 'planilha')),
  status text not null default 'rascunho' check (status in ('rascunho', 'pronta', 'enviando', 'emitida', 'recusada', 'cancelada')),
  ambiente text check (ambiente in ('homologacao', 'producao')),
  serie_dps integer,
  numero_dps bigint,
  id_dps text,
  chave_acesso text,
  numero_nfse text,
  emitida_em timestamptz,
  erros jsonb,
  criado_por uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index nfse_notas_emitente_status on public.nfse_notas (emitente_id, status, created_at desc);
create unique index nfse_notas_id_dps on public.nfse_notas (id_dps) where id_dps is not null;

create table public.nfse_documentos (
  nota_id uuid primary key references public.nfse_notas (id) on delete cascade,
  empresa_id uuid not null references public.empresas (id),
  xml_dps text,
  xml_nfse text,
  updated_at timestamptz not null default now()
);

-- ── RLS, updated_at e auditoria ─────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['nfse_emitentes', 'nfse_tomadores', 'nfse_notas', 'nfse_documentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "isolamento por empresa" on public.%I for all to authenticated
      using (empresa_id = (select private.minha_empresa_id()) or (select private.sou_steto_admin()))
      with check (empresa_id = (select private.minha_empresa_id()) or (select private.sou_steto_admin()))', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
  end loop;
  foreach t in array array['nfse_emitentes', 'nfse_tomadores', 'nfse_notas'] loop
    execute format('create trigger auditar after insert or update or delete on public.%I for each row execute function private.auditar()', t);
  end loop;
end $$;

-- O XML só é gravado pela Edge Function; pela API, só leitura.
revoke all on public.nfse_documentos from anon, authenticated;
grant select on public.nfse_documentos to authenticated;
revoke all on public.nfse_emitentes, public.nfse_tomadores, public.nfse_notas from anon;
revoke truncate, references, trigger on public.nfse_emitentes, public.nfse_tomadores, public.nfse_notas from authenticated;

-- ── Proteções (valem para quem não é a chave de serviço) ────────────────
-- Funções SECURITY INVOKER de propósito: current_user diz quem está chamando.
create or replace function private.nfse_proteger_emitente() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then return new; end if;
  if tg_op = 'INSERT' then
    new.certificado_secret_id := null; new.certificado_titular := null;
    new.certificado_validade := null; new.certificado_enviado_em := null;
    new.proximo_dps_homologacao := 1; new.proximo_dps_producao := 1;
  else
    new.certificado_secret_id := old.certificado_secret_id; new.certificado_titular := old.certificado_titular;
    new.certificado_validade := old.certificado_validade; new.certificado_enviado_em := old.certificado_enviado_em;
    new.proximo_dps_homologacao := old.proximo_dps_homologacao; new.proximo_dps_producao := old.proximo_dps_producao;
    -- Trocar CNPJ invalidaria o certificado e a numeração: cadastre outro emitente.
    if new.cnpj is distinct from old.cnpj and old.certificado_secret_id is not null then
      raise exception 'Este emitente já tem certificado: o CNPJ não pode mudar.' using errcode = '22023';
    end if;
    -- Produção só depois do certificado.
    if new.ambiente = 'producao' and old.certificado_secret_id is null then
      raise exception 'Envie o certificado e teste a emissão antes de passar para produção.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger nfse_proteger_emitente before insert or update on public.nfse_emitentes
  for each row execute function private.nfse_proteger_emitente();

create or replace function private.nfse_proteger_nota() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.status in ('enviando', 'emitida', 'cancelada') then
      raise exception 'Nota enviada ao portal não pode ser apagada.' using errcode = '22023';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status in ('enviando', 'emitida', 'cancelada') then
    raise exception 'Nota já enviada ao portal não pode ser alterada.' using errcode = '22023';
  end if;
  if new.status not in ('rascunho', 'pronta') then
    raise exception 'Situação inválida.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.emitente_id is distinct from old.emitente_id then
    raise exception 'A clínica emitente não pode mudar depois de criada a nota.' using errcode = '22023';
  end if;
  -- Campos do portal ficam como estavam (vazios na criação).
  if tg_op = 'INSERT' then
    new.ambiente := null; new.serie_dps := null; new.numero_dps := null; new.id_dps := null;
    new.chave_acesso := null; new.numero_nfse := null; new.emitida_em := null; new.erros := null;
    new.criado_por := (select auth.uid());
  else
    new.ambiente := old.ambiente; new.serie_dps := old.serie_dps; new.numero_dps := old.numero_dps; new.id_dps := old.id_dps;
    new.chave_acesso := old.chave_acesso; new.numero_nfse := old.numero_nfse; new.emitida_em := old.emitida_em;
    new.criado_por := old.criado_por;
    -- Editou uma recusada: o erro antigo some.
    if old.status = 'recusada' then new.erros := null; else new.erros := old.erros; end if;
  end if;
  return new;
end $$;
create trigger nfse_proteger_nota before insert or update or delete on public.nfse_notas
  for each row execute function private.nfse_proteger_nota();

-- Nota da mesma empresa do emitente e tomador do mesmo emitente.
create or replace function private.nfse_conferir_vinculos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.nfse_emitentes e where e.id = new.emitente_id and e.empresa_id = new.empresa_id) then
    raise exception 'A clínica escolhida é de outra empresa.' using errcode = '23503';
  end if;
  if tg_table_name = 'nfse_notas' and new.tomador_id is not null
     and not exists (select 1 from public.nfse_tomadores t where t.id = new.tomador_id and t.emitente_id = new.emitente_id) then
    raise exception 'O tomador escolhido é de outra clínica.' using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function private.nfse_conferir_vinculos() from public, anon, authenticated;
create trigger nfse_conferir_vinculos before insert or update on public.nfse_notas
  for each row execute function private.nfse_conferir_vinculos();
create trigger nfse_conferir_vinculos before insert or update on public.nfse_tomadores
  for each row execute function private.nfse_conferir_vinculos();

-- ── Funções só da chave de serviço (Edge Function nfse) ─────────────────
-- Reserva o próximo número da DPS (atômico).
create or replace function public.nfse_reservar_numero(p_emitente uuid, p_ambiente text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if p_ambiente = 'producao' then
    update public.nfse_emitentes set proximo_dps_producao = proximo_dps_producao + 1
      where id = p_emitente returning proximo_dps_producao - 1 into v;
  else
    update public.nfse_emitentes set proximo_dps_homologacao = proximo_dps_homologacao + 1
      where id = p_emitente returning proximo_dps_homologacao - 1 into v;
  end if;
  if v is null then raise exception 'Emitente não encontrado.'; end if;
  return v;
end $$;

-- Guarda o certificado (PFX em base64 + senha, como JSON) no Vault; troca o anterior.
create or replace function public.nfse_guardar_certificado(p_emitente uuid, p_conteudo text, p_titular text, p_validade timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_antigo uuid; v_novo uuid;
begin
  select certificado_secret_id into v_antigo from public.nfse_emitentes where id = p_emitente for update;
  if not found then raise exception 'Emitente não encontrado.'; end if;
  v_novo := vault.create_secret(p_conteudo, 'nfse_cert_' || p_emitente::text || '_' || extract(epoch from now())::bigint, 'Certificado A1 do emitente de NFS-e');
  update public.nfse_emitentes set certificado_secret_id = v_novo, certificado_titular = p_titular,
    certificado_validade = p_validade, certificado_enviado_em = now() where id = p_emitente;
  if v_antigo is not null then delete from vault.secrets where id = v_antigo; end if;
end $$;

create or replace function public.nfse_ler_certificado(p_emitente uuid)
returns text language sql security definer set search_path = '' as $$
  select s.decrypted_secret from public.nfse_emitentes e join vault.decrypted_secrets s on s.id = e.certificado_secret_id
  where e.id = p_emitente;
$$;

revoke all on function public.nfse_reservar_numero(uuid, text) from public, anon, authenticated;
revoke all on function public.nfse_guardar_certificado(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.nfse_ler_certificado(uuid) from public, anon, authenticated;
grant execute on function public.nfse_reservar_numero(uuid, text) to service_role;
grant execute on function public.nfse_guardar_certificado(uuid, text, text, timestamptz) to service_role;
grant execute on function public.nfse_ler_certificado(uuid) to service_role;
