// Cliente de Supabase para GPSAndino.
// URL y clave pública vienen de .env.local, vía /config.js (window.GPS_ENV).
(() => {
  const env = window.GPS_ENV || {};
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !window.supabase) {
    window.gpsSupabase = null;
    console.error("Supabase no configurado: revisá .env.local y reiniciá el servidor.");
    return;
  }
  window.gpsSupabase = window.supabase.createClient(url, key, {
    auth: { persistSession: false },
  });
})();
