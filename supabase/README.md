# Supabase · GPSAndino

## 1. Aplicar la migración del rol Dueño

1. Supabase → **SQL Editor** → New query.
2. Pegá el contenido de `migrations/20261203_owner_role.sql` y ejecutalo (Run).
   Es re-ejecutable.

Qué hace:

- Crea `profiles` (rol `owner` / `admin` por usuario), `blocked_dates` (agenda) e `inquiries` (consultas).
- Agrega `properties.owner_id`.
- **Reemplaza todas las políticas RLS de `properties`**: el catálogo sigue siendo público, pero
  la escritura anónima queda limitada a `is_available` de la cabaña con `is_test_property = true`
  (el "Modo prueba").
- Activa Realtime en `properties`, `inquiries` y `blocked_dates`.

## 2. Configurar el login (correo y contraseña)

Authentication → **Sign In / Providers** → Email:

- Email: habilitado (incluye el ingreso con contraseña).
- **Allow new users to sign up: desactivado.** Las cuentas las crea solo el administrador.

No hace falta configurar Redirect URLs para ingresar: el login no usa enlaces por correo.

## 3. Crear tu usuario admin

1. Authentication → Users → **Add user → Create new user**: tu email y una contraseña,
   con **Auto Confirm User** marcado.
2. En el SQL Editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'TU_EMAIL');
```

## 4. Dar de alta un dueño y asignarle cabañas

1. Authentication → Users → **Add user → Create new user** → email y contraseña del dueño,
   con **Auto Confirm User** marcado. Pasale la contraseña por un canal privado.
2. En el SQL Editor:

```sql
-- rol (sin esto, el ingreso dice "Tu cuenta no tiene un perfil de dueño habilitado")
update public.profiles set role = 'owner', display_name = 'Nombre del dueño'
where id = (select id from auth.users where email = 'EMAIL_DEL_DUEÑO');

-- cabañas existentes (por nombre o por id); las nuevas las carga el dueño desde su panel
update public.properties
set owner_id = (select id from auth.users where email = 'EMAIL_DEL_DUEÑO')
where name in ('Cabaña del Bosque');
```

El dueño entra desde **Panel para dueños** (`#ingresar`) con su correo y contraseña.

- Cambiar la contraseña de un dueño: Authentication → Users → el usuario → **Reset password**
  (le llega un correo) o editarla desde el panel de Supabase.
- Quitarle el acceso: `update public.profiles set role = null where id = ...`.

## 5. Vistas de dueño en el sitio

Hay dos rutas, y **no existe una ruta `#admin`**: el admin usa el mismo panel y ve todo.

| Ruta | Qué muestra |
|---|---|
| `#ingresar` | Correo + contraseña (con botón para mostrarla). Al ingresar pasa a `#duenio`. Con sesión: "Ir a mi panel" / "Salir". |
| `#duenio` | Sin sesión → pasa a `#ingresar`. Con `owner`: sus alojamientos y sus consultas. Con `admin`: lo mismo, pero de todos. |

- `auth.js`: sesión, rol e ingreso (`signInWithPassword`). El rol se lee de `public.profiles`, nunca de `user_metadata`.
  Si la contraseña es correcta pero la cuenta no tiene rol en `profiles`, se cierra la sesión y se muestra el motivo.
- `owner.js`: las dos vistas.
- `app.js`: solo oculta el catálogo y le pasa la vista a `owner.js`.

El rol en el navegador solo decide **qué se muestra**; lo que se puede leer o escribir lo deciden las políticas RLS.

## 6. Errores frecuentes al ingresar

| Mensaje en `#ingresar` | Causa | Qué hacer |
|---|---|---|
| "Correo o contraseña incorrectos." | El correo no existe en Auth o la contraseña no coincide. | Revisar los datos, o crear/restablecer la cuenta (paso 4). |
| "Tu cuenta no tiene un perfil de dueño habilitado…" | `profiles.role` es `null`. | `update public.profiles set role = 'owner' …` (paso 4). |
| "Tu correo todavía no está confirmado…" | Se creó el usuario sin **Auto Confirm User**. | Authentication → Users → el usuario → confirmar el correo. |
| "No se pudo verificar tu permiso de dueño…" | No se pudo leer `profiles` (migración sin aplicar o problema de red). | Aplicar la migración (paso 1) y volver a intentar. |
| "Hiciste demasiados intentos seguidos…" | Límite de intentos de Supabase (Authentication → Rate Limits). | Esperar un minuto. |
| El panel dice "Sin aviso en vivo" | `inquiries` no está en la publicación `supabase_realtime`. | Database → Publications, o volver a correr la migración. |

Para revisar el estado en el navegador: consola → `gpsAuth.estado()` (sesión, `role`, `error`).

## 7. Fotos de los alojamientos (carrusel)

Las fotos van en `properties.imagenes_url`. Hoy esa columna es **texto con una sola URL**
(se creó desde el panel, no está en las migraciones). La primera foto es la portada de la
tarjeta; en el detalle se ven todas en un carrusel (flechas, puntos, deslizar con el dedo).

El sitio acepta cualquiera de estas formas, así que no se rompe nada en el medio:

| Valor en `imagenes_url` | Qué muestra |
|---|---|
| vacío (`null`) | El ícono sobre color, como siempre |
| una URL | Esa foto sola, sin flechas ni puntos |
| varias URLs separadas por coma (columna de texto) | Carrusel |
| lista `text[]` (recomendado) | Carrusel |

Las URLs que no empiezan con `http(s)://` se ignoran, y una foto que no carga se oculta
sin mostrar el ícono de imagen rota.

### Pasar a varias fotos (recomendado)

