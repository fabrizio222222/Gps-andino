-- GPSAndino · Aprobación de alojamientos + carga desde el panel de dueños + fotos en Storage
-- Correr en Supabase → SQL Editor DESPUÉS de 20261203_owner_role.sql y 20261205_imagenes_array.sql.
-- Es re-ejecutable (if not exists / create or replace / drop policy if exists).
--
-- Qué hace:
--   1. properties.estado_aprobacion: 'pendiente' | 'aprobado' | 'pausado' (default 'pendiente').
--   2. Aprueba UNA sola vez los alojamientos que ya estaban publicados (si no, el mapa queda vacío).
--   3. RLS: el público solo lee alojamientos aprobados; el dueño lee los suyos; el admin, todos.
--      El dueño puede crear alojamientos (siempre a su nombre y en 'pendiente').
--   4. Triggers: el dueño nunca cambia estado_aprobacion, owner_id ni reseñas; si edita datos
--      relevantes de un alojamiento aprobado, vuelve a 'pendiente'. Valida las URLs de fotos.
--   5. Consultas (inquiries) y fechas públicas solo para alojamientos aprobados.
--   6. Storage: bucket público fotos_propiedades; cada dueño sube/borra solo en su carpeta <uid>/.

begin;

-- ============================================================
-- 1. Columnas
-- ============================================================
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties'
      and column_name = 'imagenes_url' and data_type <> 'ARRAY'
  ) then
    raise exception 'properties.imagenes_url no es text[]: corré antes 20261205_imagenes_array.sql';
  end if;
end $$;

alter table public.properties add column if not exists imagenes_url text[];
alter table public.properties add column if not exists requisitos text;
alter table public.properties add column if not exists estado_aprobacion text;

update public.properties set estado_aprobacion = 'pendiente'
where estado_aprobacion is null;
alter table public.properties alter column estado_aprobacion set default 'pendiente';
alter table public.properties alter column estado_aprobacion set not null;

alter table public.properties drop constraint if exists properties_estado_aprobacion_check;
alter table public.properties add constraint properties_estado_aprobacion_check
  check (estado_aprobacion in ('pendiente', 'aprobado', 'pausado'));

alter table public.properties drop constraint if exists properties_requisitos_largo;
alter table public.properties add constraint properties_requisitos_largo
  check (requisitos is null or char_length(requisitos) <= 2000);

create index if not exists properties_estado_aprobacion_idx on public.properties (estado_aprobacion);

-- ============================================================
-- 2. Aprobación inicial (se ejecuta UNA sola vez)
-- ============================================================
-- Hasta hoy todos los alojamientos se veían en el mapa. Para no dejarlo vacío, en la primera
-- corrida se aprueban los que ya existían. Detecta la primera corrida porque todavía no existe
-- la función properties_before_insert (se crea más abajo). Si NO querés aprobarlos, borrá este bloque.
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'properties_before_insert'
  ) then
    update public.properties set estado_aprobacion = 'aprobado'
    where estado_aprobacion = 'pendiente';
  end if;
end $$;

-- ============================================================
-- 3. properties: RLS
-- ============================================================
-- Lectura: público → solo aprobados. Dueño → además los suyos (pendientes/pausados). Admin → todo.
drop policy if exists properties_select_all on public.properties;
drop policy if exists properties_select_public on public.properties;
create policy properties_select_public on public.properties
  for select using (
    estado_aprobacion = 'aprobado'
    or owner_id = (select auth.uid())
    or (select public.is_admin())
  );

-- Alta: un dueño habilitado (o el admin) crea alojamientos a su propio nombre.
-- El trigger de abajo fuerza owner_id = auth.uid() y estado 'pendiente' antes de este control.
drop policy if exists properties_insert_admin on public.properties;
drop policy if exists properties_insert_owner on public.properties;
create policy properties_insert_owner on public.properties
  for insert to authenticated
  with check (
    (owner_id = (select auth.uid()) and (select public.my_role()) in ('owner', 'admin'))
    or (select public.is_admin())
  );

-- (properties_update_owner, properties_update_test y properties_delete_admin quedan como estaban.)

-- ============================================================
-- 4. Triggers de properties
-- ============================================================
-- Fotos que puede guardar un dueño: hasta 12 URLs públicas del bucket fotos_propiedades.
create or replace function public.imagenes_validas(urls text[])
returns boolean language sql immutable as $$
  select urls is null or (
    coalesce(array_length(urls, 1), 0) <= 12
    and not exists (
      select 1 from unnest(urls) as u
      where u is null
         or u !~ '^https://[A-Za-z0-9.-]+/storage/v1/object/public/fotos_propiedades/[A-Za-z0-9/_.%-]+$'
    )
  )
$$;

-- Alta por la API: siempre a nombre de quien la crea, pendiente, sin reseñas ni marca de prueba.
create or replace function public.properties_before_insert()
returns trigger language plpgsql as $$
begin
  if public.es_api() and not public.is_admin() then
    new.owner_id := auth.uid();
    new.estado_aprobacion := 'pendiente';
    new.is_test_property := false;
    new.created_at := now();
    new.estrellas_promedio := null;
    new."total_reseñas" := null;
    if not public.imagenes_validas(new.imagenes_url) then
      raise exception 'GPSAndino: las fotos tienen que ser como máximo 12 y subidas desde el panel.'
        using errcode = '23514';
    end if;
  end if;
  new.estado_aprobacion := coalesce(new.estado_aprobacion, 'pendiente');
  return new;
