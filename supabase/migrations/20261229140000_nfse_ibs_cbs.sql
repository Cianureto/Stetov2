-- IBS/CBS na DPS (grupo IBSCBS): classificação tributária (cClassTrib) e indicador da operação (cIndOp) da clínica.
-- O CST não é guardado: são os 3 primeiros dígitos do cClassTrib. Os dois campos andam juntos.
alter table public.nfse_emitentes
  add column classificacao_ibs_cbs text check (classificacao_ibs_cbs is null or classificacao_ibs_cbs ~ '^\d{6}$'),
  add column indicador_operacao text check (indicador_operacao is null or indicador_operacao ~ '^\d{6}$'),
  add constraint nfse_emitentes_ibs_cbs_completo check ((classificacao_ibs_cbs is null) = (indicador_operacao is null));

-- RISUS: os mesmos códigos da NFS-e nº 1, emitida no site do Emissor Nacional.
update public.nfse_emitentes set classificacao_ibs_cbs = '200029', indicador_operacao = '030101' where cnpj = '35324275000165';
