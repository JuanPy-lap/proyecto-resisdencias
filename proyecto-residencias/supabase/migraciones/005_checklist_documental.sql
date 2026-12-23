-- =============================================================================
-- Migración 005: checklist documental por unidad.
--   a) Inventario operativo   b) Costo-beneficio   c) Listado de refacciones
-- Cada documento registra por separado, con fecha y usuario:
--   firmado / escaneado / cargado al sistema de la empresa / cargado a carpeta Z
-- y guarda sus archivos (foto o PDF) en un almacenamiento PRIVADO.
-- Reglas (también en la BD, no solo en la app):
--   - No se marca escaneado sin archivo, ni cargado sin firma y sin archivo.
--   - El costo-beneficio se firma solo con las 7 áreas.
--   - La unidad se libera (Espera de Liberación → Proceso) solo con el
--     costo-beneficio firmado.
-- Solo agrega tablas y reglas: no cambia datos existentes.
-- Ejecútala en Supabase → SQL Editor (es idempotente). Requiere la 004.
-- =============================================================================

-- Áreas que firman el costo-beneficio (en una sola junta).
create or replace function public.areas_costo_beneficio() returns text[]
language sql immutable as $$
  select array[
    'Coordinador de atención a cliente',
    'Coordinador operativo',
    'Valuador',
    'Jefe de compras',
    'Gerente administrativo',
    'Gerente operativo',
    'Coordinador de valuaciones'
  ]::text[]
$$;

create table if not exists public.documentos_unidad (
  id                  uuid primary key default gen_random_uuid(),
  unidad_id           uuid not null references public.unidades(id) on delete cascade,
  tipo                text not null check (tipo in ('inventario', 'costo_beneficio', 'refacciones')),
  areas_firmadas      text[] not null default '{}',
  firmado_at          timestamptz,
  firmado_por         text,
  escaneado_at        timestamptz,
  escaneado_por       text,
  cargado_sistema_at  timestamptz,
  cargado_sistema_por text,
  cargado_z_at        timestamptz,
  cargado_z_por       text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (unidad_id, tipo)
);

create table if not exists public.archivos_documento (
  id           uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.documentos_unidad(id) on delete cascade,
  ruta_storage text not null unique,
  nombre       text not null,
  mime         text not null,
  peso_kb      integer not null,
  paginas      integer,
  origen       text not null default 'archivo' check (origen in ('escaner', 'archivo')),
  subido_por   text not null,
  created_at   timestamptz not null default now()
);
create index if not exists archivos_documento_documento_idx on public.archivos_documento(documento_id, created_at desc);

-- Reglas del checklist al marcar o desmarcar pasos.
create or replace function public.validar_documento() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tiene_archivo boolean;
  faltan text[];
begin
  new.updated_at := now();

  if exists (select 1 from unnest(new.areas_firmadas) a where a <> all (public.areas_costo_beneficio())) then
    raise exception 'Área de firma no reconocida.';
  end if;

  if new.tipo = 'costo_beneficio' and new.firmado_at is not null then
    select array_agg(a) into faltan from unnest(public.areas_costo_beneficio()) a where a <> all (new.areas_firmadas);
    if faltan is not null then
      raise exception 'Faltan firmas del costo-beneficio: %.', array_to_string(faltan, ', ');
    end if;
  end if;

  tiene_archivo := exists (select 1 from public.archivos_documento where documento_id = new.id);

  if new.escaneado_at is not null and not tiene_archivo then
    raise exception 'Adjunta el archivo escaneado antes de marcarlo como escaneado.';
  end if;

  if (new.cargado_sistema_at is not null or new.cargado_z_at is not null)
     and (new.firmado_at is null or not tiene_archivo) then
    raise exception 'Para marcarlo como cargado necesita estar firmado y tener el archivo adjunto.';
  end if;

  return new;
end $$;

drop trigger if exists documentos_unidad_validar on public.documentos_unidad;
create trigger documentos_unidad_validar
  before insert or update on public.documentos_unidad
  for each row execute function public.validar_documento();

-- No se puede borrar el último archivo de un documento ya escaneado o cargado.
create or replace function public.validar_borrado_archivo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.archivos_documento where documento_id = old.documento_id)
     and exists (
       select 1 from public.documentos_unidad d
       where d.id = old.documento_id
         and (d.escaneado_at is not null or d.cargado_sistema_at is not null or d.cargado_z_at is not null)
     ) then
    raise exception 'Es el único archivo del documento: primero desmarca escaneado y cargado.';
  end if;
  return old;
end $$;

drop trigger if exists archivos_documento_validar_borrado on public.archivos_documento;
create trigger archivos_documento_validar_borrado
  after delete on public.archivos_documento
  for each row execute function public.validar_borrado_archivo();

-- Fases: además de avanzar de una en una, liberar exige el costo-beneficio firmado.
create or replace function public.validar_fase_unidad() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  fases text[] := array['Ingreso','Espera de Liberación','Proceso','Control de Calidad','Entrega'];
  antes int;
  despues int;
begin
  if tg_op = 'UPDATE' then
    if new.estado_unidad = old.estado_unidad then
      return new;
    end if;
    antes := array_position(fases, old.estado_unidad);
    despues := array_position(fases, new.estado_unidad);
    if despues < antes then
      raise exception 'La unidad ya pasó por «%»: no se puede regresar a «%».', old.estado_unidad, new.estado_unidad;
    end if;
    if despues > antes + 1 then
      raise exception 'Primero registra la fase «%».', fases[antes + 1];
    end if;
    if new.estado_unidad = 'Proceso' and not exists (
      select 1 from public.documentos_unidad
      where unidad_id = new.id and tipo = 'costo_beneficio' and firmado_at is not null
    ) then
      raise exception 'Para liberar la unidad falta el costo-beneficio firmado por todas las áreas.';
    end if;
  end if;
  insert into public.historial_estados (unidad_id, estado, registrado_por)
  values (new.id, new.estado_unidad, coalesce(auth.jwt() ->> 'email', 'sistema'));
  return new;
end $$;

-- Seguridad (RLS): solo usuarios con sesión.
do $$
declare t text;
begin
  foreach t in array array['documentos_unidad', 'archivos_documento'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "autenticados_todo" on public.%I', t);
    execute format('create policy "autenticados_todo" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Almacenamiento privado para los documentos firmados (se abren con enlaces temporales).
insert into storage.buckets (id, name, public)
values ('documentos-unidad', 'documentos-unidad', false)
on conflict (id) do update set public = false;

drop policy if exists "documentos_subir_autenticados" on storage.objects;
create policy "documentos_subir_autenticados" on storage.objects
  for insert to authenticated with check (bucket_id = 'documentos-unidad');

drop policy if exists "documentos_leer_autenticados" on storage.objects;
create policy "documentos_leer_autenticados" on storage.objects
  for select to authenticated using (bucket_id = 'documentos-unidad');

drop policy if exists "documentos_borrar_autenticados" on storage.objects;
create policy "documentos_borrar_autenticados" on storage.objects
  for delete to authenticated using (bucket_id = 'documentos-unidad');