end $$;

drop trigger if exists properties_before_insert on public.properties;
create trigger properties_before_insert
  before insert on public.properties
  for each row execute function public.properties_before_insert();

-- Edición por la API (reemplaza la versión de 20261203_owner_role.sql)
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
    raise exception 'GPSAndino: solo un administrador puede cambiar el dueño o la marca de prueba de un alojamiento.'
      using errcode = '42501';
  end if;

  -- Modo prueba (quien no es dueño): solo la disponibilidad
  if not public.owns_property(old.id) then
    if (to_jsonb(new) - 'is_available') is distinct from (to_jsonb(old) - 'is_available') then
      raise exception 'GPSAndino: en modo prueba solo se puede cambiar la disponibilidad.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- Dueño
  if new.estado_aprobacion is distinct from old.estado_aprobacion then
    raise exception 'GPSAndino: el estado de aprobación lo cambia solo el equipo de GPSAndino.'
      using errcode = '42501';
  end if;
  if new.estrellas_promedio is distinct from old.estrellas_promedio
     or new."total_reseñas" is distinct from old."total_reseñas" then
    raise exception 'GPSAndino: las reseñas no se pueden editar desde el panel.'
      using errcode = '42501';
  end if;
  if new.imagenes_url is distinct from old.imagenes_url and not public.imagenes_validas(new.imagenes_url) then
    raise exception 'GPSAndino: las fotos tienen que ser como máximo 12 y subidas desde el panel.'
      using errcode = '23514';
  end if;

  -- Cambios que el público ve como "otro alojamiento": vuelven a revisión.
  -- (Precio, disponibilidad, servicios y horarios se actualizan sin revisión.)
  if old.estado_aprobacion = 'aprobado' and (
       new.name        is distinct from old.name
    or new.owner_name  is distinct from old.owner_name
    or new.locality    is distinct from old.locality
    or new.paraje      is distinct from old.paraje
    or new.whatsapp    is distinct from old.whatsapp
    or new.imagenes_url is distinct from old.imagenes_url
    or new.requisitos  is distinct from old.requisitos
    or new.lat         is distinct from old.lat
    or new.lng         is distinct from old.lng
  ) then
    new.estado_aprobacion := 'pendiente';
  end if;
  return new;
end $$;

drop trigger if exists guard_properties_update on public.properties;
create trigger guard_properties_update
  before update on public.properties
  for each row execute function public.guard_properties_update();

-- ============================================================
-- 5. Consultas y fechas públicas: solo alojamientos aprobados
-- ============================================================
drop policy if exists inquiries_insert_public on public.inquiries;
create policy inquiries_insert_public on public.inquiries
  for insert to anon, authenticated
  with check (
    (status = 'nueva' and exists (
      select 1 from public.properties p
      where p.id = inquiries.property_id and p.estado_aprobacion = 'aprobado'
    ))
    or public.is_admin()
  );

create or replace view public.public_blocked_dates as
  select b.property_id, b.start_date, b.end_date
  from public.blocked_dates b
  join public.properties p on p.id = b.property_id and p.estado_aprobacion = 'aprobado'
  where b.end_date >= current_date;
revoke all on public.public_blocked_dates from anon, authenticated;
grant select on public.public_blocked_dates to anon, authenticated;

-- ============================================================
-- 6. Storage: bucket fotos_propiedades
-- ============================================================
-- Público para LEER por URL (sin listar archivos), 5 MB por foto, solo JPG/PNG/WebP.
insert into storage.buckets (id, name, public)
values ('fotos_propiedades', 'fotos_propiedades', true)
on conflict (id) do update set public = true;

update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'fotos_propiedades';

-- Se borran las políticas previas de ESTE bucket (creadas a mano en el panel, por ejemplo
-- "cualquiera puede subir") y se reemplazan por las de abajo. Las de otros buckets no se tocan.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ilike '%fotos_propiedades%' or coalesce(with_check, '') ilike '%fotos_propiedades%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- Ruta de cada foto: <uid del dueño>/<fecha>-<aleatorio>.<ext>  →  foldername(name)[1] = uid
create policy fotos_propiedades_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'fotos_propiedades'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );

create policy fotos_propiedades_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'fotos_propiedades'
    and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.my_role()) in ('owner', 'admin'))
      or (select public.is_admin())
    )
  );

create policy fotos_propiedades_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'fotos_propiedades'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  )
  with check (
    bucket_id = 'fotos_propiedades'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );

create policy fotos_propiedades_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'fotos_propiedades'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );

commit;

-- ============================================================
-- Verificación (resultado esperado en los comentarios)
-- ============================================================
-- Estados: los que estaban publicados tienen que decir 'aprobado'.
select name, estado_aprobacion, owner_id from public.properties order by name;

-- Bucket: public = true, 5242880, {image/jpeg,image/png,image/webp}
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'fotos_propiedades';

-- Políticas del bucket: tienen que ser exactamente las 4 fotos_propiedades_*
select policyname, cmd from pg_policies
where schemaname = 'storage' and tablename = 'objects' and policyname like 'fotos_propiedades%';
