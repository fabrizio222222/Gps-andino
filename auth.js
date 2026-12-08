// Autenticación de dueños: correo y contraseña de Supabase (signInWithPassword).
//
// - El rol se lee de public.profiles, nunca de user_metadata (que el usuario puede editar).
// - Este rol es solo para decidir qué mostrar: la seguridad real la imponen las
//   políticas RLS de Supabase (ver supabase/migrations).
// - Una cuenta sin perfil habilitado (profiles.role null) no queda logueada: se cierra
//   la sesión y se muestra el motivo.
//
// API: window.gpsAuth = { listo, estado(), onCambio(fn), ingresar(email, password),
//                         salir(), recargarRol(), limpiarError() }
(() => {
  const sb = window.gpsSupabase;
  const ROLES = ["owner", "admin"];

  let estado = {
    listo: false,
    session: null,
    user: null,
    email: null,
    role: null,        // 'owner' | 'admin' | null (sin permisos)
    nombre: null,
    error: null,       // { tipo, texto } del último intento de ingreso
    errorPerfil: null, // { tipo, texto } si no se pudo leer profiles
  };
  const oyentes = new Set();
  let ingresando = false; // mientras ingresar() decide, se ignoran los eventos de sesión

  function emitir(cambios) {
    estado = { ...estado, ...cambios };
    for (const fn of oyentes) {
      try { fn(estado); } catch (e) { console.error("gpsAuth: error en oyente", e); }
    }
  }

  // ---------- Errores → mensajes claros ----------
  const SIN_PERFIL = {
    tipo: "sin_perfil",
    texto: "Tu cuenta no tiene un perfil de dueño habilitado. Pedile al administrador de GPSAndino que te habilite.",
  };
  const ERROR_PERFIL = {
    tipo: "perfil",
    texto: "No se pudo verificar tu permiso de dueño. Revisá tu conexión y probá de nuevo.",
  };

  function traducirError(err) {
    if (!err) return null;
    const code = String(err.code || err.error_code || "");
    const msg = String(err.message || err.error_description || err.error || err).toLowerCase();

    if (code === "invalid_credentials" || /invalid login credentials|invalid.*(email|password)/.test(msg)) {
      return { tipo: "credenciales", texto: "Correo o contraseña incorrectos." };
    }
    if (code === "email_not_confirmed" || /email not confirmed/.test(msg)) {
      return { tipo: "sin_confirmar", texto: "Tu correo todavía no está confirmado. Pedile al administrador de GPSAndino que lo confirme." };
    }
    if (code === "user_banned" || /banned/.test(msg)) {
      return { tipo: "bloqueado", texto: "Esta cuenta está suspendida. Escribile al administrador de GPSAndino." };
    }
    if (code === "over_request_rate_limit" || err.status === 429 || /rate limit|too many/.test(msg)) {
      return { tipo: "espera", texto: "Hiciste demasiados intentos seguidos. Esperá un minuto y probá de nuevo." };
    }
    if (/failed to fetch|network|load failed/.test(msg)) {
      return { tipo: "red", texto: "No hay conexión con el servidor. Revisá tu internet y probá de nuevo." };
    }
    return { tipo: "desconocido", texto: "No se pudo iniciar sesión. Probá de nuevo en unos segundos." };
  }

  // ---------- Perfil y rol (desde public.profiles) ----------
  async function cargarPerfil(user) {
    if (!user) return { role: null, nombre: null, errorPerfil: null };
    let data, error;
    try {
      ({ data, error } = await sb.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle());
    } catch (e) {
      error = e;
    }
    if (error) {
      console.error("gpsAuth: no se pudo leer profiles:", error);
      return { role: null, nombre: null, errorPerfil: ERROR_PERFIL };
    }
    return {
      role: ROLES.includes(data?.role) ? data.role : null,
      nombre: data?.display_name || user.email,
      errorPerfil: null,
    };
  }

  async function aplicarSesion(session) {
    const user = session?.user || null;
    const perfil = await cargarPerfil(user);
    emitir({ session: session || null, user, email: user?.email || null, ...perfil });
  }

  // ---------- Inicio: sesión guardada en este navegador ----------
  async function iniciar() {
    if (!sb) {
      emitir({ listo: true, error: { tipo: "config", texto: "El ingreso de dueños no está disponible: falta la conexión con la base de datos." } });
      return estado;
    }
    let session = null;
    try {
      await sb.auth.initialize();
      ({ data: { session } = {} } = await sb.auth.getSession());
    } catch (e) {
      console.error("gpsAuth: no se pudo leer la sesión guardada", e);
    }
    await aplicarSesion(session);
    emitir({ listo: true });
    return estado;
  }

  const listo = iniciar().catch((e) => {
    console.error("gpsAuth: fallo inesperado al iniciar", e);
    emitir({ listo: true, error: traducirError(e) });
    return estado;
  });

  // Cambios posteriores (otra pestaña, renovación del token, salir).
  // No se llama a supabase dentro del callback (puede trabarse): se difiere con setTimeout.
  if (sb) {
    sb.auth.onAuthStateChange((evento, session) => {
      if (evento === "INITIAL_SESSION") return; // lo maneja iniciar()
      setTimeout(async () => {
        await listo;
        if (ingresando) return; // ingresar() emite el resultado final
        if (evento === "SIGNED_OUT") {
          emitir({ session: null, user: null, email: null, role: null, nombre: null, errorPerfil: null });
        } else if (session?.user?.id !== estado.user?.id || evento === "USER_UPDATED") {
          await aplicarSesion(session);
        } else {
          emitir({ session }); // TOKEN_REFRESHED: mismo usuario, mismo rol
        }
      }, 0);
    });
  }

  // ---------- Acciones ----------
  // Devuelve { ok: true, role } o { ok: false, error: { tipo, texto } }.
  async function ingresar(email, password) {
    if (!sb) return { ok: false, error: estado.error };
    email = String(email || "").trim().toLowerCase();
    password = String(password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: { tipo: "correo_invalido", texto: "Ese correo no parece válido. Revisalo y probá de nuevo." } };
    }
    if (!password) return { ok: false, error: { tipo: "sin_clave", texto: "Escribí tu contraseña." } };

    ingresando = true;
    try {
      let data, error;
      try {
        ({ data, error } = await sb.auth.signInWithPassword({ email, password }));
      } catch (e) {
        error = e;
      }
      if (error || !data?.session) {
        const t = traducirError(error || { message: "sin sesión" });
        console.warn("gpsAuth: ingreso rechazado:", error);
        emitir({ error: t });
        return { ok: false, error: t };
      }

      // Credenciales válidas: ahora, ¿tiene perfil habilitado?
      const perfil = await cargarPerfil(data.session.user);
      if (!perfil.role) {
        const t = perfil.errorPerfil || SIN_PERFIL;
        try { await sb.auth.signOut({ scope: "local" }); } catch (e) { console.error("gpsAuth: error al salir", e); }
        emitir({ session: null, user: null, email: null, role: null, nombre: null, errorPerfil: null, error: t });
        return { ok: false, error: t };
      }

      emitir({ session: data.session, user: data.session.user, email: data.session.user.email, ...perfil, error: null });
      return { ok: true, role: perfil.role };
    } finally {
      ingresando = false;
    }
  }

  async function salir() {
    if (!sb) return;
    try {
      const { error } = await sb.auth.signOut({ scope: "local" });
      if (error) console.error("gpsAuth: error al salir", error);
    } catch (e) {
      console.error("gpsAuth: error al salir", e);
    }
    emitir({ session: null, user: null, email: null, role: null, nombre: null, errorPerfil: null, error: null });
  }

  async function recargarRol() {
    await listo;
    if (sb && estado.session) await aplicarSesion(estado.session);
    return estado;
  }

  window.gpsAuth = {
    listo,
    estado: () => estado,
    onCambio(fn) { oyentes.add(fn); return () => oyentes.delete(fn); },
    ingresar,
    salir,
    recargarRol,
    limpiarError: () => emitir({ error: null }),
  };
})();
