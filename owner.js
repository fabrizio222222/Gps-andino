// Vistas protegidas de GPSAndino (window.gpsOwner): #ingresar, #duenio y #admin.
// Cada consulta se filtra por owner_id para claridad, pero quien impide ver o tocar
// datos de otros dueños son las políticas RLS de Supabase.
(() => {
  const sb = window.gpsSupabase;
  const auth = window.gpsAuth;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("es-AR");
  const fechaAR = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
  const ESTADOS = [["nueva", "Nueva"], ["respondida", "Respondida"], ["aceptada", "Aceptada"], ["rechazada", "Rechazada"]];

  let el = null;          // contenedor de la vista
  let vistaActual = null;
  let canal = null;       // suscripción Realtime del panel
  let datos = { cabanas: [], consultas: [], pestana: "cabanas", filtro: "todas" };
  let quitarOyente = null;

  let toastTimer;
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("visible"), 2600);
  }

  function cabecera(titulo, conSalir) {
    const u = auth.estado;
    return `<div class="panel-head">
      <div>
        <a href="#" class="link">← Volver al catálogo</a>
        <h2>${titulo}</h2>
        ${u.user ? `<p class="card-loc">${esc(u.nombre)} · ${esc(u.user.email)}</p>` : ""}
      </div>
      ${conSalir ? `<button class="btn sec" data-salir>Salir</button>` : ""}
    </div>`;
  }

  function cablearSalir() {
    const b = el.querySelector("[data-salir]");
    if (b) b.addEventListener("click", async () => {
      b.disabled = true;
      await auth.salir();
      location.hash = "";
    });
  }

  // ---------- Entrada ----------
  async function mostrar(vista, contenedor) {
    el = contenedor;
    vistaActual = vista;
    el.innerHTML = `<p class="empty">Cargando…</p>`;
    await auth.listo;
    if (vistaActual !== vista) return; // el usuario ya navegó a otra vista

    // Re-render si cambia la sesión (login en otra pestaña, logout, token vencido)
    if (!quitarOyente) quitarOyente = auth.onCambio(() => { if (vistaActual) mostrar(vistaActual, el); });

    if (!sb) { el.innerHTML = `<div class="panel"><div class="aviso no">Supabase no está configurado.</div></div>`; return; }

    if (vista === "ingresar") {
      if (auth.estado.user) { location.hash = auth.estado.role === "admin" ? "admin" : "duenio"; return; }
      return renderLogin();
    }

    const req = auth.requireRole(vista === "admin" ? ["admin"] : ["owner", "admin"]);
    if (!req.ok) {
      if (req.motivo === "sin-sesion") { location.hash = "ingresar"; return; }
      return renderSinPermiso(vista);
    }
    if (vista === "admin") return renderAdmin();
    return abrirPanel();
  }

  function ocultar() {
    vistaActual = null;
    if (canal) { sb.removeChannel(canal); canal = null; }
    if (quitarOyente) { quitarOyente(); quitarOyente = null; }
  }

  function renderLogin() {
    el.innerHTML = `<div class="panel panel-angosto">
      ${cabecera("Ingreso para dueños", false)}
      <p>Te enviamos un enlace a tu email para entrar, sin contraseña.</p>
      <form class="form" id="form-login" novalidate>
        <label>Email<input type="email" name="email" autocomplete="email" required placeholder="tu@email.com"></label>
        <p class="err" id="login-err"></p>
        <button class="btn full" type="submit">Enviarme el enlace</button>
      </form>
      <p class="card-loc" style="margin-top:12px">¿Todavía no tenés cuenta? El acceso es por invitación: pedíselo al administrador de GPSAndino.</p>
    </div>`;
    const form = el.querySelector("#form-login");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = form.email.value.trim();
      const err = form.querySelector("#login-err");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Escribí un email válido."; return; }
      const btn = form.querySelector("button");
      btn.disabled = true;
      err.textContent = "";
      const r = await auth.entrar(email);
      if (!r.ok) { err.textContent = r.mensaje; btn.disabled = false; return; }
      form.outerHTML = `<div class="aviso">📩 Si <strong>${esc(email)}</strong> está habilitado como dueño, en unos minutos te llega un enlace para entrar. Abrilo en este mismo navegador.</div>`;
    });
  }

  function renderSinPermiso(vista) {
    const msg = vista === "admin"
      ? "Esta sección es solo para administración."
      : "Tu cuenta todavía no tiene permisos de dueño. Pedile al administrador que te habilite.";
    el.innerHTML = `<div class="panel panel-angosto">
      ${cabecera("Sin permisos", true)}
      <div class="aviso no">${msg}</div>
    </div>`;
    cablearSalir();
  }

  function renderAdmin() {
    el.innerHTML = `<div class="panel">
      ${cabecera("Administración", true)}
      <div class="aviso">Panel de administración en preparación. Por ahora, el alta de dueños y la asignación de cabañas se hacen desde Supabase (ver <code>supabase/README.md</code>).</div>
      <p><a href="#duenio" class="link">Ir a mis cabañas</a></p>
    </div>`;
    cablearSalir();
  }

  // ---------- Panel del dueño ----------
  async function abrirPanel() {
    const uid = auth.estado.user.id;
    el.innerHTML = `<div class="panel">${cabecera("Panel del dueño", true)}<p class="empty">Cargando tus cabañas…</p></div>`;
    cablearSalir();
    try {
      await Promise.all([cargarCabanas(uid), cargarConsultas(uid)]);
    } catch (e) {
      console.error("Error cargando el panel:", e);
      el.querySelector(".empty").textContent = "No se pudieron cargar tus datos. ¿Se aplicó la migración de Supabase?";
      return;
    }
    if (vistaActual !== "duenio") return;
    renderPanel();
    suscribir(uid);
  }

  async function cargarCabanas(uid) {
    const { data, error } = await sb
      .from("properties")
      .select("id, name, locality, paraje, modality, price_amount, price_unit, is_available")
      .eq("owner_id", uid)
      .order("name");
    if (error) throw error;
    datos.cabanas = data;
  }

  async function cargarConsultas(uid) {
    const { data, error } = await sb
      .from("inquiries")
      .select("*, properties(name)")
      .eq("owner_id", uid)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    datos.consultas = data;
  }

  function suscribir(uid) {
    if (canal) sb.removeChannel(canal);
    canal = sb
      .channel(`duenio-${uid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inquiries", filter: `owner_id=eq.${uid}` }, async (ev) => {
        try { await cargarConsultas(uid); } catch (e) { console.error(e); return; }
        if (vistaActual !== "duenio") return;
        renderPanel();
        if (ev.eventType === "INSERT") toast("📩 Nueva consulta");
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "properties", filter: `owner_id=eq.${uid}` }, (ev) => {
        const c = datos.cabanas.find((x) => x.id === ev.new.id);
        if (!c || c.is_available === ev.new.is_available) return;
        c.is_available = ev.new.is_available;
        if (vistaActual === "duenio") renderPanel();
      })
      .subscribe();
  }

  function renderPanel() {
    const nuevas = datos.consultas.filter((c) => c.status === "nueva").length;
    const p = datos.pestana;
    el.innerHTML = `<div class="panel">
      ${cabecera("Panel del dueño", true)}
      <div class="chip-row panel-tabs" role="tablist">
        <button class="chip" role="tab" data-tab="cabanas" aria-selected="${p === "cabanas"}" aria-pressed="${p === "cabanas"}">🏡 Mis cabañas (${datos.cabanas.length})</button>
        <button class="chip" role="tab" data-tab="consultas" aria-selected="${p === "consultas"}" aria-pressed="${p === "consultas"}">📩 Consultas${nuevas ? ` · ${nuevas} nuevas` : ""}</button>
      </div>
      <div id="panel-cuerpo">${p === "cabanas" ? cabanasHtml() : consultasHtml()}</div>
    </div>`;
    cablearSalir();
    el.querySelectorAll("[data-tab]").forEach((b) =>
      b.addEventListener("click", () => { datos.pestana = b.dataset.tab; renderPanel(); })
    );
    if (p === "cabanas") cablearCabanas(); else cablearConsultas();
  }

  function cabanasHtml() {
    if (!datos.cabanas.length) {
      return `<div class="aviso">Todavía no tenés cabañas asignadas. Pedile al administrador que las vincule a tu cuenta.</div>`;
    }
    return `<ul class="cards">${datos.cabanas.map((c) => `
      <li class="card panel-card">
        <div class="card-body">
          <h3>${esc(c.name)}</h3>
          <p class="card-loc">${esc(c.locality)} · ${esc(c.paraje)} · ${esc(c.modality)} · ${fmt(c.price_amount)}/${esc(c.price_unit || "")}</p>
          <label class="switch" style="margin-top:8px">
            <input type="checkbox" data-disp="${esc(c.id)}" ${c.is_available ? "checked" : ""}>
            <span class="slider"></span>
            <span>${c.is_available ? "Disponible" : "Ocupado"}</span>
          </label>
        </div>
      </li>`).join("")}</ul>`;
  }

  function cablearCabanas() {
    el.querySelectorAll("[data-disp]").forEach((sw) =>
      sw.addEventListener("change", async () => {
        const c = datos.cabanas.find((x) => x.id === sw.dataset.disp);
        const nuevo = sw.checked;
        sw.disabled = true;
        // Se guarda primero; la interfaz cambia solo si la base confirma.
        const { data, error } = await sb
          .from("properties")
          .update({ is_available: nuevo })
          .eq("id", c.id)
          .eq("owner_id", auth.estado.user.id)
          .select("is_available")
          .maybeSingle();
        if (error || !data || data.is_available !== nuevo) {
          console.error("No se pudo guardar is_available:", error || "sin filas (¿RLS?)");
          toast("✕ No se pudo guardar: no se cambió nada");
        } else {
          c.is_available = data.is_available;
          toast(`✓ ${c.name} → ${nuevo ? "Disponible" : "Ocupado"}`);
        }
        renderPanel();
      })
    );
  }

  function consultasHtml() {
    const f = datos.filtro;
    const lista = datos.consultas.filter((c) => f === "todas" || c.status === f);
    const chips = [["todas", "Todas"], ...ESTADOS]
      .map(([v, t]) => `<button class="chip" data-filtro="${v}" aria-pressed="${f === v}">${t}</button>`).join("");
    const items = lista.map((c) => {
      const fechas = c.end_date
        ? `${fechaAR(c.start_date)} → ${fechaAR(c.end_date)}`
        : `Desde ${fechaAR(c.start_date)}${c.months ? ` · ${c.months} ${c.months === 1 ? "mes" : "meses"}` : ""}`;
      return `<li class="card panel-card consulta ${c.status === "nueva" ? "es-nueva" : ""}">
        <div class="card-body">
          <div class="consulta-top">
            <h3>${esc(c.guest_name)}</h3>
            <select data-estado="${esc(c.id)}" aria-label="Estado de la consulta">
              ${ESTADOS.map(([v, t]) => `<option value="${v}" ${c.status === v ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
          <p class="card-loc">${esc(c.properties?.name || "Cabaña")} · recibida ${fechaAR(c.created_at)}</p>
          <p class="consulta-datos">📅 ${fechas} · 👥 ${c.guests} · 🐾 ${c.with_pet ? "Sí" : "No"}${c.guarantee ? ` · 📄 ${esc(c.guarantee)}` : ""}</p>
          ${c.guest_contact ? `<p class="consulta-datos">📱 ${esc(c.guest_contact)}</p>` : ""}
          ${c.comment ? `<p class="consulta-com">💬 ${esc(c.comment)}</p>` : ""}
        </div>
      </li>`;
    }).join("");
    return `<div class="chip-row panel-filtros">${chips}</div>
      ${lista.length ? `<ul class="cards">${items}</ul>` : `<p class="empty">No hay consultas${f === "todas" ? " todavía" : " en este estado"}.</p>`}`;
  }

  function cablearConsultas() {
    el.querySelectorAll("[data-filtro]").forEach((b) =>
      b.addEventListener("click", () => { datos.filtro = b.dataset.filtro; renderPanel(); })
    );
    el.querySelectorAll("[data-estado]").forEach((s) =>
      s.addEventListener("change", async () => {
        const c = datos.consultas.find((x) => x.id === s.dataset.estado);
        const nuevo = s.value;
        s.disabled = true;
        const { data, error } = await sb
          .from("inquiries")
          .update({ status: nuevo })
          .eq("id", c.id)
          .select("status")
          .maybeSingle();
        if (error || !data) {
          console.error("No se pudo cambiar el estado:", error || "sin filas (¿RLS?)");
          toast("✕ No se pudo cambiar el estado");
        } else {
          c.status = data.status;
          toast("✓ Estado actualizado");
        }
        renderPanel();
      })
    );
  }

  window.gpsOwner = { mostrar, ocultar };
})();
