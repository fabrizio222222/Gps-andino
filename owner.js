// Vistas de dueño: #ingresar y #duenio. Se dibujan dentro de #vista-panel.
// app.js llama a gpsOwner.mostrar(vista, el) / gpsOwner.ocultar(); la sesión y el rol
// vienen de auth.js (gpsAuth). Esto solo decide qué mostrar: los permisos reales
// los aplica Supabase con RLS.
(() => {
  const auth = window.gpsAuth;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SS_EMAIL = "gpsandino:email-ingreso";

  let raiz = null;   // #vista-panel mientras hay una vista abierta
  let vista = null;  // 'ingresar' | 'duenio'
  let limpiezas = []; // timers y oyentes de la vista actual
  let claveAuth = ""; // para redibujar solo si cambia la sesión o el rol

  const claveDe = (e) => `${e.listo}|${e.user?.id || ""}|${e.role || ""}|${e.errorPerfil ? 1 : 0}`;

  function mostrar(v, el) {
    ocultar();
    raiz = el;
    vista = v;
    render();
  }

  function ocultar() {
    limpiezas.forEach((f) => f());
    limpiezas = [];
    raiz = null;
    vista = null;
  }

  function render() {
    if (!raiz) return;
    limpiezas.forEach((f) => f());
    limpiezas = [];
    const est = auth ? auth.estado() : { listo: true, error: { texto: "El ingreso de dueños no está disponible." } };
    claveAuth = claveDe(est);
    if (!est.listo) { raiz.innerHTML = marco(`<p class="card-loc">Verificando tu sesión…</p>`); return; }
    if (vista === "ingresar") renderIngresar(est);
    else renderDuenio(est);
  }

  // Si la sesión cambia (otra pestaña, ingresar, salir) se redibuja la vista.
  if (auth) {
    auth.onCambio((est) => {
      if (raiz && claveDe(est) !== claveAuth) render();
    });
  }

  function marco(contenido, { angosto = true } = {}) {
    return `<div class="panel ${angosto ? "panel-angosto" : ""}">
      <a class="link volver" href="#">← Volver al catálogo</a>
      ${contenido}
    </div>`;
  }

  function avisoSinPermiso(est) {
    if (est.errorPerfil) return `<div class="aviso no">${esc(est.errorPerfil.texto)}</div>`;
    return `<div class="aviso no">Ingresaste como <strong>${esc(est.email)}</strong>, pero esta cuenta no tiene permiso de dueño.
      Si sos dueño de un alojamiento, pedile al administrador de GPSAndino que te habilite.</div>`;
  }

  function botonSalir() {
    return `<button class="btn sec" type="button" data-salir>Salir</button>`;
  }

  function engancharSalir(ambito = raiz) {
    ambito.querySelectorAll("[data-salir]").forEach((b) =>
      b.addEventListener("click", async () => {
        b.disabled = true;
        b.textContent = "Saliendo…";
        // Al salir, onCambio redibuja: #ingresar muestra el formulario y la guardia
        // de #duenio lleva a #ingresar.
        await auth.salir();
      })
    );
  }

  // ---------- #ingresar ----------
  function renderIngresar(est) {
    if (est.session) {
      raiz.innerHTML = marco(`
        <div class="panel-head"><div><h2>Acceso de dueños</h2></div></div>
        ${est.role
          ? `<div class="aviso ok">Ya ingresaste como <strong>${esc(est.nombre || est.email)}</strong>.</div>
             <div class="panel-acciones"><a class="btn" href="#duenio">Ir a mi panel</a>${botonSalir()}</div>`
          : `${avisoSinPermiso(est)}<div class="panel-acciones">${botonSalir()}</div>`}`);
      engancharSalir();
      return;
    }

    raiz.innerHTML = marco(`
      <div class="panel-head"><div>
        <h2>Acceso de dueños</h2>
        <p class="card-loc">Ingresá con tu correo y contraseña habilitados.</p>
      </div></div>
      <div id="ing-aviso" role="status" aria-live="polite"></div>
      <form class="form" id="ing-form" novalidate>
        <label>Tu correo
          <input type="email" name="email" required autocomplete="email" inputmode="email"
                 placeholder="nombre@correo.com" value="${esc(sessionStorage.getItem(SS_EMAIL) || "")}">
        </label>
        <label>Contraseña
          <span class="campo-clave">
            <input type="password" name="password" required autocomplete="current-password" placeholder="Tu contraseña">
            <button type="button" class="ver-clave" id="ing-ver" aria-label="Mostrar contraseña" aria-pressed="false" title="Mostrar contraseña">👁</button>
          </span>
        </label>
        <button class="btn full" type="submit" id="ing-btn">Ingresar</button>
      </form>
      <p class="card-loc">Solo pueden entrar dueños habilitados por GPSAndino.</p>`);

    const form = raiz.querySelector("#ing-form");
    const inputEmail = form.elements.email;
    const inputClave = form.elements.password;
    const btn = raiz.querySelector("#ing-btn");
    const verBtn = raiz.querySelector("#ing-ver");
    const avisoEl = raiz.querySelector("#ing-aviso");
    const setAviso = (html, tipo = "") => { avisoEl.innerHTML = html ? `<div class="aviso ${tipo}">${html}</div>` : ""; };

    // Error que quedó del último intento (por ejemplo, cuenta sin perfil habilitado)
    if (est.error) setAviso(esc(est.error.texto), "no");
    (inputEmail.value ? inputClave : inputEmail).focus({ preventScroll: true });

    // Mostrar / ocultar la contraseña
    verBtn.addEventListener("click", () => {
      const ver = inputClave.type === "password";
      inputClave.type = ver ? "text" : "password";
      const texto = ver ? "Ocultar contraseña" : "Mostrar contraseña";
      verBtn.setAttribute("aria-pressed", String(ver));
      verBtn.setAttribute("aria-label", texto);
      verBtn.title = texto;
      verBtn.textContent = ver ? "🙈" : "👁";
      inputClave.focus();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = inputEmail.value.trim();
      const password = inputClave.value;
      if (!email) { setAviso("Escribí tu correo.", "no"); inputEmail.focus(); return; }
      if (!password) { setAviso("Escribí tu contraseña.", "no"); inputClave.focus(); return; }
      sessionStorage.setItem(SS_EMAIL, email);
      setAviso("");
      btn.disabled = true;
      btn.textContent = "Ingresando…";
      inputEmail.disabled = true;
      inputClave.disabled = true;
      verBtn.disabled = true;

      const r = await auth.ingresar(email, password);
      if (!raiz || vista !== "ingresar" || !raiz.contains(form)) return; // la vista cambió

      if (r.ok) {
        // owner y admin usan el mismo panel; la guardia de #duenio decide qué muestra
        location.hash = "duenio";
        return;
      }
      btn.disabled = false;
      btn.textContent = "Ingresar";
      inputEmail.disabled = false;
      inputClave.disabled = false;
      verBtn.disabled = false;
      inputClave.value = "";
      setAviso(esc(r.error?.texto || "No se pudo iniciar sesión. Probá de nuevo."), "no");
      (r.error?.tipo === "correo_invalido" ? inputEmail : inputClave).focus();
    });
  }

  // ---------- #duenio (guardia; el contenido del panel llega en el bloque 3) ----------
  function renderDuenio(est) {
    if (!est.session) {
      // Sin sesión: se reemplaza la entrada del historial, así "atrás" no vuelve a rebotar.
      location.replace("#ingresar");
      return;
    }
    if (!est.role) {
      raiz.innerHTML = marco(`
        <div class="panel-head"><div><h2>Panel de dueño</h2></div></div>
        ${avisoSinPermiso(est)}
        <div class="panel-acciones">
          ${est.errorPerfil ? `<button class="btn" type="button" data-reintentar>Reintentar</button>` : ""}
          ${botonSalir()}
        </div>`);
      engancharSalir();
      const r = raiz.querySelector("[data-reintentar]");
      if (r) r.addEventListener("click", () => { r.disabled = true; auth.recargarRol(); });
      return;
    }
    const esAdmin = est.role === "admin";
    raiz.innerHTML = marco(`
      <div class="panel-head">
        <div>
          <span class="tag">${esAdmin ? "Administrador" : "Dueño"}</span>
          <h2>Hola, ${esc(est.nombre || est.email)}</h2>
          <p class="card-loc">${esc(est.email)}</p>
        </div>
        ${botonSalir()}
      </div>
      <section class="panel-seccion" aria-labelledby="tit-props">
        <h3 id="tit-props">${esAdmin ? "Todos los alojamientos" : "Mis alojamientos"}</h3>
        <div id="props"><p class="card-loc">Cargando alojamientos…</p></div>
      </section>
      <section class="panel-seccion" aria-labelledby="tit-consultas">
        <h3 id="tit-consultas">Consultas recibidas</h3>
        <div id="consultas"></div>
      </section>
      <section class="panel-seccion" aria-labelledby="tit-resenas-pend">
        <h3 id="tit-resenas-pend">Reseñas pendientes</h3>
        <div id="resenas-pend"></div>
      </section>`,
      { angosto: false });
    engancharSalir();
    panelAlojamientos(raiz.querySelector("#props"), est);
    panelConsultas(raiz.querySelector("#consultas"), est);
    panelResenas(raiz.querySelector("#resenas-pend"), est);
  }

  // ---------- Panel: mis alojamientos (lista, alta, edición, fotos) ----------
  // Seguridad real en Supabase (supabase/migrations/20261208_aprobacion_y_fotos.sql):
  //  - RLS: el dueño solo lee/crea/edita lo suyo; el público solo ve 'aprobado'.
  //  - Trigger: al crear queda owner_id = auth.uid() y 'pendiente'; el dueño nunca cambia
  //    estado_aprobacion, y si edita datos relevantes de un aprobado vuelve a 'pendiente'.
  // Acá se envía igual owner_id/estado correctos y se filtra por owner_id, por las dudas.
  const sb = window.gpsSupabase;
  const fmt = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("es-AR");
  const LOCALIDADES = window.GPS_DATA?.localidades || {};
  const BUCKET = "fotos_propiedades";
  const MAX_FOTOS = 10;
  const MAX_MB = 5;
  const TIPOS_FOTO = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  const ESTADOS_APROB = {
    pendiente: { corto: "Pendiente", largo: "En revisión: todavía no se ve en el mapa" },
    aprobado: { corto: "Aprobado", largo: "Publicado en el mapa" },
    pausado: { corto: "Pausado", largo: "Pausado: no se ve en el mapa" },
  };
  const estadoDe = (r) => (ESTADOS_APROB[r?.estado_aprobacion] ? r.estado_aprobacion : "pendiente");
  const esMensual = (r) => /mensual/i.test(r?.modality || "") || r?.price_unit === "mes";
  const AVISO_REVISION = "Los alojamientos nuevos, y los cambios de nombre, dueño, ubicación, WhatsApp, fotos o requisitos, " +
    "pasan por una revisión de GPSAndino antes de verse en el mapa público.";

  // Nombre visible de cada columna (para los errores "falta completar…")
  const ETIQUETAS_COL = {
    name: "Nombre del alojamiento", owner_name: "Nombre del dueño", locality: "Localidad", paraje: "Paraje o barrio",
    whatsapp: "WhatsApp", price_amount: "Precio", min_nights: "Estadía mínima", deposit_percent: "Seña / depósito",
    checkin_time: "Check-in", checkout_time: "Check-out", lat: "Ubicación en el mapa", lng: "Ubicación en el mapa",
    modality: "Modalidad", price_unit: "Modalidad", requisitos: "Requisitos", imagenes_url: "Fotos",
  };

  // Error de Supabase (base o Storage) → texto para el dueño
  function textoErrorDatos(error, accion) {
    const code = String(error?.code || "");
    const msg = String(error?.message || error || "");
    const low = msg.toLowerCase();
    const status = Number(error?.status || error?.statusCode) || 0;
    if (code === "PGRST301" || status === 401 || /jwt|token.*expired/.test(low)) {
      return { texto: "Tu sesión venció. Salí y volvé a ingresar con tu correo y contraseña.", sesion: true };
    }
    // Mensajes propios de los triggers de la base (ya están en español)
    if (msg.startsWith("GPSAndino:")) return { texto: msg.slice("GPSAndino:".length).trim() };
    if (/failed to fetch|network|load failed|networkerror/.test(low)) {
      return { texto: "No hay conexión con el servidor. Revisá tu internet y probá de nuevo." };
    }
    if (code === "42501" || status === 403 || /permission|row-level security|policy|unauthorized/.test(low)) {
      return { texto: `No tenés permiso para ${accion}. Si creés que es un error, avisale al administrador.` };
    }
    if (code === "23502") {
      const col = (msg.match(/column "([^"]+)"/) || [])[1];
      return { texto: `Falta completar ${ETIQUETAS_COL[col] ? `“${ETIQUETAS_COL[col]}”` : "un dato obligatorio"}.` };
    }
    if (code === "23514") return { texto: "Algún dato no tiene un valor válido. Revisalo y probá de nuevo." };
    if (/^22/.test(code)) return { texto: "Algún dato tiene un formato inválido (números, horas o ubicación). Revisalo y probá de nuevo." };
    if (code === "42703" || code === "PGRST204") {
      return { texto: "Falta una actualización en la base de datos. Avisale al administrador de GPSAndino." };
    }
    if (status === 413 || /too large|maximum allowed size|exceeded/.test(low)) {
      return { texto: `Una de las fotos supera el máximo de ${MAX_MB} MB.` };
    }
    if (/mime|content type|invalid_mime/.test(low)) return { texto: "Formato de foto no permitido. Usá JPG, PNG o WebP." };
    if (/bucket not found/.test(low)) return { texto: "El depósito de fotos no está configurado. Avisale al administrador." };
    return { texto: `No se pudo ${accion}. Probá de nuevo en unos segundos.` };
  }

  // La vista puede cambiar mientras se espera a Supabase: cada carga verifica que su
  // contenedor siga en la página antes de tocarlo.
  const sigueVivo = (el) => raiz && raiz.contains(el);

  // imagenes_url puede venir como text[], null, texto con una URL o JSON: siempre → lista de URLs http(s)
  function urlsFotos(v) {
    let lista = v;
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("[")) { try { lista = JSON.parse(t); } catch { lista = t; } }
      if (typeof lista === "string") lista = lista.split(/[\s,]+/);
    }
    if (!Array.isArray(lista)) return [];
    return [...new Set(lista.map((u) => String(u ?? "").trim()).filter((u) => /^https?:\/\//i.test(u)))];
  }

  // URL pública → ruta dentro del bucket (para borrar el archivo). null si no es de este bucket.
  function rutaDeUrl(url) {
    const marca = `/storage/v1/object/public/${BUCKET}/`;
    const i = String(url).indexOf(marca);
    if (i < 0) return null;
    try { return decodeURIComponent(url.slice(i + marca.length).split(/[?#]/)[0]); } catch { return null; }
  }

  // Ruta única y segura: <uid>/<fecha base36>-<16 hex aleatorios>.<ext>. La extensión sale del
  // tipo real del archivo, nunca del nombre que puso el usuario (sin espacios, tildes ni "../").
  function rutaNueva(uid, file) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${uid}/${Date.now().toString(36)}-${hex}.${TIPOS_FOTO[file.type]}`;
  }

  async function borrarArchivos(rutas) {
    if (!rutas.length) return;
    try {
      const { error } = await sb.storage.from(BUCKET).remove(rutas);
      if (error) console.warn("Panel: no se pudieron borrar fotos de Storage:", error, rutas);
    } catch (e) {
      console.warn("Panel: no se pudieron borrar fotos de Storage:", e, rutas);
    }
  }

  function panelAlojamientos(el, est) {
    if (!sb) { el.innerHTML = `<div class="aviso no">El panel no está disponible: falta la conexión con la base de datos.</div>`; return; }
    if (!est.user?.id) { el.innerHTML = `<div class="aviso no">Tu sesión venció. Salí y volvé a ingresar.</div>`; return; }
    mostrarLista(el, est);
  }

  // ----- Lista -----
  function mostrarLista(el, est, avisoHtml = "") {
    const esAdmin = est.role === "admin";
    el.innerHTML = `
      <div class="aviso">🕓 ${esc(AVISO_REVISION)}${esAdmin ? " Como administrador, aprobás o pausás cada alojamiento con su selector de estado." : ""}</div>
      ${avisoHtml}
      <div class="panel-acciones">
        <button class="btn" type="button" data-nuevo>＋ Agregar alojamiento</button>
        <button class="btn sec" type="button" data-recargar>Actualizar</button>
      </div>
      <div data-lista><p class="card-loc">Cargando alojamientos…</p></div>`;
    el.querySelector("[data-nuevo]").addEventListener("click", () => abrirEditor(el, est, null));
    el.querySelector("[data-recargar]").addEventListener("click", () => mostrarLista(el, est));
    cargarLista(el, est, el.querySelector("[data-lista]"));
  }

  async function cargarLista(el, est, listaEl) {
    let data, error;
    try {
      // RLS ya limita a lo propio; el filtro por owner_id es además explícito.
      let q = sb.from("properties").select("*").order("name", { ascending: true });
      if (est.role !== "admin") q = q.eq("owner_id", est.user.id);
      ({ data, error } = await q);
    } catch (e) {
      error = e;
    }
    if (!sigueVivo(listaEl)) return;

    if (error) {
      console.error("Panel: no se pudieron leer los alojamientos:", error);
      const t = textoErrorDatos(error, "leer tus alojamientos");
      listaEl.innerHTML = `<div class="aviso no">${esc(t.texto)}</div>${t.sesion ? `<div class="panel-acciones">${botonSalir()}</div>` : ""}`;
      engancharSalir(listaEl);
      return;
    }
    const filas = data || [];
    if (!filas.length) {
      listaEl.innerHTML = `<div class="aviso">Todavía no tenés alojamientos. Tocá “Agregar alojamiento” para cargar el primero.</div>`;
      return;
    }

    listaEl.innerHTML = `<ul class="prop-lista">${filas.map((r) => propHtml(r, est)).join("")}</ul>`;
    listaEl.querySelectorAll(".prop-item").forEach((item) => {
      const fila = filas.find((r) => String(r.id) === item.dataset.prop);
      if (!fila) return;
      item.querySelector("[data-disp]")?.addEventListener("change", (e) => cambiarDisponibilidad(e.target, fila, est));
      item.querySelector("[data-aprob]")?.addEventListener("change", (e) => cambiarAprobacion(e.target, fila));
      item.querySelector("[data-editar]")?.addEventListener("click", () => abrirEditor(el, est, fila));
      item.querySelector(".prop-thumb img")?.addEventListener("error", (e) => e.target.remove(), { once: true });
    });
  }

  function badgeEstado(r) {
    const e = estadoDe(r);
    return `<span class="tag aprob-${e}" title="${esc(ESTADOS_APROB[e].largo)}">${esc(ESTADOS_APROB[e].largo)}</span>`;
  }

  function propHtml(r, est) {
    const mensual = esMensual(r);
    const id = esc(r.id);
    const portada = urlsFotos(r.imagenes_url)[0];
    const estado = est.role === "admin"
      ? `<label class="aprob-select">Estado
          <select data-aprob="${id}" aria-label="Estado de aprobación: ${esc(r.name)}">
            ${Object.entries(ESTADOS_APROB).map(([v, t]) => `<option value="${v}" ${v === estadoDe(r) ? "selected" : ""}>${t.corto}</option>`).join("")}
          </select></label>`
      : badgeEstado(r);
    return `<li class="prop-item" data-prop="${id}">
      <div class="prop-thumb" aria-hidden="true">${mensual ? "🏠" : "🏡"}${portada ? `<img src="${esc(portada)}" alt="" loading="lazy">` : ""}</div>
      <div class="prop-info">
        <strong>${esc(r.name)}</strong>
        <span class="card-loc">${esc(r.locality)} · ${esc(r.paraje)}</span>
        <span class="card-loc">${mensual ? "Mensual" : "Por día"} · ${fmt(r.price_amount)}${mensual ? "/mes" : "/noche"}
          ${r.is_test_property ? ` · <span class="tag ficticio">Prueba</span>` : ""}
          ${est.role === "admin" && r.owner_name ? ` · Dueño: ${esc(r.owner_name)}` : ""}</span>
        <div class="prop-aprob">${estado}</div>
      </div>
      <div class="prop-estado">
        <label class="switch">
          <input type="checkbox" data-disp="${id}" ${r.is_available ? "checked" : ""}
                 aria-label="Disponible: ${esc(r.name)}">
          <span class="slider" aria-hidden="true"></span>
          <span data-etiqueta>${r.is_available ? "Disponible" : "Ocupado"}</span>
        </label>
        <button class="btn sec" type="button" data-editar="${id}">Editar datos y fotos</button>
        <p class="sync" data-sync role="status" aria-live="polite"></p>
      </div>
    </li>`;
  }

  // Se guarda primero; la interfaz queda en el valor nuevo solo si la base lo confirma.
  async function cambiarDisponibilidad(input, fila, est) {
    const item = input.closest(".prop-item");
    const etiqueta = item.querySelector("[data-etiqueta]");
    const sync = item.querySelector("[data-sync]");
    const nuevo = input.checked;
    const setSync = (texto, tipo = "") => { sync.textContent = texto; sync.className = `sync ${tipo}`; };

    input.disabled = true;
    etiqueta.textContent = nuevo ? "Disponible" : "Ocupado";
    setSync("Guardando…", "guardando");

    let data, error;
    try {
      let q = sb.from("properties").update({ is_available: nuevo }).eq("id", fila.id);
      if (est.role !== "admin") q = q.eq("owner_id", est.user.id);
      // updated_at lo pone la base (trigger zz_properties_touch_updated_at, migración
      // 20261211): no se manda desde acá porque en "modo prueba" la base solo acepta
      // cambios de is_available. Se pide "*" para leerla sin romper si aún no existe.
      ({ data, error } = await q.select("*").maybeSingle());
    } catch (e) {
      error = e;
    }
    if (!sigueVivo(item)) return;
    input.disabled = false;

    // Sin error pero sin fila devuelta = RLS no dejó actualizar (no es tuya o perdiste el rol).
    if (error || !data || data.is_available !== nuevo) {
      console.error("Panel: no se pudo cambiar is_available:", error || "sin filas actualizadas (RLS)");
      input.checked = fila.is_available;
      etiqueta.textContent = fila.is_available ? "Disponible" : "Ocupado";
      const t = textoErrorDatos(error || { code: "42501" }, "cambiar este alojamiento");
      setSync(`✕ ${t.texto}`, "error");
      if (t.sesion) auth.recargarRol(); // si la sesión ya no es válida, la guardia redibuja
      return;
    }

    fila.is_available = data.is_available;
    if (data.updated_at) fila.updated_at = data.updated_at;
    else console.warn("GPSAndino: properties.updated_at no existe. Corré supabase/migrations/20261211_updated_at_propiedades.sql para mostrar \"Actualizado hoy\" en el catálogo.");
    const hora = new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
    setSync(data.estado_aprobacion === "aprobado"
      ? (data.is_available
        ? `✓ Guardado · ${hora}. Ya se ve en el mapa y el catálogo.`
        : `✓ Guardado · ${hora}. Oculto del mapa y del catálogo hasta que lo vuelvas a marcar disponible.`)
      : `✓ Guardado · ${hora}. Se va a ver cuando el alojamiento esté aprobado.`, "ok");
  }

  // Solo admin (la base rechaza este cambio a cualquier otro usuario)
  async function cambiarAprobacion(select, fila) {
    const item = select.closest(".prop-item");
    const sync = item.querySelector("[data-sync]");
    const setSync = (texto, tipo = "") => { sync.textContent = texto; sync.className = `sync ${tipo}`; };
    const anterior = estadoDe(fila);
    select.disabled = true;
    setSync("Guardando…", "guardando");
    let data, error;
    try {
      ({ data, error } = await sb.from("properties").update({ estado_aprobacion: select.value })
        .eq("id", fila.id).select("estado_aprobacion").maybeSingle());
    } catch (e) {
      error = e;
    }
    if (!sigueVivo(item)) return;
    select.disabled = false;
    if (error || !data) {
      console.error("Panel: no se pudo cambiar estado_aprobacion:", error || "sin filas (RLS)");
      select.value = anterior;
      setSync(`✕ ${textoErrorDatos(error || { code: "42501" }, "cambiar la aprobación").texto}`, "error");
      return;
    }
    fila.estado_aprobacion = data.estado_aprobacion;
    setSync(`✓ ${ESTADOS_APROB[estadoDe(data)].largo}`, "ok");
    avisar(`${fila.name}: ${ESTADOS_APROB[estadoDe(data)].corto}`);
  }

  // ----- Editor (alta y edición) -----
  function textoALista(v, max, largo) {
    return String(v || "").split(/\r?\n|,/).map((s) => s.trim().slice(0, largo)).filter(Boolean).slice(0, max);
  }

  function editorHtml(r, nuevo) {
    const mensual = esMensual(r);
    const minimo = mensual ? Math.max(1, Math.round((Number(r.min_nights) || 30) / 30)) : Number(r.min_nights) || 2;
    const amenities = Array.isArray(r.amenities) ? r.amenities.join("\n") : "";
    const hora = (h, def) => String(h || def).slice(0, 5);
    const aprobado = estadoDe(r) === "aprobado" && !nuevo;
    return `
      <div class="panel-head"><div>
        <h3 class="editor-titulo">${nuevo ? "Nuevo alojamiento" : `Editar “${esc(r.name)}”`}</h3>
        ${nuevo ? "" : badgeEstado(r)}
      </div></div>
      <div class="aviso">${nuevo
        ? "🕓 Al guardarlo queda <strong>pendiente de aprobación</strong>. GPSAndino lo revisa y, cuando lo aprueba, aparece en el mapa."
        : aprobado
          ? "⚠️ Si cambiás el nombre, el dueño, la ubicación, el WhatsApp, las fotos o los requisitos, el alojamiento <strong>sale del mapa hasta que GPSAndino apruebe los cambios</strong>. Precio, servicios, horarios y disponibilidad se actualizan al instante."
          : `🕓 ${esc(AVISO_REVISION)}`}</div>
      <form class="form editor" novalidate>
        <label>Nombre del alojamiento *<input name="name" required maxlength="80" value="${esc(r.name)}" placeholder="Ej: Cabaña del Bosque"></label>
        <div class="fila">
          <label>Localidad *<select name="locality" required>
            <option value="">Elegí…</option>
            ${Object.keys(LOCALIDADES).map((l) => `<option ${l === r.locality ? "selected" : ""}>${esc(l)}</option>`).join("")}
          </select></label>
          <label>Paraje o barrio *<input name="paraje" required maxlength="80" value="${esc(r.paraje)}" placeholder="Ej: Loma del Medio"></label>
        </div>
        <div class="fila">
          <label>Nombre del dueño (se muestra) *<input name="owner_name" required maxlength="80" value="${esc(r.owner_name)}"></label>
          <label>WhatsApp (con código de país)<input name="whatsapp" inputmode="tel" maxlength="20" value="${esc(r.whatsapp)}" placeholder="Ej: 5492944123456"></label>
        </div>

        <fieldset class="editor-grupo">
          <legend>Ubicación *</legend>
          <p class="card-loc">Tocá el mapa o arrastrá el marcador hasta donde está el alojamiento.</p>
          <div class="editor-mapa" data-mapa></div>
          <p class="card-loc" data-coords></p>
        </fieldset>

        <div class="fila">
          <label>Modalidad *<select name="modalidad">
            <option value="dia" ${mensual ? "" : "selected"}>Por día</option>
            <option value="mensual" ${mensual ? "selected" : ""}>Mensual</option>
          </select></label>
          <label><span data-precio-label>${mensual ? "Precio por mes *" : "Precio por noche *"}</span>
            <input name="price_amount" type="number" min="1" step="1" required value="${esc(r.price_amount ?? "")}"></label>
        </div>
        <div class="fila">
          <label><span data-min-label>${mensual ? "Contrato mínimo (meses) *" : "Estadía mínima (noches) *"}</span>
            <input name="minimo" type="number" min="1" max="${mensual ? 60 : 365}" step="1" required value="${minimo}"></label>
          <label><span data-senia-label>${mensual ? "Depósito (%)" : "Seña (%)"}</span>
            <input name="deposit_percent" type="number" min="0" max="100" step="1" value="${esc(r.deposit_percent ?? 30)}"></label>
        </div>
        <div class="fila" data-horarios ${mensual ? "hidden" : ""}>
          <label>Check-in<input name="checkin_time" type="time" value="${esc(hora(r.checkin_time, "14:00"))}"></label>
          <label>Check-out<input name="checkout_time" type="time" value="${esc(hora(r.checkout_time, "10:00"))}"></label>
        </div>
        <div class="editor-checks">
          <label class="check"><input type="checkbox" name="has_wifi" ${r.has_wifi ? "checked" : ""}> Wi-Fi</label>
          <label class="check"><input type="checkbox" name="pet_friendly" ${r.pet_friendly ? "checked" : ""}> Acepta mascotas</label>
          <label class="check"><input type="checkbox" name="has_firewood" ${r.has_firewood ? "checked" : ""}> Leña</label>
        </div>
        <label>Servicios (uno por línea)<textarea name="amenities" rows="3" maxlength="1200" placeholder="Wi-Fi / Starlink&#10;Parrilla&#10;Estacionamiento">${esc(amenities)}</textarea></label>
        <label>Requisitos para alquilar (uno por línea)<textarea name="requisitos" rows="3" maxlength="2000" placeholder="Recibo de sueldo&#10;No se permiten fiestas">${esc(r.requisitos || "")}</textarea></label>

        <fieldset class="editor-grupo">
          <legend>Fotos</legend>
          <p class="card-loc">Hasta ${MAX_FOTOS} fotos JPG, PNG o WebP de hasta ${MAX_MB} MB. La primera es la portada; ordenalas con las flechas.</p>
          <ul class="foto-lista" data-fotos></ul>
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-archivos>
          <button class="btn sec" type="button" data-agregar-fotos>＋ Agregar fotos</button>
        </fieldset>

        <div data-editor-aviso role="status" aria-live="polite"></div>
        <div class="panel-acciones">
          <button class="btn" type="submit" data-guardar>${nuevo ? "Guardar y enviar a revisión" : "Guardar cambios"}</button>
          <button class="btn sec" type="button" data-cancelar>Cancelar</button>
        </div>
      </form>`;
  }

  function abrirEditor(el, est, fila) {
    const nuevo = !fila;
    const r = fila || {
      owner_name: est.nombre && !String(est.nombre).includes("@") ? est.nombre : "",
      modality: "Por día", price_unit: "noche", min_nights: 2, deposit_percent: 30,
      checkin_time: "14:00", checkout_time: "10:00", has_wifi: false, pet_friendly: false, has_firewood: false,
    };
    // Limpieza propia del editor (mapa, vistas previas); también corre si se sale del panel.
    const limpiar = [];
    const cerrar = (avisoHtml = "") => { limpiar.splice(0).forEach((f) => f()); mostrarLista(el, est, avisoHtml); };
    limpiezas.push(() => limpiar.splice(0).forEach((f) => f()));

    el.innerHTML = editorHtml(r, nuevo);
    el.scrollIntoView({ block: "start" });
    const form = el.querySelector("form");
    const F = form.elements; // campos por nombre (form.name sería ambiguo)
    const avisoEl = el.querySelector("[data-editor-aviso]");
    const setAviso = (html, tipo = "") => { avisoEl.innerHTML = html ? `<div class="aviso ${tipo}">${html}</div>` : ""; };
    el.querySelector("[data-cancelar]").addEventListener("click", () => cerrar());

    // --- Modalidad: textos y valores por defecto ---
    F.modalidad.addEventListener("change", () => {
      const m = F.modalidad.value === "mensual";
      el.querySelector("[data-precio-label]").textContent = m ? "Precio por mes *" : "Precio por noche *";
      el.querySelector("[data-min-label]").textContent = m ? "Contrato mínimo (meses) *" : "Estadía mínima (noches) *";
      el.querySelector("[data-senia-label]").textContent = m ? "Depósito (%)" : "Seña (%)";
      el.querySelector("[data-horarios]").hidden = m;
      F.minimo.max = m ? 60 : 365;
      F.minimo.value = m ? 1 : 2;
    });

    // --- Ubicación (Leaflet ya está cargado para el mapa público) ---
    const ubic = { lat: Number(r.lat), lng: Number(r.lng), tocada: false };
    const tieneUbic = () => Number.isFinite(ubic.lat) && Number.isFinite(ubic.lng) && !(ubic.lat === 0 && ubic.lng === 0);
    const coordsEl = el.querySelector("[data-coords]");
    const pintarCoords = () => {
      coordsEl.textContent = tieneUbic() && (ubic.tocada || !nuevo)
        ? `📍 ${ubic.lat.toFixed(5)}, ${ubic.lng.toFixed(5)}`
        : "📍 Todavía no marcaste la ubicación.";
    };
    let mapa = null;
    let marcador = null;
    if (window.L) {
      const centro = tieneUbic() ? [ubic.lat, ubic.lng] : (LOCALIDADES[r.locality] ? [LOCALIDADES[r.locality].lat, LOCALIDADES[r.locality].lng] : [-42.06, -71.48]);
      mapa = L.map(el.querySelector("[data-mapa]"), { zoomControl: true, attributionControl: true }).setView(centro, tieneUbic() ? 14 : 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(mapa);
      const poner = (latlng, tocada) => {
        ubic.lat = latlng.lat; ubic.lng = latlng.lng;
        if (tocada) ubic.tocada = true;
        if (!marcador) {
          marcador = L.marker(latlng, { draggable: true, keyboard: true, title: "Ubicación del alojamiento" }).addTo(mapa);
          marcador.on("dragend", () => poner(marcador.getLatLng(), true));
        } else {
          marcador.setLatLng(latlng);
        }
        pintarCoords();
      };
      if (tieneUbic()) poner({ lat: ubic.lat, lng: ubic.lng }, false);
      mapa.on("click", (e) => poner(e.latlng, true));
      F.locality.addEventListener("change", () => {
        const c = LOCALIDADES[F.locality.value];
        if (c && !ubic.tocada) mapa.setView([c.lat, c.lng], 13);
      });
      requestAnimationFrame(() => mapa && mapa.invalidateSize());
      limpiar.push(() => { mapa.remove(); mapa = null; });
    } else {
      el.querySelector("[data-mapa]").innerHTML = `<div class="aviso no">No se pudo cargar el mapa. Recargá la página para marcar la ubicación.</div>`;
    }
    pintarCoords();

    // --- Fotos: [{ url } existentes | { file, preview } nuevas], en el orden en que se guardan ---
    const originales = urlsFotos(r.imagenes_url);
    let fotos = originales.map((url) => ({ url }));
    const listaFotos = el.querySelector("[data-fotos]");
    const inputArchivos = el.querySelector("[data-archivos]");
    const soltarPreview = (f) => { if (f.preview) URL.revokeObjectURL(f.preview); };
    limpiar.push(() => fotos.forEach(soltarPreview));

    function pintarFotos() {
      listaFotos.innerHTML = fotos.length
        ? fotos.map((f, i) => `<li class="foto-item">
            <img src="${esc(f.preview || f.url)}" alt="Foto ${i + 1}">
            <span class="foto-tags">${i === 0 ? `<span class="tag">Portada</span>` : ""}${f.file ? `<span class="tag ficticio">Nueva</span>` : ""}</span>
            <span class="foto-btns">
              <button type="button" data-mover="-1" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Mover la foto ${i + 1} antes">◀</button>
              <button type="button" data-mover="1" data-i="${i}" ${i === fotos.length - 1 ? "disabled" : ""} aria-label="Mover la foto ${i + 1} después">▶</button>
              <button type="button" data-quitar="${i}" aria-label="Quitar la foto ${i + 1}">✕</button>
            </span>
          </li>`).join("")
        : `<li class="card-loc">Sin fotos: en el mapa se muestra un ícono.</li>`;
      listaFotos.querySelectorAll("img").forEach((img) =>
        img.addEventListener("error", () => img.classList.add("rota"), { once: true }));
      el.querySelector("[data-agregar-fotos]").disabled = fotos.length >= MAX_FOTOS;
    }
    listaFotos.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled) return;
      if (b.dataset.quitar !== undefined) {
        const [f] = fotos.splice(Number(b.dataset.quitar), 1);
        if (f) soltarPreview(f);
      } else if (b.dataset.mover) {
        const i = Number(b.dataset.i);
        const j = i + Number(b.dataset.mover);
        if (j >= 0 && j < fotos.length) [fotos[i], fotos[j]] = [fotos[j], fotos[i]];
      }
      pintarFotos();
    });
    el.querySelector("[data-agregar-fotos]").addEventListener("click", () => inputArchivos.click());
    inputArchivos.addEventListener("change", () => {
      const rechazadas = [];
      for (const file of inputArchivos.files) {
        if (fotos.length >= MAX_FOTOS) { rechazadas.push(`${file.name}: ya hay ${MAX_FOTOS} fotos`); continue; }
        if (!TIPOS_FOTO[file.type]) { rechazadas.push(`${file.name}: formato no permitido (usá JPG, PNG o WebP)`); continue; }
        if (file.size > MAX_MB * 1024 * 1024) { rechazadas.push(`${file.name}: pesa más de ${MAX_MB} MB`); continue; }
        fotos.push({ file, preview: URL.createObjectURL(file) });
      }
      inputArchivos.value = "";
      setAviso(rechazadas.length ? `No se agregaron algunas fotos:<br>${rechazadas.map(esc).join("<br>")}` : "", rechazadas.length ? "no" : "");
      pintarFotos();
    });
    pintarFotos();

    // --- Guardar ---
    function leerCampos() {
      const v = (n) => String(F[n].value || "").trim();
      const errores = [];
      const mensual = F.modalidad.value === "mensual";
      const precio = Number(F.price_amount.value);
      const minimo = Number(F.minimo.value);
      const senia = F.deposit_percent.value === "" ? 0 : Number(F.deposit_percent.value);
      const wa = v("whatsapp").replace(/\D/g, "");

      if (!v("name")) errores.push("Escribí el nombre del alojamiento.");
      if (!LOCALIDADES[v("locality")]) errores.push("Elegí la localidad.");
      if (!v("paraje")) errores.push("Escribí el paraje o barrio.");
      if (!v("owner_name")) errores.push("Escribí el nombre del dueño que se muestra.");
      if (wa && (wa.length < 10 || wa.length > 15)) errores.push("El WhatsApp tiene que tener entre 10 y 15 números, con código de país (ej: 5492944123456).");
      if (!Number.isFinite(precio) || precio <= 0) errores.push("Poné un precio mayor a 0.");
      if (!Number.isInteger(minimo) || minimo < 1 || minimo > (mensual ? 60 : 365)) {
        errores.push(mensual ? "El contrato mínimo tiene que ser de 1 a 60 meses." : "La estadía mínima tiene que ser de 1 a 365 noches.");
      }
      if (!Number.isFinite(senia) || senia < 0 || senia > 100) errores.push("La seña o depósito tiene que ser entre 0 y 100 %.");
      if (!tieneUbic() || (nuevo && !ubic.tocada)) errores.push("Marcá en el mapa dónde está el alojamiento.");

      const campos = {
        name: v("name").slice(0, 80),
        owner_name: v("owner_name").slice(0, 80),
        locality: v("locality"),
        paraje: v("paraje").slice(0, 80),
        whatsapp: wa || null,
        modality: mensual ? "Mensual" : "Por día",
        price_unit: mensual ? "mes" : "noche",
        price_amount: Math.round(precio),
        min_nights: mensual ? minimo * 30 : minimo,
        deposit_percent: Math.round(senia),
        checkin_time: v("checkin_time") || "14:00",
        checkout_time: v("checkout_time") || "10:00",
        has_wifi: F.has_wifi.checked,
        pet_friendly: F.pet_friendly.checked,
        has_firewood: F.has_firewood.checked,
        amenities: textoALista(F.amenities.value, 20, 60),
        requisitos: String(F.requisitos.value || "").trim().slice(0, 2000) || null,
      };
      // La ubicación solo se envía si es nueva o si se movió (evita "cambios" por redondeo).
      if (nuevo || ubic.tocada) {
        campos.lat = Math.round(ubic.lat * 1e6) / 1e6;
        campos.lng = Math.round(ubic.lng * 1e6) / 1e6;
      }
      return { campos, errores };
    }

    // Igualdad tolerante: null/"" y "14:00"/"14:00:00" cuentan como iguales
    const normal = (x) => (x === "" || x === undefined ? null : Array.isArray(x) ? JSON.stringify(x) : typeof x === "string" && /^\d\d:\d\d:00$/.test(x) ? x.slice(0, 5) : x);
    const igual = (a, b) => (typeof a === "number" || typeof b === "number") && a !== null && b !== null
      ? Number(a) === Number(b)
      : normal(a) === normal(b);

    let guardando = false;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (guardando) return;
      const { campos, errores } = leerCampos();
      if (errores.length) {
        setAviso(errores.map(esc).join("<br>"), "no");
        avisoEl.scrollIntoView({ block: "nearest" });
        return;
      }
      const uid = est.user?.id;
      if (!uid) { setAviso("Tu sesión venció. Salí y volvé a ingresar.", "no"); return; }

      // ¿Qué cambió? (en una edición solo se envían los campos modificados)
      const cambios = nuevo ? campos : Object.fromEntries(Object.entries(campos).filter(([k, val]) => !igual(val, r[k])));
      const fotosCambiaron = fotos.length !== originales.length || fotos.some((f, i) => f.file || f.url !== originales[i]);
      if (!nuevo && !Object.keys(cambios).length && !fotosCambiaron) { setAviso("No hay cambios para guardar.", ""); return; }

      guardando = true;
      const btn = el.querySelector("[data-guardar]");
      form.querySelectorAll("input, select, textarea, button").forEach((x) => (x.disabled = true));
      const subidas = []; // rutas subidas en este intento (se borran si algo falla)
      try {
        // 1) Subir fotos nuevas (antes de tocar la base: si falla, no queda nada a medias)
        const pendientes = fotos.filter((f) => f.file);
        for (let i = 0; i < pendientes.length; i++) {
          btn.textContent = `Subiendo fotos ${i + 1}/${pendientes.length}…`;
          const f = pendientes[i];
          const ruta = rutaNueva(uid, f.file);
          const { error } = await sb.storage.from(BUCKET).upload(ruta, f.file, {
            contentType: f.file.type, cacheControl: "31536000", upsert: false,
          });
          if (!sigueVivo(form)) { await borrarArchivos([...subidas, ruta]); return; }
          if (error) throw Object.assign(error, { _accion: `subir la foto “${f.file.name}”` });
          subidas.push(ruta);
          f.ruta = ruta;
          f.urlNueva = sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
        }
        const urlsFinales = fotos.map((f) => f.urlNueva || f.url).filter((u) => /^https:\/\//i.test(u));
        if (fotosCambiaron) cambios.imagenes_url = urlsFinales.length ? urlsFinales : null;

        // 2) Guardar en properties
        btn.textContent = "Guardando…";
        let res;
        if (nuevo) {
          // owner_id = usuario logueado (nunca vacío ni ajeno) y siempre pendiente;
          // el trigger de la base lo vuelve a imponer aunque alguien altere esta llamada.
          res = await sb.from("properties")
            .insert({ ...cambios, owner_id: uid, estado_aprobacion: "pendiente", is_available: true })
            .select("*").single();
        } else {
          // Nunca se envía estado_aprobacion ni owner_id: lo decide la base.
          let q = sb.from("properties").update(cambios).eq("id", r.id);
          if (est.role !== "admin") q = q.eq("owner_id", uid);
          res = await q.select("*").maybeSingle();
        }
        if (!sigueVivo(form)) return;
        if (res.error || !res.data) {
          throw Object.assign(res.error || { code: "42501" }, { _accion: nuevo ? "crear el alojamiento" : "guardar los cambios" });
        }

        // 3) Borrar del bucket las fotos que se quitaron (solo las de tu carpeta; si falla no afecta)
        const quitadas = originales.filter((u) => !urlsFinales.includes(u)).map(rutaDeUrl)
          .filter((ruta) => ruta && (est.role === "admin" || ruta.startsWith(`${uid}/`)));
        borrarArchivos(quitadas);

        const fila = res.data;
        const estado = estadoDe(fila);
        const antes = nuevo ? null : estadoDe(r);
        const msg = nuevo
          ? `✓ “${esc(fila.name)}” se guardó y quedó <strong>pendiente de aprobación</strong>. Va a aparecer en el mapa cuando GPSAndino lo apruebe.`
          : estado === "pendiente" && antes === "aprobado"
            ? `✓ Cambios guardados. “${esc(fila.name)}” volvió a <strong>revisión</strong> y no se ve en el mapa hasta que GPSAndino lo apruebe.`
            : estado === "aprobado"
              ? `✓ Cambios guardados. “${esc(fila.name)}” sigue publicado en el mapa.`
              : `✓ Cambios guardados. Estado: <strong>${esc(ESTADOS_APROB[estado].largo)}</strong>.`;
        avisar(nuevo ? "Alojamiento enviado a revisión" : "Cambios guardados");
        cerrar(`<div class="aviso ok">${msg}</div>`);
      } catch (err) {
        console.error("Panel: error al guardar el alojamiento:", err);
        await borrarArchivos(subidas);
        fotos.forEach((f) => { delete f.urlNueva; delete f.ruta; });
        if (!sigueVivo(form)) return;
        const t = textoErrorDatos(err, err?._accion || "guardar el alojamiento");
        setAviso(`✕ ${esc(t.texto)}`, "no");
        if (t.sesion) auth.recargarRol();
        form.querySelectorAll("input, select, textarea, button").forEach((x) => (x.disabled = false));
        pintarFotos();
        btn.textContent = nuevo ? "Guardar y enviar a revisión" : "Guardar cambios";
        avisoEl.scrollIntoView({ block: "nearest" });
      } finally {
        guardando = false;
      }
    });
  }

  // ---------- Panel: consultas recibidas ----------
  // RLS: el dueño solo lee/actualiza las consultas con su owner_id, y el trigger de la
  // base solo le deja cambiar status y owner_note. El filtro .eq() es solo comodidad.
  const ESTADOS = [["nueva", "Nueva"], ["respondida", "Respondida"], ["aceptada", "Aceptada"], ["rechazada", "Rechazada"]];
  const COLS_CONSULTA = "id, property_id, owner_id, guest_name, guest_contact, start_date, end_date, months, guests, " +
    "with_pet, guarantee, comment, status, owner_note, created_at, updated_at";
  const fechaAR = (iso) => { if (!iso) return ""; const [y, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}/${y}`; };
  const cuando = (ts) => new Date(ts).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  // Usa el aviso flotante (#toast) del sitio
  function avisar(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(avisar.timer);
    avisar.timer = setTimeout(() => t.classList.remove("visible"), 4000);
  }

  function contactoHtml(contacto) {
    const c = String(contacto || "").trim();
    if (!c) return `📱 <span class="card-loc">No dejó contacto: no vas a poder responderle desde acá.</span>`;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return `✉️ <a href="mailto:${esc(c)}">${esc(c)}</a>`;
    const digitos = c.replace(/[^\d+]/g, "");
    if (digitos.replace(/\D/g, "").length >= 8) return `📱 <a href="tel:${esc(digitos)}">${esc(c)}</a>`;
    return `📱 ${esc(c)}`;
  }

  function panelConsultas(el, est) {
    if (!sb) return;
    const esAdmin = est.role === "admin";
    const nombres = new Map(); // property_id → nombre (Realtime no trae el join)
    let consultas = [];
    let filtro = "todas";

    el.innerHTML = `
      <div class="consultas-head">
        <div class="chip-row panel-filtros" id="c-filtros" role="group" aria-label="Filtrar consultas por estado"></div>
        <div class="consultas-vivo">
          <span class="en-vivo" id="c-vivo" role="status">Conectando…</span>
          <button class="link" type="button" id="c-recargar">Actualizar</button>
        </div>
      </div>
      <div id="c-estado"><p class="card-loc">Cargando consultas…</p></div>
      <ul class="consulta-lista" id="c-lista"></ul>`;
    const filtrosEl = el.querySelector("#c-filtros");
    const estadoEl = el.querySelector("#c-estado");
    const listaEl = el.querySelector("#c-lista");
    const vivoEl = el.querySelector("#c-vivo");

    // --- Filtros ---
    function pintarFiltros() {
      const cuenta = (s) => consultas.filter((c) => c.status === s).length;
      const opciones = [["todas", `Todas (${consultas.length})`], ...ESTADOS.map(([v, t]) => [v, `${t}s (${cuenta(v)})`])];
      filtrosEl.innerHTML = opciones
        .map(([v, t]) => `<button class="chip" type="button" data-filtro="${v}" aria-pressed="${filtro === v}">${t}</button>`)
        .join("");
    }
    filtrosEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-filtro]");
      if (!b) return;
      filtro = b.dataset.filtro;
      pintarFiltros();
      aplicarFiltro();
    });
    function aplicarFiltro() {
      let visibles = 0;
      listaEl.querySelectorAll(".consulta").forEach((li) => {
        li.hidden = filtro !== "todas" && li.dataset.estado !== filtro;
        if (!li.hidden) visibles++;
      });
      if (!consultas.length) {
        estadoEl.innerHTML = `<div class="aviso">Todavía no recibiste consultas. Cuando un turista consulte por ${esAdmin ? "un alojamiento" : "tus alojamientos"}, aparece acá al instante.</div>`;
      } else if (!visibles) {
        estadoEl.innerHTML = `<p class="card-loc">No hay consultas con ese estado.</p>`;
      } else {
        estadoEl.innerHTML = "";
      }
    }
    function refrescarResumen() { pintarFiltros(); aplicarFiltro(); }

    // --- Tarjeta de una consulta ---
    function crearItem(c) {
      const li = document.createElement("li");
      li.className = "consulta";
      li.dataset.id = c.id;
      pintarItem(li, c);
      return li;
    }

    function pintarItem(li, c) {
      li.dataset.estado = c.status;
      li.dataset.editando = "";
      li.classList.toggle("es-nueva", c.status === "nueva");
      const prop = nombres.get(String(c.property_id)) || "Alojamiento";
      const fechas = c.end_date
        ? `📅 ${fechaAR(c.start_date)} → ${fechaAR(c.end_date)}`
        : `📅 Desde ${fechaAR(c.start_date)}${c.months ? ` · ${c.months} ${c.months === 1 ? "mes" : "meses"}` : ""}`;
      li.innerHTML = `
        <div class="consulta-top">
          <div>
            <strong>${esc(c.guest_name)}</strong> <span class="card-loc">· ${esc(prop)}</span><br>
            <span class="card-loc">Recibida el ${cuando(c.created_at)}</span>
          </div>
          <select data-estado aria-label="Estado de la consulta de ${esc(c.guest_name)}">
            ${ESTADOS.map(([v, t]) => `<option value="${v}" ${v === c.status ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </div>
        <p class="consulta-datos">${fechas} · 👥 ${Number(c.guests) || 0} · 🐾 ${c.with_pet ? "Con mascota" : "Sin mascota"}${c.guarantee ? ` · 📄 ${esc(c.guarantee)}` : ""}</p>
        <p class="consulta-datos">${contactoHtml(c.guest_contact)}</p>
        ${c.comment ? `<p class="consulta-com">${esc(c.comment)}</p>` : ""}
        <div class="consulta-nota">
          <label>Nota interna (el turista no la ve)
            <textarea data-nota rows="2" maxlength="1000" placeholder="Ej: le escribí por WhatsApp el martes">${esc(c.owner_note || "")}</textarea>
          </label>
          <div class="consulta-nota-pie">
            <span class="sync" data-sync role="status" aria-live="polite"></span>
            <button class="btn sec" type="button" data-guardar-nota disabled>Guardar nota</button>
          </div>
        </div>`;

      const select = li.querySelector("[data-estado]");
      const nota = li.querySelector("[data-nota]");
      const btnNota = li.querySelector("[data-guardar-nota]");
      // El span se busca cada vez: si llega un cambio en vivo, la tarjeta se redibuja.
      const setSync = (texto, tipo = "") => {
        const s = li.querySelector("[data-sync]");
        if (s) { s.textContent = texto; s.className = `sync ${tipo}`; }
      };

      select.addEventListener("change", async () => {
        const anterior = c.status;
        select.disabled = true;
        setSync("Guardando…", "guardando");
        const r = await guardar(c, { status: select.value });
        if (!sigueVivo(li)) return;
        select.disabled = false;
        if (!r.ok) { select.value = anterior; setSync(`✕ ${r.texto}`, "error"); return; }
        li.dataset.estado = c.status;
        li.classList.toggle("es-nueva", c.status === "nueva");
        setSync("✓ Estado guardado", "ok");
        avisar(`Consulta de ${c.guest_name}: ${ESTADOS.find(([v]) => v === c.status)[1]}`);
        refrescarResumen();
      });

      nota.addEventListener("input", () => {
        const cambio = nota.value.trim() !== (c.owner_note || "");
        li.dataset.editando = cambio ? "1" : "";
        btnNota.disabled = !cambio;
        setSync(cambio ? "Sin guardar" : "");
      });

      btnNota.addEventListener("click", async () => {
        btnNota.disabled = true;
        nota.disabled = true;
        setSync("Guardando…", "guardando");
        const r = await guardar(c, { owner_note: nota.value.trim() || null });
        if (!sigueVivo(li)) return;
        nota.disabled = false;
        if (!r.ok) { btnNota.disabled = false; setSync(`✕ ${r.texto}`, "error"); return; }
        li.dataset.editando = "";
        setSync("✓ Nota guardada", "ok");
      });
    }

    async function guardar(c, cambios) {
      const { data, error } = await sb
        .from("inquiries")
        .update(cambios)
        .eq("id", c.id)
        .select("status, owner_note, updated_at")
        .maybeSingle();
      // Sin error pero sin fila = RLS no dejó (no es tuya o perdiste el rol)
      if (error || !data) {
        console.error("Panel: no se pudo actualizar la consulta:", error || "sin filas actualizadas (RLS)");
        const t = textoErrorDatos(error || { code: "42501" }, "actualizar esta consulta");
        if (t.sesion) auth.recargarRol();
        return { ok: false, texto: t.texto };
      }
      Object.assign(c, data);
      return { ok: true };
    }

    // --- Carga inicial ---
    async function cargar() {
      estadoEl.innerHTML = `<p class="card-loc">Cargando consultas…</p>`;
      let q = sb.from("inquiries").select(COLS_CONSULTA).order("created_at", { ascending: false }).limit(200);
      if (!esAdmin) q = q.eq("owner_id", est.user.id);
      const [res, props] = await Promise.all([q, sb.from("properties").select("id, name")]);
      if (!sigueVivo(el)) return;
      (props.data || []).forEach((p) => nombres.set(String(p.id), p.name));
      if (res.error) {
        console.error("Panel: no se pudieron leer las consultas:", res.error);
        const t = textoErrorDatos(res.error, "leer tus consultas");
        estadoEl.innerHTML = `<div class="aviso no">${esc(t.texto)}</div>`;
        return;
      }
      consultas = res.data;
      listaEl.replaceChildren(...consultas.map(crearItem));
      refrescarResumen();
    }
    el.querySelector("#c-recargar").addEventListener("click", cargar);

    // --- Tiempo real ---
    // Realtime aplica las mismas políticas RLS: solo llegan las consultas que podés leer.
    // Se suscribe antes de la carga para no perder una consulta que entre en el medio.
    const canal = sb
      .channel(`panel-consultas-${est.user.id}-${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inquiries", ...(esAdmin ? {} : { filter: `owner_id=eq.${est.user.id}` }) },
        (payload) => { if (sigueVivo(el)) aplicarCambioEnVivo(payload); }
      )
      .subscribe((status) => {
        if (!sigueVivo(el)) return;
        if (status === "SUBSCRIBED") {
          vivoEl.textContent = "● En vivo";
          vivoEl.className = "en-vivo ok";
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          vivoEl.textContent = "Sin aviso en vivo: tocá Actualizar para ver consultas nuevas";
          vivoEl.className = "en-vivo error";
        }
      });
    limpiezas.push(() => sb.removeChannel(canal));

    function aplicarCambioEnVivo({ eventType, new: fila, old }) {
      if (eventType === "INSERT") {
        if (consultas.some((c) => c.id === fila.id)) return;
        consultas.unshift(fila);
        const li = crearItem(fila);
        li.classList.add("recien");
        listaEl.prepend(li);
        avisar(`🔔 Nueva consulta de ${fila.guest_name} por ${nombres.get(String(fila.property_id)) || "tu alojamiento"}`);
      } else if (eventType === "UPDATE") {
        const c = consultas.find((x) => x.id === fila.id);
        if (!c) return;
        const iguales = c.updated_at === fila.updated_at;
        Object.assign(c, fila);
        const li = listaEl.querySelector(`.consulta[data-id="${fila.id}"]`);
        // No se pisa lo que el dueño está escribiendo ni el eco de su propio cambio.
        if (li && !iguales && !li.dataset.editando && !li.contains(document.activeElement)) pintarItem(li, c);
        else if (li) { li.dataset.estado = c.status; li.classList.toggle("es-nueva", c.status === "nueva"); }
      } else if (eventType === "DELETE") {
        consultas = consultas.filter((c) => c.id !== old.id);
        listaEl.querySelector(`.consulta[data-id="${old.id}"]`)?.remove();
      }
      refrescarResumen();
    }

    cargar();
  }

  // ---------- Panel: reseñas pendientes ----------
  // Seguridad real en Supabase (supabase/migrations/20261212_resenas.sql):
  //  - Admin: ve, aprueba y elimina todas.
  //  - Dueño: ve y aprueba las de SUS alojamientos; no puede eliminarlas ni editarlas
  //    (así no puede borrar una reseña negativa: eso lo decide GPSAndino).
  function panelResenas(el, est) {
    if (!sb) return;
    const esAdmin = est.role === "admin";
    el.innerHTML = `
      <div class="consultas-head">
        <p class="card-loc">${esAdmin
          ? "Se publican al aprobarlas. Eliminá las que sean spam o no correspondan."
          : "Las reseñas de tus alojamientos se publican al aprobarlas. Si alguna es spam, avisá a GPSAndino para que la elimine."}</p>
        <button class="link" type="button" data-recargar-resenas>Actualizar</button>
      </div>
      <div data-resenas-estado><p class="card-loc">Cargando reseñas…</p></div>
      <ul class="consulta-lista" data-resenas-lista></ul>`;
    const estadoEl = el.querySelector("[data-resenas-estado]");
    const listaEl = el.querySelector("[data-resenas-lista]");

    const estrellas = (n) => { const v = Math.max(1, Math.min(5, Math.round(Number(n) || 0))); return "★".repeat(v) + "☆".repeat(5 - v); };
    const vacio = () => {
      if (!listaEl.children.length) estadoEl.innerHTML = `<div class="aviso">No hay reseñas pendientes de revisión.</div>`;
    };

    function itemHtml(r, nombres) {
      return `<li class="consulta resena-pend" data-id="${esc(r.id)}">
        <div class="consulta-top">
          <div>
            <strong>${esc(r.autor_nombre || "Sin nombre")}</strong>
            <span class="card-loc">· ${esc(nombres.get(String(r.alojamiento_id)) || "Alojamiento")}</span><br>
            <span class="card-loc">Enviada el ${cuando(r.created_at)}</span>
          </div>
          <span class="resena-estrellas" role="img" aria-label="${Number(r.puntuacion) || 0} de 5 estrellas">${estrellas(r.puntuacion)}</span>
        </div>
        ${r.comentario ? `<p class="consulta-com">${esc(r.comentario)}</p>` : `<p class="card-loc">Sin comentario, solo puntuación.</p>`}
        <div class="resena-acciones">
          <span class="sync" data-sync role="status" aria-live="polite"></span>
          ${esAdmin ? `<button class="btn sec" type="button" data-eliminar>Eliminar</button>` : ""}
          <button class="btn" type="button" data-aprobar>Aprobar</button>
        </div>
      </li>`;
    }

    async function accion(li, tipo) {
      const id = li.dataset.id;
      const botones = li.querySelectorAll("button");
      const sync = li.querySelector("[data-sync]");
      botones.forEach((b) => { b.disabled = true; });
      sync.textContent = tipo === "aprobar" ? "Aprobando…" : "Eliminando…";
      sync.className = "sync guardando";
      let data, error;
      try {
        const q = sb.from("resenas");
        ({ data, error } = tipo === "aprobar"
          ? await q.update({ aprobada: true }).eq("id", id).select("id").maybeSingle()
          : await q.delete().eq("id", id).select("id").maybeSingle());
      } catch (e) { error = e; }
      if (!sigueVivo(li)) return;
      // Sin error pero sin fila = RLS no dejó (no es tuya o perdiste el rol)
      if (error || !data) {
        console.error(`Panel: no se pudo ${tipo} la reseña:`, error || "sin filas (RLS)");
        const t = textoErrorDatos(error || { code: "42501" }, tipo === "aprobar" ? "aprobar esta reseña" : "eliminar esta reseña");
        botones.forEach((b) => { b.disabled = false; });
        sync.textContent = `✕ ${t.texto}`;
        sync.className = "sync error";
        if (t.sesion) auth.recargarRol();
        return;
      }
      li.remove();
      avisar(tipo === "aprobar" ? "✓ Reseña aprobada: ya se ve en el catálogo" : "Reseña eliminada");
      vacio();
    }

    listaEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-aprobar], [data-eliminar]");
      if (!b) return;
      accion(b.closest(".resena-pend"), b.hasAttribute("data-aprobar") ? "aprobar" : "eliminar");
    });

    async function cargar() {
      estadoEl.innerHTML = `<p class="card-loc">Cargando reseñas…</p>`;
      // RLS ya limita al dueño a las de sus alojamientos
      const q = sb.from("resenas")
        .select("id, alojamiento_id, autor_nombre, puntuacion, comentario, aprobada, created_at")
        .eq("aprobada", false)
        .order("created_at", { ascending: false })
        .limit(100);
      const [res, props] = await Promise.all([q, sb.from("properties").select("id, name")]);
      if (!sigueVivo(el)) return;
      if (res.error) {
        console.error("Panel: no se pudieron leer las reseñas:", res.error);
        const falta = ["42703", "PGRST204", "PGRST205"].includes(String(res.error.code));
        estadoEl.innerHTML = `<div class="aviso no">${falta
          ? "Falta aplicar la migración de reseñas (supabase/migrations/20261212_resenas.sql)."
          : esc(textoErrorDatos(res.error, "leer las reseñas").texto)}</div>`;
        listaEl.innerHTML = "";
        return;
      }
      const nombres = new Map((props.data || []).map((p) => [String(p.id), p.name]));
      listaEl.innerHTML = res.data.map((r) => itemHtml(r, nombres)).join("");
      estadoEl.innerHTML = "";
      vacio();
    }
    el.querySelector("[data-recargar-resenas]").addEventListener("click", cargar);
    cargar();
  }

  window.gpsOwner = { mostrar, ocultar };
})();