1. Ver el tipo actual (SQL Editor):

   ```sql
   select data_type, udt_name from information_schema.columns
   where table_schema = 'public' and table_name = 'properties' and column_name = 'imagenes_url';
   ```

   `text` → seguí con el paso 2. `ARRAY` / `_text` → ya está, pasá al paso 3.
2. Ejecutá `migrations/20261205_imagenes_array.sql`. Convierte la columna a `text[]`
   conservando la URL que ya tenga cada alojamiento.
3. Subí las fotos a Storage → bucket `fotos_propiedades` y copiá cada URL pública.
4. Cargalas en orden (la primera es la portada):

   ```sql
   update public.properties
   set imagenes_url = array[
     'https://<proyecto>.supabase.co/storage/v1/object/public/fotos_propiedades/cabana-1.jpg',
     'https://<proyecto>.supabase.co/storage/v1/object/public/fotos_propiedades/cabana-2.jpg'
   ]
   where name = 'Complejo Los Arrayanes';

   -- Agregar una foto al final, sin tocar las que ya están:
   update public.properties
   set imagenes_url = coalesce(imagenes_url, '{}') || array['https://…/cabana-3.jpg']
   where name = 'Complejo Los Arrayanes';
   ```

   Desde el Table Editor también se puede: el valor se escribe como `["https://…","https://…"]`.

Sin migrar, también funciona escribir varias URLs separadas por coma en la columna de texto,
pero la lista `text[]` es más prolija y evita errores al copiar.

## 8. Aprobación de alojamientos y carga desde el panel

Ejecutá `migrations/20261208_aprobacion_y_fotos.sql` en el SQL Editor (después de las dos anteriores).

- `estado_aprobacion`: `pendiente` (default) · `aprobado` (se ve en el mapa) · `pausado` (oculto).
- En la **primera** corrida aprueba los alojamientos que ya existían, para que el mapa no quede vacío.
- El dueño crea alojamientos desde `#duenio` → “Agregar alojamiento”: quedan a su nombre y en `pendiente`.
- Si edita nombre, dueño, localidad, paraje, WhatsApp, ubicación, fotos o requisitos de uno **aprobado**,
  vuelve a `pendiente`. Precio, servicios, horarios y disponibilidad no requieren revisión.
- El dueño no puede cambiar `estado_aprobacion`, `owner_id` ni las reseñas (lo rechaza la base).
- El admin aprueba o pausa desde el selector “Estado” de cada alojamiento en el panel, o por SQL:

  ```sql
  update public.properties set estado_aprobacion = 'aprobado' where name = 'Nombre del alojamiento';
  ```

- Fotos: bucket público `fotos_propiedades`, ruta `<uid del dueño>/<fecha>-<aleatorio>.<jpg|png|webp>`,
  hasta 5 MB y 10 por alojamiento. Cada dueño solo sube y borra dentro de su carpeta.

## Quién ve qué

| Tabla | Turista (sin cuenta) | Dueño | Admin |
|---|---|---|---|
| `properties` | ver solo `aprobado` · cambiar `is_available` de la cabaña de prueba | ver aprobados + los suyos · crear (queda `pendiente`) · editar los suyos (no `owner_id`, `estado_aprobacion`, reseñas ni `is_test_property`) | todo |
| `storage: fotos_propiedades` | ver por URL pública | subir/borrar en su carpeta `<uid>/` | todo |
| `blocked_dates` | solo rangos de aprobados, vía la vista `public_blocked_dates` | las de sus cabañas | todo |
| `inquiries` | enviar (estado `nueva`) solo a aprobados, sin leer | las suyas: cambiar estado y nota | todo |
| `profiles` | — | la propia, sin cambiar su rol | todo |

El navegador usa solo la clave pública (`NEXT_PUBLIC_SUPABASE_ANON_KEY`). La `service_role` nunca va al repo ni al front.

## 8. Fecha de "Actualizado hoy" en el catálogo

Ejecutá `migrations/20261211_updated_at_propiedades.sql` (SQL Editor → Run; es re-ejecutable).

- Agrega `properties.updated_at` (las filas existentes arrancan con su `created_at`).
- Un trigger (`zz_properties_touch_updated_at`) la pone en `now()` en **cada** cambio del
  alojamiento: el interruptor de disponibilidad del panel, ediciones de la ficha o la aprobación.
  Va en la base y no en el navegador porque en "modo prueba" la base solo acepta cambios de
  `is_available`, y así nadie puede mandar una fecha inventada.
- Hasta que la corras, el catálogo muestra la fecha de alta (`created_at`) y el panel avisa en la consola.

## 9. Reseñas de huéspedes

Tabla `public.resenas`: `id`, `alojamiento_id` (→ `properties.id`), `autor_nombre`, `puntuacion` (1 a 5),
`comentario` (hasta 280), `aprobada`, `created_at`. El sitio usa exactamente esos nombres.

- Ficha: lee `resenas` con `aprobada = true`, las 10 más recientes. Envía con `aprobada = false`
  y **sin** `.select()` (el público puede insertar pero solo leer aprobadas).
- Panel `#duenio` → "Reseñas pendientes": el admin aprueba o elimina; el dueño aprueba las suyas.

`migrations/20261212_resenas.sql` (opcional pero recomendada, re-ejecutable) deja esos permisos
fijados en la base: RLS de público, admin y dueño, un trigger que fuerza `aprobada = false` en lo que
llega del público, validaciones y la FK a `properties`. **Reemplaza las políticas que tenga hoy `resenas`.**
Sin ella, aprobar/eliminar desde el panel funciona solo si tus políticas actuales lo permiten.
