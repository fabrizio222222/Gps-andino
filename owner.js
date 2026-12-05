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

  // Si la sesión cambia (otra pestaña, salir, vuelve el enlace) se redibuja la vista.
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
        <p class="card-loc">Te enviamos un enlace a tu correo para entrar, sin contraseña.</p>
      </div></div>
      <div id="ing-aviso" role="status" aria-live="polite"></div>
      <form class="form" id="ing-form" novalidate>
        <label>Tu correo
          <input type="email" name="email" required autocomplete="email" inputmode="email"
                 placeholder="nombre@correo.com" value="${esc(sessionStorage.getItem(SS_EMAIL) || "")}">
        </label>
        <button class="btn full" type="submit" id="ing-btn">Enviarme el enlace</button>
      </form>
      <p class="card-loc">Solo pueden entrar dueños habilitados por GPSAndino.</p>`);

    const form = raiz.querySelector("#ing-form");
    const input = form.email;
    const btn = raiz.querySelector("#ing-btn");
    const avisoEl = raiz.querySelector("#ing-aviso");
    const setAviso = (html, tipo = "") => { avisoEl.innerHTML = html ? `<div class="aviso ${tipo}">${html}</div>` : ""; };

    // Error que trajo la vuelta del enlace (vencido, otro navegador, etc.)
    if (est.error) setAviso(esc(est.error.texto), "no");

    // Cuenta regresiva del botón mientras Supabase no permite otro envío
    let timer = null;
    const textoBtn = (enviado) => (enviado ? "Reenviar el enlace" : "Enviarme el enlace");
    let yaEnviado = false;
    function actualizarEspera() {
      const s = auth.esperaRestante();
      if (s > 0) {
        btn.disabled = true;
        btn.textContent = `${textoBtn(yaEnviado)} (${s} s)`;
      } else {
        btn.disabled = false;
        btn.textContent = textoBtn(yaEnviado);
        clearInterval(timer);
        timer = null;
      }
    }
    function arrancarEspera() {
      actualizarEspera();
      if (!timer && auth.esperaRestante() > 0) timer = setInterval(actualizarEspera, 1000);
    }
    limpiezas.push(() => clearInterval(timer));
    arrancarEspera();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = input.value.trim();
      if (!email) { setAviso("Escribí tu correo.", "no"); input.focus(); return; }
      sessionStorage.setItem(SS_EMAIL, email);
      btn.disabled = true;
      btn.textContent = "Enviando…";
      input.disabled = true;

      const r = await auth.enviarEnlace(email);
      if (!raiz || vista !== "ingresar") return; // el usuario se fue de la vista
      input.disabled = false;

      if (r.ok) {
        yaEnviado = true;
        setAviso(`✉️ Te enviamos un enlace a <strong>${esc(r.email)}</strong>.<br>
          Abrilo <strong>en este mismo navegador</strong>. Puede tardar unos minutos; si no llega, revisá spam o correo no deseado.`, "ok");
      } else {
        setAviso(esc(r.error.texto), "no");
        if (r.error.tipo === "correo_invalido") input.focus();
      }
      arrancarEspera();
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
      </section>`,
      { angosto: false });
    engancharSalir();
    panelAlojamientos(raiz.querySelector("#props"), est);
    panelConsultas(raiz.querySelector("#consultas"), est);
  }

  // ---------- Panel: disponibilidad de mis alojamientos ----------
  const sb = window.gpsSupabase;
  const fmt = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("es-AR");
  const COLS = "id, name, locality, paraje, modality, price_unit, price_amount, is_available, is_test_property, owner_name";

  // Error de Supabase al leer/escribir → texto para el dueño
  function textoErrorDatos(error, accion) {
    const code = String(error?.code || "");
    const msg = String(error?.message || "").toLowerCase();
    if (code === "PGRST301" || error?.status === 401 || /jwt|token.*expired/.test(msg)) {
      return { texto: "Tu sesión venció. Salí y volvé a ingresar con un enlace nuevo.", sesion: true };
    }
    if (code === "42501" || /permission|row-level security|policy/.test(msg)) {
      return { texto: `No tenés permiso para ${accion}. Si creés que es un error, avisale al administrador.` };
    }
    if (/failed to fetch|network|load failed/.test(msg)) {
      return { texto: "No hay conexión con el servidor. Revisá tu internet y probá de nuevo." };
    }
    return { texto: `No se pudo ${accion}. Probá de nuevo en unos segundos.` };
  }

  // La vista puede cambiar mientras se espera a Supabase: cada carga verifica que su
  // contenedor siga en la página antes de tocarlo.
  const sigueVivo = (el) => raiz && raiz.contains(el);

  async function panelAlojamientos(el, est) {
    if (!sb) { el.innerHTML = `<div class="aviso no">Supabase no está configurado.</div>`; return; }

    // Filtro de comodidad: RLS impide igual escribir en cabañas ajenas.
    let q = sb.from("properties").select(COLS).order("name", { ascending: true });
    if (est.role !== "admin") q = q.eq("owner_id", est.user.id);
    const { data, error } = await q;
    if (!sigueVivo(el)) return;

    if (error) {
      console.error("Panel: no se pudieron leer los alojamientos:", error);
      const t = textoErrorDatos(error, "leer tus alojamientos");
      el.innerHTML = `<div class="aviso no">${esc(t.texto)}</div>
        <div class="panel-acciones">${t.sesion ? botonSalir() : `<button class="btn sec" type="button" data-recargar>Reintentar</button>`}</div>`;
      el.querySelector("[data-recargar]")?.addEventListener("click", () => {
        el.innerHTML = `<p class="card-loc">Cargando alojamientos…</p>`;
        panelAlojamientos(el, est);
      });
      engancharSalir(el);
      return;
    }

    if (!data.length) {
      el.innerHTML = `<div class="aviso">Todavía no tenés alojamientos asignados a tu cuenta.
        Pedile al administrador de GPSAndino que te los asigne y después tocá “Actualizar”.</div>
        <div class="panel-acciones"><button class="btn sec" type="button" data-recargar>Actualizar</button></div>`;
      el.querySelector("[data-recargar]").addEventListener("click", () => {
        el.innerHTML = `<p class="card-loc">Cargando alojamientos…</p>`;
        panelAlojamientos(el, est);
      });
      return;
    }

    el.innerHTML = `<ul class="prop-lista">${data.map((r) => propHtml(r, est)).join("")}</ul>`;
    el.querySelectorAll("[data-disp]").forEach((input) => {
      const fila = data.find((r) => String(r.id) === input.dataset.disp);
      input.addEventListener("change", () => cambiarDisponibilidad(input, fila));
    });
  }

  function propHtml(r, est) {
    const mensual = /mensual/i.test(r.modality || "") || r.price_unit === "mes";
    const id = esc(r.id);
    return `<li class="prop-item" data-prop="${id}">
      <div class="prop-info">
        <strong>${esc(r.name)}</strong>
        <span class="card-loc">${esc(r.locality)} · ${esc(r.paraje)}</span>
        <span class="card-loc">${mensual ? "Mensual" : "Por día"} · ${fmt(r.price_amount)}${mensual ? "/mes" : "/noche"}
          ${r.is_test_property ? ` · <span class="tag ficticio">Prueba</span>` : ""}
          ${est.role === "admin" && r.owner_name ? ` · Dueño: ${esc(r.owner_name)}` : ""}</span>
      </div>
      <div class="prop-estado">
        <label class="switch">
          <input type="checkbox" data-disp="${id}" ${r.is_available ? "checked" : ""}
                 aria-label="Disponible: ${esc(r.name)}">
          <span class="slider" aria-hidden="true"></span>
          <span data-etiqueta>${r.is_available ? "Disponible" : "Ocupado"}</span>
        </label>
        <p class="sync" data-sync role="status" aria-live="polite"></p>
      </div>
    </li>`;
  }

  // Se guarda primero; la interfaz queda en el valor nuevo solo si la base lo confirma.
  async function cambiarDisponibilidad(input, fila) {
    const item = input.closest(".prop-item");
    const etiqueta = item.querySelector("[data-etiqueta]");
    const sync = item.querySelector("[data-sync]");
    const nuevo = input.checked;
    const setSync = (texto, tipo = "") => { sync.textContent = texto; sync.className = `sync ${tipo}`; };

    input.disabled = true;
    etiqueta.textContent = nuevo ? "Disponible" : "Ocupado";
    setSync("Guardando…", "guardando");

    const { data, error } = await sb
      .from("properties")
      .update({ is_available: nuevo })
      .eq("id", fila.id)
      .select("is_available")
      .maybeSingle();
    if (!sigueVivo(item)) return;
    input.disabled = false;

    // Sin error pero sin fila devuelta = RLS no dejó actualizar (no es tuya o perdiste el rol).
    if (error || !data || data.is_available !== nuevo) {
      console.error("Panel: no se pudo cambiar is_available:", error || "sin filas actualizadas (RLS)");
      input.checked = fila.is_available;
      etiqueta.textContent = fila.is_available ? "Disponible" : "Ocupado";
      const t = error ? textoErrorDatos(error, "cambiar este alojamiento")
                      : textoErrorDatos({ code: "42501" }, "cambiar este alojamiento");
      setSync(`✕ ${t.texto}`, "error");
      if (t.sesion) auth.recargarRol(); // si la sesión ya no es válida, la guardia redibuja
      return;
    }

    fila.is_available = data.is_available;
    const hora = new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
    setSync(`✓ Guardado · ${hora}. Ya se ve así en el catálogo.`, "ok");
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

  window.gpsOwner = { mostrar, ocultar };
})();
