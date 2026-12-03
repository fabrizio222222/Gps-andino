-- GPSAndino · Rol Dueño (owner) separado de turistas y administración
-- Correr una vez en Supabase → SQL Editor (ver supabase/README.md).
-- Es re-ejecutable: usa "if not exists" / "create or replace" y recrea las políticas.
--
-- Modelo:
--   turistas  → sin cuenta (rol "anon"): ven el catálogo, envían consultas.
--   owner     → cuenta invitada con profiles.role = 'owner': ve y modifica SOLO lo suyo.
--   admin     → profiles.role = 'admin': todo.
-- La seguridad está en RLS + triggers; los filtros del navegador son solo comodidad.

begin;

create extension if not exists btree_gist;

-- ============================================================
-- Perfiles y rol
-- ============================================================
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  role         text check (role in ('owner', 'admin')),   -- null = cuenta sin permisos
  display_name text,
  created_at   timestamptz not null default now()
);

-- Cada usuario nuevo de Auth recibe un perfil SIN rol; el admin se lo asigna.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', new.email))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Usuarios que ya existían
insert into public.profiles (id, display_name)
select id, email from auth.users
on conflict (id) do nothing;

-- Vínculo cabaña → dueño (va antes de las funciones que lo usan)
alter table public.properties
  add column if not exists owner_id uuid references public.profiles(id) on delete set null;
create index if not exists properties_owner_id_idx on public.properties (owner_id);

-- ============================================================
-- Funciones de apoyo (security definer: leen sin pasar por RLS, sin recursión)
-- ============================================================
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create or replace function public.owns_property(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_role() in ('owner', 'admin')
     and exists (select 1 from public.properties where id = pid and owner_id = auth.uid())
$$;

-- true si la petición viene de la API pública (clave anon o usuario logueado).
-- En el SQL Editor o con service_role devuelve false: ahí no aplican las restricciones.
create or replace function public.es_api()
returns boolean language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', ''
  ) in ('anon', 'authenticated')
$$;

-- ============================================================
-- properties: RLS
-- ============================================================
alter table public.properties enable row level security;

-- Se reemplazan TODAS las políticas previas de properties (incluida la que dejaba
-- a cualquier visitante modificar filas) por las de abajo.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'properties' loop
    execute format('drop policy %I on public.properties', p.policyname);
  end loop;
end $$;

-- Catálogo público
create policy properties_select_all on public.properties
  for select using (true);

-- Dueño: solo sus cabañas. Admin: todas.
create policy properties_update_owner on public.properties
  for update to authenticated
  using (public.owns_property(id) or public.is_admin())
  with check (public.owns_property(id) or public.is_admin());

-- "Modo prueba" del catálogo: cualquiera puede cambiar la cabaña de prueba
-- (el trigger de abajo limita el cambio a is_available).
create policy properties_update_test on public.properties
  for update to anon, authenticated
  using (is_test_property) with check (is_test_property);

create policy properties_insert_admin on public.properties
  for insert to authenticated with check (public.is_admin());
create policy properties_delete_admin on public.properties
  for delete to authenticated using (public.is_admin());

-- Columnas que solo un admin puede tocar, y límite del acceso de prueba.
create or replace function public.guard_properties_update()
returns trigger language plpgsql as $$
begin
  if not public.es_api() or public.is_admin() then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.owner_id is distinct from old.owner_id
     or new.is_test_property is distinct from old.is_test_property
     or new.created_at is distinct from old.created_at then
    raise exception 'Solo un admin puede cambiar el dueño o la marca de prueba de una cabaña'
      using errcode = '42501';
  end if;
  if not public.owns_property(old.id)
     and (to_jsonb(new) - 'is_available') is distinct from (to_jsonb(old) - 'is_available') then
    raise exception 'En modo prueba solo se puede cambiar la disponibilidad'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_properties_update on public.properties;
create trigger guard_properties_update
  before update on public.properties
  for each row execute function public.guard_properties_update();

-- ============================================================
-- profiles: RLS
-- ============================================================
alter table public.profiles enable row level security;
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_admin_write on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
-- Nadie cambia su propio rol: solo el admin escribe perfiles.
create policy profiles_admin_write on public.profiles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================
-- blocked_dates: fechas ocupadas / agenda
-- ============================================================
create table if not exists public.blocked_dates (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  start_date  date not null,
  end_date    date not null,              -- excluido: día de salida
  note        text check (char_length(note) <= 500),
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint blocked_dates_rango check (end_date > start_date),
  constraint blocked_dates_sin_solape exclude using gist (
    property_id with =, daterange(start_date, end_date, '[)') with &&
  )
);
create index if not exists blocked_dates_property_idx on public.blocked_dates (property_id, start_date);

