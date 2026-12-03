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

El dueño entra desde **Soy dueño** (`#duenio`) con su email y recibe el enlace.

Para quitarle el acceso: `update public.profiles set role = null where id = ...`.

## Quién ve qué

| Tabla | Turista (sin cuenta) | Dueño | Admin |
|---|---|---|---|
| `properties` | ver todo · cambiar `is_available` de la cabaña de prueba | ver todo · editar solo las suyas (no `owner_id` ni `is_test_property`) | todo |
| `blocked_dates` | solo rangos, vía la vista `public_blocked_dates` | las de sus cabañas | todo |
| `inquiries` | enviar (estado `nueva`), sin leer | las suyas: cambiar estado y nota | todo |
| `profiles` | — | la propia, sin cambiar su rol | todo |

El navegador usa solo la clave pública (`NEXT_PUBLIC_SUPABASE_ANON_KEY`). La `service_role` nunca va al repo ni al front.
