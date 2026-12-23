-- =============================================================================
-- Migración 006: baja y pérdida total (PT) en cualquier etapa.
-- - Se exige justificación y el nombre del supervisor que autorizó.
-- - Queda registrado quién lo hizo y cuándo (tabla movimientos_baja).
-- - Nunca se borra el expediente; se puede reactivar con justificación.
-- - Mientras esté de baja o en PT no puede cambiar de fase.
-- Las PT registradas antes de esta migración NO se modifican: la app las
-- muestra en el historial tal como están (pt_fecha / pt_motivo).
-- Ejecútala en Supabase → SQL Editor (es idempotente). Requiere la 005.
-- =============================================================================

alter table public.unidades add column if not exists pt_autorizo text;
alter table public.unidades add column if not exists baja_fecha timestamptz;
alter table public.unidades add column if not exists baja_justificacion text;
alter table public.unidades add column if not exists baja_autorizo text;
alter table public.unidades add column if not exists baja_registrado_por text;
create index if not exists unidades_baja_idx on public.unidades(baja_fecha) where baja_fecha is not null;

create table if not exists public.movimientos_baja (
  id             uuid primary key default gen_random_uuid(),
  unidad_id      uuid not null references public.unidades(id) on delete cascade,
  tipo           text not null check (tipo in ('baja', 'pt', 'reactivacion')),
  justificacion  text not null check (length(trim(justificacion)) > 0),
  autorizo       text,
  registrado_por text not null,
  created_at     timestamptz not null default now()
);
create index if not exists movimientos_baja_unidad_idx on public.movimientos_baja(unidad_id, created_at);

alter table public.movimientos_baja enable row level security;
drop policy if exists "autenticados_todo" on public.movimientos_baja;
create policy "autenticados_todo" on public.movimientos_baja for all to authenticated using (true) with check (true);

-- Dar de baja o mandar a PT (en una sola transacción: cambio + historial).
create or replace function public.registrar_baja(p_unidad uuid, p_tipo text, p_justificacion text, p_autorizo text)
returns public.unidades
language plpgsql set search_path = public as $$
declare
  u public.unidades;
  usuario text := coalesce(auth.jwt() ->> 'email', 'sistema');
begin
  if p_tipo not in ('baja', 'pt') then
    raise exception 'Tipo no válido: usa baja o pt.';
  end if;
  if length(trim(coalesce(p_justificacion, ''))) = 0 then
    raise exception 'Escribe la justificación.';
  end if;
  if length(trim(coalesce(p_autorizo, ''))) = 0 then
    raise exception 'Indica el supervisor que autorizó.';
  end if;

  select * into u from public.unidades where id = p_unidad for update;
  if not found then
    raise exception 'La unidad no existe.';
  end if;
  if u.pt_fecha is not null or u.baja_fecha is not null then
    raise exception 'La unidad ya está dada de baja o en PT.';
  end if;

  if p_tipo = 'pt' then
    update public.unidades
      set pt_fecha = now(), pt_motivo = trim(p_justificacion), pt_autorizo = trim(p_autorizo), pt_registrado_por = usuario
      where id = p_unidad returning * into u;
  else
    update public.unidades
      set baja_fecha = now(), baja_justificacion = trim(p_justificacion), baja_autorizo = trim(p_autorizo), baja_registrado_por = usuario
      where id = p_unidad returning * into u;
  end if;

  insert into public.movimientos_baja (unidad_id, tipo, justificacion, autorizo, registrado_por)
  values (p_unidad, p_tipo, trim(p_justificacion), trim(p_autorizo), usuario);
  return u;
end $$;

-- Reactivar una unidad de baja o PT (queda en el historial con su justificación).
create or replace function public.reactivar_unidad(p_unidad uuid, p_justificacion text)
returns public.unidades
language plpgsql set search_path = public as $$
declare
  u public.unidades;
  usuario text := coalesce(auth.jwt() ->> 'email', 'sistema');
begin
  if length(trim(coalesce(p_justificacion, ''))) = 0 then
    raise exception 'Escribe la justificación para reactivar.';
  end if;
  select * into u from public.unidades where id = p_unidad for update;
  if not found then
    raise exception 'La unidad no existe.';
  end if;
  if u.pt_fecha is null and u.baja_fecha is null then
    raise exception 'La unidad no está dada de baja ni en PT.';
  end if;

  update public.unidades
    set pt_fecha = null, pt_motivo = null, pt_autorizo = null, pt_registrado_por = null,
        baja_fecha = null, baja_justificacion = null, baja_autorizo = null, baja_registrado_por = null
    where id = p_unidad returning * into u;

  insert into public.movimientos_baja (unidad_id, tipo, justificacion, registrado_por)
  values (p_unidad, 'reactivacion', trim(p_justificacion), usuario);
  return u;
end $$;

grant execute on function public.registrar_baja(uuid, text, text, text) to authenticated;
grant execute on function public.reactivar_unidad(uuid, text) to authenticated;

-- Fases: una unidad de baja o en PT no cambia de fase (se conserva la regla de liberación).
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
    if old.pt_fecha is not null or old.baja_fecha is not null then
      raise exception 'La unidad está dada de baja o en PT: reactívala antes de cambiar de fase.';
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
