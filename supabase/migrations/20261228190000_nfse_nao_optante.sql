-- Clínicas fora do Simples (opSimpNac = 1): a DPS exige o percentual aproximado dos tributos
-- (Lei 12.741/2012), separado em federal, estadual e municipal (grupo pTotTrib).
alter table public.nfse_emitentes
  add column trib_federal numeric(5, 2) check (trib_federal is null or (trib_federal >= 0 and trib_federal < 100)),
  add column trib_estadual numeric(5, 2) check (trib_estadual is null or (trib_estadual >= 0 and trib_estadual < 100)),
  add column trib_municipal numeric(5, 2) check (trib_municipal is null or (trib_municipal >= 0 and trib_municipal < 100));
