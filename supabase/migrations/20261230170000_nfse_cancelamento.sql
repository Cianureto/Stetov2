-- Cancelamento da NFS-e pelo Steto: guarda o comprovante (XML do evento registrado no portal) e quem pediu.
-- Só a Edge Function `nfse` grava em nfse_documentos (a API tem apenas SELECT); vazio nas notas marcadas à mão.
alter table public.nfse_documentos
  add column xml_cancelamento text,
  add column cancelada_em timestamptz,
  add column cancelada_por uuid references auth.users (id) on delete set null;
