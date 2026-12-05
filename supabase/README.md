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

## 2. Configurar el login (enlace mágico)

Authentication → **Sign In / Providers**:

- Email: habilitado.
- **Allow new users to sign up: desactivado.** Los dueños entran solo por invitación.

Authentication → **URL Configuration**:

- Site URL: la URL de producción (Vercel).
- Redirect URLs: agregá `http://localhost:5173/**` y `https://<tu-dominio>/**`.

## 3. Crear tu usuario admin

1. Authentication → Users → **Invite user** → tu email.
2. En el SQL Editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'TU_EMAIL');
```

## 4. Dar de alta un dueño y asignarle cabañas

1. Authentication → Users → **Invite user** → email del dueño.
2. En el SQL Editor:

```sql
-- rol
update public.profiles set role = 'owner', display_name = 'Nombre del dueño'
where id = (select id from auth.users where email = 'EMAIL_DEL_DUEÑO');

-- cabañas (por nombre o por id)
update public.properties
set owner_id = (select id from auth.users where email = 'EMAIL_DEL_DUEÑO')
where name in ('Cabaña del Bosque');
```

El dueño entra desde **Soy dueño** (`#ingresar`) con su email y recibe el enlace.

Para quitarle el acceso: `update public.profiles set role = null where id = ...`.

## 5. Vistas de dueño en el sitio

Hay dos rutas, y **no existe una ruta `#admin`**: el admin usa el mismo panel y ve todo.

| Ruta | Qué muestra |
|---|---|
| `#ingresar` | Formulario de correo → enlace mágico. Muestra "enviado", el error y la cuenta regresiva para reenviar. Con sesión: "Ir a mi panel" / "Salir". |
| `#duenio` | Sin sesión → pasa a `#ingresar`. Con sesión sin rol → aviso "sin permiso de dueño". Con `owner`: sus alojamientos (disponibilidad) y sus consultas (estado, nota, aviso en vivo). Con `admin`: lo mismo, pero de todos. |

- `auth.js`: sesión, rol y vuelta del enlace. El rol se lee de `public.profiles`, nunca de `user_metadata`.
- `owner.js`: las dos vistas.
- `app.js`: solo oculta el catálogo y le pasa la vista a `owner.js`.

El rol en el navegador solo decide **qué se muestra**; lo que se puede leer o escribir lo deciden las políticas RLS.

El enlace vuelve a `/?ir=duenio&code=…`. `auth.js` canjea el código, limpia la URL y deja `#duenio`
(o `#ingresar` con el mensaje de error). No hay redirecciones automáticas en bucle.

## 6. Errores frecuentes del enlace

| Mensaje en `#ingresar` | Causa | Qué hacer |
|---|---|---|
| "El enlace venció o ya se usó" | El enlace tiene un solo uso y vence (1 h por defecto; Authentication → Email). | Pedir uno nuevo. |
| "El enlace se abrió en otro navegador o dispositivo" | Flujo PKCE: el enlace solo sirve en el navegador donde se pidió. También aparece al reabrir un enlace ya usado. | Abrirlo en el mismo navegador, o pedir uno nuevo desde ese dispositivo. |
| "Ese correo no está habilitado como dueño" | El correo no existe en Auth (el registro está desactivado y se pide con `shouldCreateUser: false`). | Invitarlo (paso 4). |
| "Ya pediste un enlace hace poco. Podés pedir otro en N segundos" | Límite de Supabase: un envío por correo cada 60 s (y un tope por hora; Authentication → Rate Limits). | Esperar la cuenta regresiva. |
| Entra pero dice "esta cuenta no tiene permiso de dueño" | `profiles.role` es `null`. | `update public.profiles set role = 'owner' …` (paso 4). |
| "No se pudo verificar tu permiso de dueño" | No se pudo leer `profiles` (migración sin aplicar o problema de red). | Aplicar la migración (paso 1) y tocar "Reintentar". |
| El enlace lleva a otra página o a la Site URL | La URL de vuelta no está en Redirect URLs (por ejemplo, el servidor local arrancó en 5174 en vez de 5173). | Agregar la URL en Authentication → URL Configuration, o liberar el puerto 5173. |
| El panel dice "Sin aviso en vivo" | `inquiries` no está en la publicación `supabase_realtime`. | Database → Publications, o volver a correr la migración. |

Para revisar el estado en el navegador: consola → `gpsAuth.estado()` (sesión, `role`, `error`).

## Quién ve qué

| Tabla | Turista (sin cuenta) | Dueño | Admin |
|---|---|---|---|
| `properties` | ver todo · cambiar `is_available` de la cabaña de prueba | ver todo · editar solo las suyas (no `owner_id` ni `is_test_property`) | todo |
| `blocked_dates` | solo rangos, vía la vista `public_blocked_dates` | las de sus cabañas | todo |
| `inquiries` | enviar (estado `nueva`), sin leer | las suyas: cambiar estado y nota | todo |
| `profiles` | — | la propia, sin cambiar su rol | todo |

El navegador usa solo la clave pública (`NEXT_PUBLIC_SUPABASE_ANON_KEY`). La `service_role` nunca va al repo ni al front.
