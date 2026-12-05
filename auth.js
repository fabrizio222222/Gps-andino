// Autenticación de dueños: enlace mágico de Supabase (flujo PKCE).
//
// - El rol se lee de public.profiles, nunca de user_metadata (que el usuario puede editar).
// - Este rol es solo para decidir qué mostrar: la seguridad real la imponen las
//   políticas RLS de Supabase (ver supabase/migrations).
// - La vuelta del enlace (?code=, ?ir=, errores en ?… o #…) se procesa UNA vez al cargar:
//   se traduce el error, se limpia la URL con replaceState y se deja el hash en
//   #duenio (éxito) o #ingresar (error). Sin redirecciones automáticas ni bucles.
//
// API: window.gpsAuth = { listo, estado(), onCambio(fn), enviarEnlace(email),
//                         salir(), recargarRol(), esperaRestante(), limpiarError() }
(() => {
  const sb = window.gpsSupabase;
  const ROLES = ["owner", "admin"];
  const LS_ENVIO = "gpsandino:ultimo-enlace";
  const ESPERA_SEG = 60; // Supabase limita un enlace por correo cada 60 s
  const PARAMS_ENLACE = ["code", "ir", "error", "error_code", "error_description"];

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

  function emitir(cambios) {
    estado = { ...estado, ...cambios };
    for (const fn of oyentes) {
      try { fn(estado); } catch (e) { console.error("gpsAuth: error en oyente", e); }
    }
  }

  // ---------- Errores → mensajes claros ----------
  function traducirError(err) {
    if (!err) return null;
    const code = String(err.code || err.error_code || "");
    const msg = String(err.message || err.error_description || err.error || err).toLowerCase();
    const segs = msg.match(/after (\d+) seconds?/);

    if (code === "over_email_send_rate_limit" || err.status === 429 || segs || /rate limit/.test(msg)) {
      const s = segs ? Number(segs[1]) : ESPERA_SEG;
      return { tipo: "espera", segundos: s, texto: `Ya pediste un enlace hace poco. Podés pedir otro en ${s} segundos.` };
    }
    if (code === "email_address_invalid" || /email address .*invalid|invalid email/.test(msg)) {
      return { tipo: "correo_invalido", texto: "Ese correo no parece válido. Revisalo y probá de nuevo." };
    }
    if (code === "otp_disabled" || code === "signup_disabled" || code === "user_not_found" || /signups? not allowed/.test(msg)) {
      return { tipo: "no_habilitado", texto: "Ese correo no está habilitado como dueño. Pedile acceso al administrador de GPSAndino." };
    }
    if (code === "otp_expired" || /expired|invalid.*(link|token|otp)|(link|token|otp).*invalid/.test(msg)) {
      return { tipo: "vencido", texto: "El enlace venció o ya se usó. Pedí uno nuevo." };
    }
    if (err.name === "AuthPKCECodeVerifierMissingError" || /code verifier/.test(msg)) {
      return { tipo: "otro_navegador", texto: "El enlace se abrió en otro navegador o dispositivo. Abrilo en el mismo navegador donde lo pediste, o pedí uno nuevo desde acá." };
    }
    if (code === "access_denied" || /access_denied/.test(msg)) {
      return { tipo: "denegado", texto: "No se pudo completar el ingreso con ese enlace. Pedí uno nuevo." };
    }
    if (/failed to fetch|network|load failed/.test(msg)) {
      return { tipo: "red", texto: "No hay conexión con el servidor. Revisá tu internet y probá de nuevo." };
    }
    return { tipo: "desconocido", texto: `No se pudo completar el ingreso (${err.message || err.error_description || err}).` };
  }

  // ---------- Perfil y rol (desde public.profiles) ----------
  async function cargarPerfil(user) {
    if (!user) return { role: null, nombre: null, errorPerfil: null };
    const { data, error } = await sb
      .from("profiles")
      .select("role, display_name")
      .eq("id", user.id)
      .maybeSingle();
    if (error) {
      console.error("gpsAuth: no se pudo leer profiles:", error);
      return {
        role: null,
        nombre: null,
        errorPerfil: { tipo: "perfil", texto: "No se pudo verificar tu permiso de dueño. Probá recargar la página." },
      };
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

  // ---------- Vuelta del enlace mágico ----------
  function leerUrlInicial() {
    const url = new URL(window.GPS_URL_INICIAL || location.href);
    const q = url.searchParams;
    // Supabase a veces devuelve el error en el hash: #error=…&error_description=…
    const h = new URLSearchParams(/^#[^/]*=/.test(url.hash) ? url.hash.slice(1) : "");
    const val = (k) => q.get(k) || h.get(k);
    const hayError = val("error") || val("error_code") || val("error_description");
    return {
      code: q.get("code"),
      ir: q.get("ir"),
      errorUrl: hayError
        ? { error: val("error"), code: val("error_code"), error_description: val("error_description"), message: val("error_description") || val("error") }
        : null,
      hashEsError: h.has("error") || h.has("error_code") || h.has("error_description") || h.has("access_token"),
    };
  }

  function limpiarUrl(destino, hashEsError) {
    const url = new URL(location.href);
    PARAMS_ENLACE.forEach((k) => url.searchParams.delete(k));
    if (destino) url.hash = destino;
    else if (hashEsError) url.hash = "";
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  async function iniciar() {
    if (!sb) {
      emitir({ listo: true, error: { tipo: "config", texto: "El ingreso de dueños no está disponible: Supabase no está configurado." } });
      return estado;
    }
    const inicial = leerUrlInicial();
    const vieneDeEnlace = !!(inicial.code || inicial.ir || inicial.errorUrl || inicial.hashEsError);

    // initialize() es la misma promesa que supabase-js lanzó al crear el cliente:
    // ahí canjea el ?code= por una sesión (si el verificador PKCE está en este navegador).
    let errorInit = null;
    try {
      const { error } = await sb.auth.initialize();
      errorInit = error || null;
    } catch (e) {
      errorInit = e;
    }

    const { data: { session } = {}, error: errorSesion } = await sb.auth.getSession();
    let error = traducirError(inicial.errorUrl || errorInit || errorSesion);

    // ?code= sin sesión y sin error: supabase-js lo ignora en silencio cuando falta el
    // verificador PKCE (enlace abierto en otro navegador, o ya usado).
    if (!error && inicial.code && !session) {
      error = traducirError({ name: "AuthPKCECodeVerifierMissingError", message: "code verifier missing" });
    }
    if (error) console.warn("gpsAuth: ingreso con error:", error, inicial.errorUrl || errorInit || errorSesion);

    await aplicarSesion(session);
    if (vieneDeEnlace) limpiarUrl(error ? "ingresar" : "duenio", inicial.hashEsError);
    emitir({ listo: true, error });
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
  function esperaRestante() {
    const ultimo = Number(localStorage.getItem(LS_ENVIO)) || 0;
    return Math.max(0, Math.ceil(ESPERA_SEG - (Date.now() - ultimo) / 1000));
  }

  async function enviarEnlace(email) {
    if (!sb) return { ok: false, error: estado.error };
    email = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: traducirError({ code: "email_address_invalid" }) };
    }
    const resta = esperaRestante();
    if (resta > 0) return { ok: false, error: traducirError({ status: 429, message: `after ${resta} seconds` }) };

    const { error } = await sb.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false, // los dueños entran solo por invitación
        emailRedirectTo: `${location.origin}${location.pathname}?ir=duenio`,
      },
    });
    if (error) {
      const t = traducirError(error);
      if (t.tipo === "espera") localStorage.setItem(LS_ENVIO, String(Date.now() - (ESPERA_SEG - t.segundos) * 1000));
      return { ok: false, error: t };
    }
    localStorage.setItem(LS_ENVIO, String(Date.now()));
    emitir({ error: null });
    return { ok: true, email };
  }

  async function salir() {
    if (!sb) return;
    const { error } = await sb.auth.signOut({ scope: "local" });
    if (error) console.error("gpsAuth: error al salir", error);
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
    enviarEnlace,
    salir,
    recargarRol,
    esperaRestante,
    limpiarError: () => emitir({ error: null }),
  };
})();
