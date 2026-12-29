-- Médicos da clínica, um por linha ("Dra. Nome Completo, CRM 0000-CE"): a planilha traz só "DRA NOME" e a
-- descrição da nota sai com o nome completo e o CRM.
alter table public.nfse_emitentes add column medicos text check (char_length(medicos) <= 5000);
