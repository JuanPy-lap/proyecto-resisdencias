-- =============================================================================
-- Migración 004: año modelo y datos que pide la ficha de reparación.
-- Solo agrega columnas vacías: no cambia ningún dato de las unidades existentes.
-- La validación del VIN (17 caracteres, sin I/O/Q) se hace en la app para no
-- rechazar los VIN que ya estaban capturados.
-- Ejecútala en Supabase → SQL Editor (es idempotente). Requiere la 003.
-- =============================================================================

alter table public.unidades add column if not exists anio_modelo smallint;
alter table public.unidades add column if not exists siniestro text;
alter table public.unidades add column if not exists aseguradora text;
alter table public.unidades add column if not exists placa text;
alter table public.unidades add column if not exists color text;

do $$ begin
  alter table public.unidades add constraint unidades_anio_modelo_check check (anio_modelo between 1980 and 2100);
exception when duplicate_object then null;
end $$;
