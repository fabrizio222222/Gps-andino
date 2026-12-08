// Cliente de Supabase para GPSAndino.
// URL y clave pública vienen de .env.local, vía /config.js (window.GPS_ENV).
(() => {
  // URL tal como llegó (antes de que supabase-js consuma ?code= o limpie la barra):
  // (Se conserva por compatibilidad; el ingreso es con correo y contraseña.)
  window.GPS_URL_INICIAL = location.href;
  const env = window.GPS_ENV || {};
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !window.supabase) {
    window.gpsSupabase = null;
    console.error("Supabase no configurado: revisá .env.local y reiniciá el servidor.");
    return;
  }
  window.gpsSupabase = window.supabase.createClient(url, key, {
    // Sesión del dueño/admin: se guarda en el navegador y se renueva sola.
    // PKCE: si Supabase vuelve con ?code= (invitación o recuperación), se canjea solo.
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "pkce",
      storageKey: "gpsandino-auth",
    },
  });
})();