alter table public.blocked_dates enable row level security;
drop policy if exists blocked_dates_select on public.blocked_dates;
drop policy if exists blocked_dates_write on public.blocked_dates;
create policy blocked_dates_select on public.blocked_dates
  for select to authenticated
  using (public.owns_property(property_id) or public.is_admin());
create policy blocked_dates_write on public.blocked_dates
  for all to authenticated
  using (public.owns_property(property_id) or public.is_admin())
  with check (public.owns_property(property_id) or public.is_admin());

-- Vista pública para el catálogo: solo rangos, sin notas ni autor.
-- Corre con los permisos de su dueño (lectura sin RLS) y es SOLO lectura.
create or replace view public.public_blocked_dates as
  select property_id, start_date, end_date
  from public.blocked_dates
  where end_date >= current_date;
revoke all on public.public_blocked_dates from anon, authenticated;
grant select on public.public_blocked_dates to anon, authenticated;

-- ============================================================
-- inquiries: consultas de turistas
-- ============================================================
create table if not exists public.inquiries (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references public.properties(id) on delete cascade,
  owner_id      uuid references public.profiles(id) on delete set null,  -- lo pone el trigger
  guest_name    text not null check (char_length(guest_name) between 1 and 80),
  guest_contact text check (char_length(guest_contact) <= 120),
  start_date    date not null,
  end_date      date,
  months        int  check (months between 1 and 60),
  guests        int  not null check (guests between 1 and 20),
  with_pet      boolean not null default false,
  guarantee     text check (char_length(guarantee) <= 60),
  comment       text check (char_length(comment) <= 1000),
  status        text not null default 'nueva'
                check (status in ('nueva', 'respondida', 'aceptada', 'rechazada')),
  owner_note    text check (char_length(owner_note) <= 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint inquiries_rango check (end_date is null or end_date > start_date)
);
create index if not exists inquiries_owner_idx on public.inquiries (owner_id, created_at desc);
create index if not exists inquiries_property_idx on public.inquiries (property_id);

-- owner_id siempre sale de la cabaña; el dueño solo cambia estado y nota.
create or replace function public.inquiries_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.property_id is distinct from old.property_id then
    new.owner_id := (select owner_id from public.properties where id = new.property_id);
  end if;
  if public.es_api() and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'nueva';
      new.owner_note := null;
      new.created_at := now();
    elsif (to_jsonb(new) - array['status', 'owner_note', 'updated_at'])
          is distinct from (to_jsonb(old) - array['status', 'owner_note', 'updated_at']) then
      raise exception 'Solo se puede cambiar el estado y la nota de una consulta'
        using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists inquiries_before_write on public.inquiries;
create trigger inquiries_before_write
  before insert or update on public.inquiries
  for each row execute function public.inquiries_before_write();

-- Si el admin reasigna una cabaña, sus consultas pasan al nuevo dueño.
create or replace function public.properties_owner_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.inquiries set owner_id = new.owner_id where property_id = new.id;
  return new;
end $$;

drop trigger if exists properties_owner_changed on public.properties;
create trigger properties_owner_changed
  after update of owner_id on public.properties
  for each row when (new.owner_id is distinct from old.owner_id)
  execute function public.properties_owner_changed();

alter table public.inquiries enable row level security;
drop policy if exists inquiries_insert_public on public.inquiries;
drop policy if exists inquiries_select_own on public.inquiries;
drop policy if exists inquiries_update_own on public.inquiries;
drop policy if exists inquiries_delete_admin on public.inquiries;
-- Turistas: pueden enviar, no leer.
create policy inquiries_insert_public on public.inquiries
  for insert to anon, authenticated with check (status = 'nueva' or public.is_admin());
create policy inquiries_select_own on public.inquiries
  for select to authenticated
  using ((owner_id = auth.uid() and public.my_role() = 'owner') or public.is_admin());
create policy inquiries_update_own on public.inquiries
  for update to authenticated
  using ((owner_id = auth.uid() and public.my_role() = 'owner') or public.is_admin())
  with check ((owner_id = auth.uid() and public.my_role() = 'owner') or public.is_admin());
create policy inquiries_delete_admin on public.inquiries
  for delete to authenticated using (public.is_admin());

-- ============================================================
-- Tiempo real (Realtime respeta las políticas de arriba)
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['properties', 'inquiries', 'blocked_dates'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;
