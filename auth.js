// Sesión y rol de GPSAndino (window.gpsAuth).
// El rol sale de public.profiles (lo asigna un admin), nunca de user_metadata.
// Estos controles solo ordenan la interfaz: la protección real está en las políticas RLS.
(() => {
  const sb = window.gpsSupabase;
  const estado = { user: null, role: null, nombre: null };
  const oyentes = new Set();

  async function aplicarSesion(session) {
    estado.user = session?.user || null;
    estado.role = null;
    estado.nombre = null;
    if (estado.user) {
      const { data, error } = await sb
        .from("profiles")
        .select("role, display_name")
        .eq("id", estado.user.id)
        .maybeSingle();
      if (error) console.error("No se pudo leer el perfil:", error);
      estado.role = data?.role || null;
      estado.nombre = data?.display_name || estado.user.email;
    }
    oyentes.forEach((fn) => { try { fn(estado); } catch (e) { console.error(e); } });
  }

  const listo = (async () => {
    if (!sb) return estado;
    try {
      const { data } = await sb.auth.getSession(); // también procesa ?code= del enlace mágico
      await aplicarSesion(data.session);
    } catch (e) {
      console.error("Error iniciando la sesión:", e);
    }
    sb.auth.onAuthStateChange((evento, session) => {
      if (evento === "INITIAL_SESSION") return;
      // fuera del callback: dentro no conviene esperar otras llamadas a Supabase
      setTimeout(() => aplicarSesion(session), 0);
    });
    return estado;
  })();

  async function entrar(email) {
    if (!sb) return { ok: false, mensaje: "Supabase no está configurado." };
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false, // solo cuentas invitadas por el admin
        emailRedirectTo: `${location.origin}${location.pathname}?ir=duenio`,
      },
    });
    // No se revela si el email está o no habilitado.
    if (error && !/sign ?ups? not allowed|user not found/i.test(error.message)) {
      console.error("Error enviando el enlace:", error);
      return { ok: false, mensaje: /rate|seconds/i.test(error.message)
        ? "Esperá un momento antes de pedir otro enlace."
        : "No se pudo enviar el enlace. Probá de nuevo." };
    }
    return { ok: true };
  }

  async function salir() {
    if (sb) await sb.auth.signOut();
  }

  // { ok } o { ok: false, motivo: "sin-sesion" | "sin-permiso" }
  function requireRole(roles) {
    if (!estado.user) return { ok: false, motivo: "sin-sesion" };
    if (!roles.includes(estado.role)) return { ok: false, motivo: "sin-permiso" };
    return { ok: true };
  }

  window.gpsAuth = {
    listo,
    get estado() { return estado; },
    entrar,
    salir,
    requireRole,
    onCambio(fn) { oyentes.add(fn); return () => oyentes.delete(fn); },
  };
})();
