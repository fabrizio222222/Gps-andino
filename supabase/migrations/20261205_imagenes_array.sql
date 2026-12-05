-- GPSAndino · Varias fotos por alojamiento
-- La columna public.properties.imagenes_url pasa de texto (una URL) a text[] (lista de URLs).
-- La primera URL de la lista es la portada (tarjeta del listado); todas se ven en el
-- carrusel del detalle.
--
-- Es re-ejecutable: si la columna ya es una lista, no hace nada.
-- Las URLs que ya están cargadas se conservan (quedan como primer elemento).
-- Si en el texto había varias URLs separadas por coma o espacio, se separan en la lista.

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties'
      and column_name = 'imagenes_url' and data_type in ('text', 'character varying')
  ) then
    alter table public.properties
      alter column imagenes_url type text[]
      using case
        when imagenes_url is null or btrim(imagenes_url) = '' then null
        else regexp_split_to_array(btrim(imagenes_url), '[[:space:],]+')
      end;
  end if;
end $$;

-- Verificación: tiene que decir ARRAY / _text
select data_type, udt_name
from information_schema.columns
where table_schema = 'public' and table_name = 'properties' and column_name = 'imagenes_url';
