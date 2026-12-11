-- GPSAndino · Reseñas de huéspedes (tabla public.resenas)
-- Correr una vez en Supabase → SQL Editor. Es re-ejecutable.
--
-- La tabla resenas ya existía con: id, alojamiento_id (uuid), puntuacion, comentario,
-- aprobada, created_at. Esta migración:
--   1. Agrega nombre_huesped y valida los datos (1 a 5 estrellas, 280 caracteres).
--   2. Asegura la clave foránea alojamiento_id → public.properties(id).
--   3. Cierra la tabla con RLS: el público solo PUEDE ENVIAR reseñas (siempre quedan
--      sin aprobar); no puede leer la tabla directamente.
--   4. Publica dos vistas de solo lectura para el catálogo:
--        resenas_publicas → como máximo 10 aprobadas por alojamiento, las más recientes.
--        resenas_resumen  → promedio y cantidad de aprobadas por alojamiento.
--   5. Moderación: el admin aprueba o elimina cualquiera; el dueño puede aprobar las
--      de sus alojamientos (no eliminarlas, para que no pueda borrar las negativas).

begin;

-- ============================================================
-- 1. Columnas y validaciones
-- ============================================================
alter table public.resenas add column if not exists nombre_huesped text;

update public.resenas set aprobada = false where aprobada is null;
alter table public.resenas
  alter column aprobada set default false,
  alter column aprobada set not null,
  alter column created_at set default now(),
  alter column comentario drop not null;   -- se puede puntuar sin escribir

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'resenas_puntuacion_1a5') then
    alter table public.resenas add constraint resenas_puntuacion_1a5
      check (puntuacion between 1 and 5 and puntuacion = trunc(puntuacion)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'resenas_comentario_280') then
    alter table public.resenas add constraint resenas_comentario_280
      check (comentario is null or char_length(comentario) <= 280) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'resenas_nombre_largo') then
    alter table public.resenas add constraint resenas_nombre_largo
      check (nombre_huesped is null or char_length(nombre_huesped) between 1 and 60) not valid;
  end if;

  -- ============================================================
  -- 2. Clave foránea a properties (si no había ninguna)
  -- ============================================================
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.resenas'::regclass and contype = 'f'
      and confrelid = 'public.properties'::regclass
  ) then
    alter table public.resenas add constraint resenas_alojamiento_id_fkey
      foreign key (alojamiento_id) references public.properties(id) on delete cascade not valid;
  end if;
end $$;

create index if not exists resenas_alojamiento_fecha
  on public.resenas (alojamiento_id, aprobada, created_at desc);

-- ============================================================
-- 3. Triggers: lo que llega desde la web
-- ============================================================
-- Alta: siempre sin aprobar, fecha del servidor y textos recortados.
create or replace function public.resenas_before_insert()
returns trigger language plpgsql as $$
begin
  if public.es_api() and not public.is_admin() then
    new.aprobada := false;
    new.created_at := now();
  end if;
  new.nombre_huesped := nullif(btrim(new.nombre_huesped), '');
  new.comentario := nullif(btrim(new.comentario), '');
  if public.es_api() and new.nombre_huesped is null then
    raise exception 'GPSAndino: escribí tu nombre para dejar la reseña.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.properties p
                 where p.id = new.alojamiento_id and p.estado_aprobacion = 'aprobado') then
    raise exception 'GPSAndino: este alojamiento no está publicado.' using errcode = '23503';
  end if;
  return new;
end $$;

drop trigger if exists resenas_before_insert on public.resenas;
create trigger resenas_before_insert
  before insert on public.resenas
  for each row execute function public.resenas_before_insert();

-- Edición: el dueño solo puede cambiar "aprobada" (no el texto ni las estrellas).
create or replace function public.resenas_guard_update()
returns trigger language plpgsql as $$
begin
  if not public.es_api() or public.is_admin() then
    return new;
  end if;
  if (to_jsonb(new) - 'aprobada') is distinct from (to_jsonb(old) - 'aprobada') then
    raise exception 'GPSAndino: desde el panel solo se puede aprobar la reseña, no editarla.'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists resenas_guard_update on public.resenas;
create trigger resenas_guard_update
  before update on public.resenas
  for each row execute function public.resenas_guard_update();

-- ============================================================
-- 4. RLS (se borran las políticas anteriores, sean cuales sean)
-- ============================================================
alter table public.resenas enable row level security;

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'resenas' loop
    execute format('drop policy %I on public.resenas', pol.policyname);
  end loop;
end $$;

-- Cualquiera envía; queda pendiente (el trigger lo fuerza igual).
create policy resenas_insert_publico on public.resenas
  for insert to anon, authenticated
  with check (aprobada = false or public.is_admin());

-- Leer la tabla: solo el admin y el dueño del alojamiento (el público usa las vistas).
create policy resenas_select_moderacion on public.resenas
  for select to authenticated
  using (public.is_admin() or public.owns_property(alojamiento_id));

create policy resenas_update_moderacion on public.resenas
  for update to authenticated
  using (public.is_admin() or public.owns_property(alojamiento_id))
  with check (public.is_admin() or public.owns_property(alojamiento_id));

create policy resenas_delete_admin on public.resenas
  for delete to authenticated
  using (public.is_admin());

-- ============================================================
-- 5. Vistas públicas (corren con permisos del dueño de la vista: no exponen pendientes)
-- ============================================================
drop view if exists public.resenas_publicas;
create view public.resenas_publicas as
  select id, alojamiento_id, nombre_huesped, puntuacion, comentario, created_at
  from (
    select r.id, r.alojamiento_id, r.nombre_huesped, r.puntuacion, r.comentario, r.created_at,
           row_number() over (partition by r.alojamiento_id order by r.created_at desc, r.id) as n
    from public.resenas r
    join public.properties p on p.id = r.alojamiento_id and p.estado_aprobacion = 'aprobado'
    where r.aprobada
  ) x
  where n <= 10;   -- nunca más de 10 por alojamiento

drop view if exists public.resenas_resumen;
create view public.resenas_resumen as
  select r.alojamiento_id,
         count(*)::int                         as total,
         round(avg(r.puntuacion)::numeric, 1)  as promedio
  from public.resenas r
  join public.properties p on p.id = r.alojamiento_id and p.estado_aprobacion = 'aprobado'
  where r.aprobada
  group by r.alojamiento_id;

revoke all on public.resenas_publicas, public.resenas_resumen from anon, authenticated;
grant select on public.resenas_publicas, public.resenas_resumen to anon, authenticated;

commit;
