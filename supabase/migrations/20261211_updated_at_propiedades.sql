-- GPSAndino · Fecha de última actualización de cada alojamiento
-- Correr una vez en Supabase → SQL Editor. Es re-ejecutable.
--
-- Agrega properties.updated_at y un trigger que lo pone en now() en cada UPDATE
-- (el interruptor de disponibilidad del panel, ediciones de la ficha, aprobación).
-- El catálogo lo muestra como "Actualizado hoy / hace N días".
--
-- Por qué en la base y no desde el navegador: guard_properties_update rechaza en
-- "modo prueba" cualquier cambio que no sea is_available, y además así nadie puede
-- mandar una fecha inventada. El nombre "zz_…" hace que corra DESPUÉS de los
-- triggers de control (Postgres los ejecuta en orden alfabético), que así ven
-- updated_at sin cambios.

begin;

alter table public.properties
  add column if not exists updated_at timestamptz;

-- Filas existentes: la última fecha conocida es la de alta
update public.properties set updated_at = coalesce(created_at, now()) where updated_at is null;

alter table public.properties
  alter column updated_at set default now(),
  alter column updated_at set not null;

create or replace function public.properties_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists zz_properties_touch_updated_at on public.properties;
create trigger zz_properties_touch_updated_at
  before update on public.properties
  for each row execute function public.properties_touch_updated_at();

commit;
