-- GPSAndino · Reseñas de huéspedes (tabla public.resenas) · permisos de moderación
-- Correr una vez en Supabase → SQL Editor. Es re-ejecutable.
--
-- Estructura que usa el sitio (ya existe en la base):
--   id, alojamiento_id uuid → properties.id, autor_nombre text, puntuacion int 1-5,
--   comentario text (≤ 280), aprobada boolean, created_at timestamptz
--
-- Esta migración NO cambia nombres de columnas. Hace:
--   1. Validaciones (1 a 5 estrellas, 280 caracteres, nombre de 1 a 60) y la FK a properties.
--   2. Un trigger que fuerza aprobada = false en lo que llega del público.
--   3. RLS (reemplaza las políticas anteriores de resenas):
--        público  → insertar con aprobada = false; leer solo aprobada = true.
--        admin    → leer, aprobar y eliminar todas (panel #duenio → "Reseñas pendientes").
--        dueño    → leer y aprobar las de SUS alojamientos (no eliminar ni editar).

begin;

-- ============================================================
-- 1. Validaciones y clave foránea
-- ============================================================
update public.resenas set aprobada = false where aprobada is null;
alter table public.resenas
  alter column aprobada set default false,
  alter column aprobada set not null,
  alter column created_at set default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'resenas_puntuacion_1a5') then
    alter table public.resenas add constraint resenas_puntuacion_1a5
      check (puntuacion between 1 and 5) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'resenas_comentario_280') then
    alter table public.resenas add constraint resenas_comentario_280
      check (comentario is null or char_length(comentario) <= 280) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'resenas_autor_largo') then
    alter table public.resenas add constraint resenas_autor_largo
      check (autor_nombre is null or char_length(autor_nombre) between 1 and 60) not valid;
  end if;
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

-- Restos de una versión anterior de esta migración (si llegó a correrse)
drop view if exists public.resenas_publicas;
drop view if exists public.resenas_resumen;

-- ============================================================
-- 2. Triggers
-- ============================================================
-- Alta desde la web: siempre sin aprobar, con fecha del servidor y textos recortados.
create or replace function public.resenas_before_insert()
returns trigger language plpgsql as $$
begin
  if public.es_api() and not public.is_admin() then
    new.aprobada := false;
    new.created_at := now();
  end if;
  new.autor_nombre := nullif(btrim(new.autor_nombre), '');
  new.comentario := btrim(new.comentario);
  if public.es_api() and new.autor_nombre is null then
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

-- El dueño solo puede cambiar "aprobada" (no el texto, el autor ni las estrellas).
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
-- 3. RLS (se borran las políticas anteriores de resenas, sean cuales sean)
-- ============================================================
alter table public.resenas enable row level security;

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'resenas' loop
    execute format('drop policy %I on public.resenas', pol.policyname);
  end loop;
end $$;

-- Público: enviar (queda pendiente) …
create policy resenas_insert_publico on public.resenas
  for insert to anon, authenticated
  with check (aprobada = false or public.is_admin());

-- … y leer solo las aprobadas de alojamientos publicados.
create policy resenas_select_publico on public.resenas
  for select to anon, authenticated
  using (
    aprobada and exists (
      select 1 from public.properties p
      where p.id = resenas.alojamiento_id and p.estado_aprobacion = 'aprobado'
    )
  );

-- Moderación: admin todas; dueño las de sus alojamientos (también pendientes).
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

commit;
