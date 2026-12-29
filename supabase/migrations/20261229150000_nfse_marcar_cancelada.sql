-- Marca no Steto uma NFS-e que já foi cancelada no Portal Nacional (o sistema não busca cancelamentos sozinho).
-- O gatilho nfse_proteger_nota impede mudar nota emitida pela API: esta função é a única porta, e só faz
-- emitida → cancelada. SECURITY DEFINER com a mesma regra de empresa do RLS; a auditoria registra o usuário logado.
create or replace function public.nfse_marcar_cancelada(p_nota uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.nfse_notas n set status = 'cancelada'
  where n.id = p_nota and n.status = 'emitida'
    and (n.empresa_id = private.minha_empresa_id() or private.sou_steto_admin());
  if not found then
    raise exception 'Só uma nota emitida pode ser marcada como cancelada.' using errcode = '22023';
  end if;
end $$;

revoke all on function public.nfse_marcar_cancelada(uuid) from public, anon;
grant execute on function public.nfse_marcar_cancelada(uuid) to authenticated;
