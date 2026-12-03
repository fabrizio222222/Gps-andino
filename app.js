(async () => {
  const { localidades, colores } = window.GPS_DATA;
  const sb = window.gpsSupabase;
  let propiedades = [];
  let FICTICIO_ID = null; // la fila con is_test_property = true

  // Texto que viene de la base: siempre escapado antes de meterlo en el HTML
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Fila de public.properties -> objeto que usa la interfaz (strings ya escapados; r = fila original)
  function desdeFila(r) {
    const mensual = /mensual/i.test(r.modality || "") || r.price_unit === "mes";
    const amenities = Array.isArray(r.amenities) ? [...r.amenities] : [];
    if (r.has_firewood && !amenities.some((a) => /leña/i.test(a))) amenities.push("Leña");
    const wifiTxt = amenities.find((a) => /wi-?fi|starlink/i.test(a)) || "Wi-Fi";
    const minMeses = Math.max(1, Math.round((r.min_nights || 30) / 30));
    const requisitos = mensual
      ? [
          `Contrato mínimo de ${minMeses} ${minMeses === 1 ? "mes" : "meses"}`,
          `Depósito del ${r.deposit_percent ?? 0}% de un mes para reservar`,
          r.pet_friendly ? "Mascotas permitidas" : "No se aceptan mascotas",
        ]
      : [
          `Estadía mínima de ${r.min_nights} noches`,
          `Seña del ${r.deposit_percent}% para confirmar la reserva`,
          `Check-in ${r.checkin_time} · Check-out ${r.checkout_time}`,
          r.pet_friendly ? "Mascotas bienvenidas (avisar al consultar)" : "No se aceptan mascotas",
        ];
    return {
      r,
      id: String(r.id),
      ficticio: !!r.is_test_property,
      nombre: esc(r.name),
      duenio: esc(r.owner_name),
      localidad: esc(r.locality),
      paraje: esc(r.paraje),
      lat: Number(r.lat),
      lng: Number(r.lng),
      modalidad: mensual ? "mensual" : "dia",
      precio: Number(r.price_amount) || 0,
      disponible: !!r.is_available,
      mascotas: !!r.pet_friendly,
      wifi: !!r.has_wifi,
      wifiDetalle: esc(wifiTxt),
      servicios: amenities.map(esc),
      minNoches: r.min_nights,
      minMeses,
      checkIn: esc(r.checkin_time),
      checkOut: esc(r.checkout_time),
      senia: Number(r.deposit_percent) || 0,
      requisitos: requisitos.map(esc),
      descripcion: `${mensual ? "Alquiler mensual" : "Alquiler por día"} en ${esc(r.paraje)}, ${esc(r.locality)}.`,
      color: colores[r.locality] || "#2f6b4f",
    };
  }

  async function cargarPropiedades() {
    if (!sb) throw new Error("Supabase no está configurado (revisá .env.local y reiniciá el servidor).");
    const { data, error } = await sb.from("properties").select("*").order("created_at", { ascending: true });
    if (error) throw error;
    return data
      .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)))
      .map(desdeFila);
  }

  const filtros = { localidad: "Todas", modalidad: "Todas", disponible: false, mascotas: false, wifi: false };
  let activaId = null;

  const $ = (s) => document.querySelector(s);
  const fmt = (n) => "$" + Math.round(n).toLocaleString("es-AR");
  const fmtCorto = (n) => (n >= 1000 ? "$" + Math.round(n / 1000) + "k" : fmt(n));
  const unidad = (p) => (p.modalidad === "dia" ? "/noche" : "/mes");
  const emoji = (p) => (p.modalidad === "dia" ? "🏡" : "🏠");
  function getProp(id) { return propiedades.find((p) => p.id === id); }

  // ---------- Mapa ----------
  const MAX_ZOOM = 19;
  const map = L.map("map", { zoomControl: false, attributionControl: true, maxZoom: MAX_ZOOM }).setView([-42.06, -71.48], 10);
  L.control.zoom({ position: "topright" }).addTo(map);

  // ---------- Estilos de mapa ----------
  // Todos los proveedores son gratuitos y sin API key: OpenStreetMap, Esri y OpenTopoMap.
  // maxNativeZoom: hasta dónde el proveedor tiene teselas reales; por encima se amplían
  // las del último nivel, así el mapa no queda en blanco al acercar hasta 19.
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
  const ESTILOS = {
    calles: {
      nombre: "Calles",
      icono: "🗺️",
      capas: () => [
        // OpenStreetMap estándar: gratuito y sin API key
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: MAX_ZOOM, maxNativeZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }),
      ],
    },
    hibrido: {
      nombre: "Satélite",
      icono: "🛰️",
      capas: () => [
        L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: MAX_ZOOM, maxNativeZoom: 18,
          attribution: "Imágenes &copy; Esri, Maxar, Earthstar Geographics",
        }),
        // Rutas, caminos y nombres de parajes/barrios encima de la imagen
        L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: MAX_ZOOM, maxNativeZoom: 18, opacity: 0.85,
        }),
        L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: MAX_ZOOM, maxNativeZoom: 18,
        }),
      ],
    },
    relieve: {
      nombre: "Relieve",
      icono: "⛰️",
      capas: () => [
        L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
          maxZoom: MAX_ZOOM, maxNativeZoom: 17, subdomains: "abc",
          attribution: "&copy; OpenStreetMap, SRTM &copy; OpenTopoMap (CC-BY-SA)",
        }),
      ],
    },
  };
  const LS_ESTILO = "gpsandino:estilo-mapa";
  let capasActivas = [];
  let estiloActual = null;

  function usarEstilo(clave) {
    if (!ESTILOS[clave]) clave = "calles";
    capasActivas.forEach((c) => map.removeLayer(c));
    capasActivas = ESTILOS[clave].capas();
    capasActivas.forEach((c) => c.addTo(map));
    estiloActual = clave;
    localStorage.setItem(LS_ESTILO, clave);
    document.getElementById("map").dataset.estilo = clave;
    document.querySelectorAll("[data-estilo-btn]").forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.estiloBtn === clave)
    );
  }

  const selectorEstilo = L.control({ position: "topleft" });
  selectorEstilo.onAdd = () => {
    const d = L.DomUtil.create("div", "estilo-mapa");
    d.setAttribute("role", "group");
    d.setAttribute("aria-label", "Estilo de mapa");
    d.innerHTML = Object.entries(ESTILOS)
      .map(([k, e]) => `<button type="button" data-estilo-btn="${k}" aria-pressed="false" title="Mapa: ${e.nombre}"><span aria-hidden="true">${e.icono}</span>${e.nombre}</button>`)
      .join("");
    L.DomEvent.disableClickPropagation(d);
    d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-estilo-btn]");
      if (b && b.dataset.estiloBtn !== estiloActual) usarEstilo(b.dataset.estiloBtn);
    });
    return d;
  };
  selectorEstilo.addTo(map);
  usarEstilo(localStorage.getItem(LS_ESTILO) || "calles");

  // Las etiquetas de paraje/barrio se agrandan al acercar
  function syncZoomClase() {
    const el = document.getElementById("map");
    const z = map.getZoom();
    el.classList.toggle("zoom-lejos", z < 11);
    el.classList.toggle("zoom-cerca", z >= 14);
  }
  map.on("zoomend", syncZoomClase);

  // Etiquetas de los cuatro pueblos
  Object.entries(localidades).forEach(([nombre, c]) => {
    L.marker([c.lat, c.lng], {
      icon: L.divIcon({ className: "", html: `<div class="pueblo-label">${nombre}</div>`, iconSize: [0, 0] }),
      interactive: false, keyboard: false, zIndexOffset: -1000,
    }).addTo(map);
  });

  const leyenda = L.control({ position: "bottomleft" });
  leyenda.onAdd = () => {
    const d = L.DomUtil.create("div", "map-legend");
    d.innerHTML = `<div><span class="dot" style="background:#1f4d3a"></span>Por día</div>
      <div><span class="dot" style="background:#3c5a8a"></span>Mensual</div>
      <div><span class="dot" style="background:#9a9a9a"></span>Ocupado</div>`;
    return d;
  };
  leyenda.addTo(map);

  const markers = {};
  function pinHtml(p) {
    const cls = ["pin", p.modalidad === "mensual" ? "mensual" : "", p.disponible ? "" : "ocupado", activaId === p.id ? "activo" : ""].join(" ");
    const txt = p.disponible ? `${fmtCorto(p.precio)}${unidad(p)}` : "Ocupado";
    return `<div class="${cls}" data-pin="${p.id}">${txt}</div>
      <div class="pin-sub ${activaId === p.id ? "activo" : ""}"><strong>${p.localidad}</strong> · ${p.paraje}</div>`;
  }
  function crearMarker(p) {
    const m = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: "", html: pinHtml(p), iconSize: [0, 0] }),
      title: p.nombre,
      riseOnHover: true,
    });
    m.on("click", () => seleccionar(p.id, { desdeMapa: true }));
    markers[p.id] = m;
    return m;
  }

  function refrescarPin(p) {
    const m = markers[p.id];
    m.setIcon(L.divIcon({ className: "", html: pinHtml(p), iconSize: [0, 0] }));
    m.setZIndexOffset(activaId === p.id ? 1000 : 0);
  }

  // ---------- Filtros ----------
  function chipsRadio(contenedor, clave, opciones) {
    const el = $(contenedor);
    el.innerHTML = opciones
      .map(([valor, etiqueta]) => `<button class="chip" role="radio" data-valor="${valor}" aria-checked="${filtros[clave] === valor}">${etiqueta}</button>`)
      .join("");
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-valor]");
      if (!b) return;
      filtros[clave] = b.dataset.valor;
      el.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-checked", c === b));
      render({ encuadrar: true });
    });
  }
  chipsRadio("#f-localidad", "localidad", [["Todas", "📍 Todas"], ...Object.keys(localidades).map((l) => [l, l])]);
  chipsRadio("#f-modalidad", "modalidad", [["Todas", "Todas las modalidades"], ["dia", "Por día"], ["mensual", "Mensual"]]);

  document.querySelectorAll(".chip.toggle").forEach((b) =>
    b.addEventListener("click", () => {
      const f = b.dataset.flag;
      filtros[f] = !filtros[f];
      b.setAttribute("aria-pressed", filtros[f]);
      render({ encuadrar: true });
    })
  );

  $("#reset").addEventListener("click", () => {
    Object.assign(filtros, { localidad: "Todas", modalidad: "Todas", disponible: false, mascotas: false, wifi: false });
    document.querySelectorAll("[data-valor]").forEach((c) => c.setAttribute("aria-checked", c.dataset.valor === "Todas"));
    document.querySelectorAll(".chip.toggle").forEach((c) => c.setAttribute("aria-pressed", "false"));
    render({ encuadrar: true });
  });

  function pasaFiltros(p) {
    if (filtros.localidad !== "Todas" && p.localidad !== filtros.localidad) return false;
    if (filtros.modalidad !== "Todas" && p.modalidad !== filtros.modalidad) return false;
    if (filtros.disponible && !p.disponible) return false;
    if (filtros.mascotas && !p.mascotas) return false;
    if (filtros.wifi && !p.wifi) return false;
    return true;
  }

  // ---------- Render ----------
  function cardHtml(p) {
    const tags = [
      p.ficticio ? `<span class="tag ficticio">Dueño de prueba</span>` : "",
      p.disponible ? `<span class="tag estado-ok">● Disponible</span>` : `<span class="tag estado-no">● Ocupado</span>`,
      `<span class="tag">${p.modalidad === "dia" ? "Por día" : "Mensual"}</span>`,
      p.mascotas ? `<span class="tag">🐾 Mascotas</span>` : "",
      p.wifi ? `<span class="tag">📶 ${p.wifiDetalle}</span>` : "",
    ].join("");
    return `<li class="card ${p.disponible ? "" : "ocupada"} ${activaId === p.id ? "activa" : ""}" data-id="${p.id}">
      <div class="thumb" style="background:${p.color}">${emoji(p)}<small>${p.localidad}</small></div>
      <div class="card-body">
        <h3>${p.nombre}</h3>
        <p class="card-loc">${p.localidad} · ${p.paraje}</p>
        <div class="card-tags">${tags}</div>
        <div class="card-foot">
          <div class="precio">${fmt(p.precio)} <span>${unidad(p)}</span></div>
          <button class="btn sec" data-ver="${p.id}">Ver detalle</button>
        </div>
      </div>
    </li>`;
  }

  function render({ encuadrar = false } = {}) {
    const visibles = propiedades.filter(pasaFiltros);
    $("#cards").innerHTML = visibles.map(cardHtml).join("");
    $("#empty").hidden = visibles.length > 0;
    $("#count").textContent = `${visibles.length} ${visibles.length === 1 ? "alojamiento" : "alojamientos"}`;

    propiedades.forEach((p) => {
      const m = markers[p.id];
      if (visibles.includes(p)) {
        if (!map.hasLayer(m)) m.addTo(map);
        refrescarPin(p);
      } else if (map.hasLayer(m)) {
        map.removeLayer(m);
      }
    });

    if (encuadrar) encuadrarMapa(visibles);
  }

  function encuadrarMapa(visibles) {
    if (filtros.localidad !== "Todas" && visibles.length === 0) {
      const c = localidades[filtros.localidad];
      map.flyTo([c.lat, c.lng], 12, { duration: 0.6 });
      return;
    }
    const pts = visibles.length ? visibles.map((p) => [p.lat, p.lng]) : Object.values(localidades).map((c) => [c.lat, c.lng]);
    if (pts.length === 1) map.flyTo(pts[0], 13, { duration: 0.6 });
    else map.flyToBounds(L.latLngBounds(pts).pad(0.25), { duration: 0.6, maxZoom: 13 });
  }

  // Tarjeta <-> mapa
  $("#cards").addEventListener("click", (e) => {
    const ver = e.target.closest("[data-ver]");
    if (ver) { abrirDetalle(ver.dataset.ver); return; }
    const card = e.target.closest(".card");
    if (card) seleccionar(card.dataset.id, { desdeMapa: false });
  });
  $("#cards").addEventListener("mouseover", (e) => {
    const card = e.target.closest(".card");
    if (card && window.matchMedia("(hover: hover)").matches) resaltarPin(card.dataset.id);
  });

  function resaltarPin(id) {
    const prev = activaId;
    activaId = id;
    if (prev && prev !== id) refrescarPin(getProp(prev));
    refrescarPin(getProp(id));
    document.querySelectorAll(".card").forEach((c) => c.classList.toggle("activa", c.dataset.id === id));
  }

  function seleccionar(id, { desdeMapa }) {
    const p = getProp(id);
    resaltarPin(id);
    if (desdeMapa) {
      const card = document.querySelector(`.card[data-id="${id}"]`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 13), { duration: 0.5 });
    }
  }

  // ---------- Detalle ----------
  const sheet = $("#sheet");
  const backdrop = $("#sheet-backdrop");
  let detalleId = null;

  function abrirDetalle(id) {
    if (location.hash !== `#p/${id}`) { location.hash = `p/${id}`; return; }
    detalleId = id;
    resaltarPin(id);
    renderDetalle();
    sheet.hidden = false;
    backdrop.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function cerrarDetalle() {
    detalleId = null;
    sheet.hidden = true;
    backdrop.hidden = true;
    document.body.style.overflow = "";
    if (location.hash.startsWith("#p/")) history.replaceState(null, "", location.pathname);
  }
  backdrop.addEventListener("click", cerrarDetalle);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && detalleId) cerrarDetalle(); });
  window.addEventListener("hashchange", rutear);
  function rutear() {
    const vista = (location.hash.match(/^#(ingresar|duenio|admin)$/) || [])[1];
    if (vista) {
      if (detalleId) cerrarDetalle();
      mostrarVista(vista);
      return;
    }
    if (vistaPanel) ocultarVista();
    const m = location.hash.match(/^#p\/(.+)$/);
    if (m && getProp(m[1])) abrirDetalle(m[1]);
    else if (detalleId) cerrarDetalle();
  }

  // ---------- Vistas protegidas (dueño / admin) ----------
  // owner.js decide qué mostrar según la sesión y el rol; el catálogo solo se oculta.
  const panelEl = $("#vista-panel");
  let vistaPanel = null;
  function mostrarVista(vista) {
    vistaPanel = vista;
    document.body.classList.add("en-panel");
    panelEl.hidden = false;
    panelEl.scrollTop = 0;
    if (window.gpsOwner) window.gpsOwner.mostrar(vista, panelEl);
  }
  function ocultarVista() {
    vistaPanel = null;
    if (window.gpsOwner) window.gpsOwner.ocultar();
    panelEl.hidden = true;
    panelEl.innerHTML = "";
    document.body.classList.remove("en-panel");
    map.invalidateSize();
    refrescarDisponibilidad(); // el dueño pudo cambiar algo en su panel
  }

  async function refrescarDisponibilidad() {
    if (!sb || !propiedades.length) return;
    const { data, error } = await sb.from("properties").select("id, is_available");
    if (error) { console.error("No se pudo refrescar la disponibilidad:", error); return; }
    let cambio = false;
    for (const fila of data) {
      const p = getProp(String(fila.id));
      if (p && p.disponible !== !!fila.is_available) {
        p.disponible = !!fila.is_available;
        p.r.is_available = p.disponible;
        cambio = true;
      }
    }
    if (!cambio) return;
    syncSwitch();
    render();
    if (detalleId) renderDetalle();
  }

  // Enlace del encabezado según la sesión
  function actualizarLinkDuenio(est) {
    const a = $("#link-duenio");
    if (!a) return;
    if (est.role === "admin") { a.textContent = "Admin"; a.href = "#admin"; }
    else if (est.role === "owner") { a.textContent = "Mi panel"; a.href = "#duenio"; }
    else { a.textContent = "Soy dueño"; a.href = "#duenio"; }
  }
  if (window.gpsAuth) {
    window.gpsAuth.onCambio(actualizarLinkDuenio);
    window.gpsAuth.listo.then(actualizarLinkDuenio);
  }

  // Vuelta del enlace mágico: ?ir=duenio&code=… → #duenio.
  // Se espera a gpsAuth.listo para que supabase-js consuma el ?code= antes de limpiar la URL.
  {
    const ir = new URLSearchParams(location.search).get("ir");
    if (ir && /^(duenio|admin)$/.test(ir)) {
      const irA = () => { history.replaceState(null, "", `${location.pathname}#${ir}`); rutear(); };
      if (window.gpsAuth) window.gpsAuth.listo.then(irA); else irA();
    }
  }

  function hoyISO(offset = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  }

  function renderDetalle() {
    const p = getProp(detalleId);
    const esDia = p.modalidad === "dia";
    const reglas = esDia
      ? `<div class="aviso">Mín. <strong>${p.minNoches} noches</strong> · Check-in <strong>${p.checkIn}</strong> · Check-out <strong>${p.checkOut}</strong> · Seña <strong>${p.senia}%</strong></div>`
      : `<div class="aviso">Contrato mín. <strong>${p.minMeses} ${p.minMeses === 1 ? "mes" : "meses"}</strong> · Depósito <strong>${p.senia}%</strong></div>`;
    const estado = p.disponible
      ? `<span class="tag estado-ok">● Disponible</span>`
      : `<span class="tag estado-no">● Ocupado${p.libreDesde ? " · libre desde " + p.libreDesde : ""}</span>`;

    sheet.innerHTML = `
      <div class="sheet-hero" style="background:${p.color}">${emoji(p)}
        <button class="sheet-close" aria-label="Cerrar" data-cerrar>✕</button>
      </div>
      <div class="sheet-content">
        <div class="card-tags">${p.ficticio ? `<span class="tag ficticio">Dueño de prueba</span>` : ""}${estado}
          <span class="tag">${esDia ? "Por día" : "Mensual"}</span></div>
        <h2>${p.nombre}</h2>
        <p class="card-loc">${p.localidad} · ${p.paraje} · Dueño: ${p.duenio}</p>
        <p class="precio-grande">${fmt(p.precio)} <span>${unidad(p)}</span></p>
        <p>${p.descripcion}</p>
        ${reglas}

        <h4>Servicios</h4>
        <ul class="grid-serv">${p.servicios.map((s) => `<li>${s}</li>`).join("")}</ul>

        <h4>Requisitos</h4>
        <ul class="reqs">${p.requisitos.map((r) => `<li>${r}</li>`).join("")}</ul>

        <h4>Consulta</h4>
        <div id="consulta">${p.disponible ? formHtml(p) : ocupadoHtml(p)}</div>
      </div>`;

    sheet.querySelector("[data-cerrar]").addEventListener("click", cerrarDetalle);
    const form = sheet.querySelector("form");
    if (form) prepararForm(form, p);
  }

  function ocupadoHtml(p) {
    return `<div class="aviso no">Este alojamiento figura como <strong>ocupado</strong>${p.libreDesde ? ` hasta el ${p.libreDesde}` : ""}. Las consultas están pausadas.</div>
      <button class="btn full" disabled style="margin-top:10px">Consultar disponibilidad</button>`;
  }

  function formHtml(p) {
    const esDia = p.modalidad === "dia";
    const fechas = esDia
      ? `<div class="fila">
          <label>Ingreso<input type="date" name="desde" required min="${hoyISO()}" value="${hoyISO(7)}"></label>
          <label>Egreso<input type="date" name="hasta" required min="${hoyISO(1)}" value="${hoyISO(7 + p.minNoches)}"></label>
        </div>`
      : `<div class="fila">
          <label>Desde<input type="date" name="desde" required min="${hoyISO()}" value="${hoyISO(14)}"></label>
          <label>Duración<select name="meses">${[p.minMeses, 3, 6, 12, 24]
            .filter((v, i, a) => v >= p.minMeses && a.indexOf(v) === i)
            .map((m) => `<option value="${m}">${m} ${m === 1 ? "mes" : "meses"}</option>`).join("")}</select></label>
        </div>
        <label>Garantía<select name="garantia">
          <option>Recibo de sueldo</option><option>Garantía propietaria</option><option>Seguro de caución</option><option>Sin garantía (consultar)</option>
        </select></label>`;
    return `<form class="form" novalidate>
      ${fechas}
      <div class="fila">
        <label>Personas<input type="number" name="personas" min="1" max="20" value="2" required></label>
        <label>Tu nombre<input type="text" name="nombre" placeholder="Ej: Laura" required></label>
      </div>
      <label>Tu WhatsApp o email (opcional, para que el dueño te responda)<input type="text" name="contacto" maxlength="120" autocomplete="tel" placeholder="Ej: 294 412-3456"></label>
      <label class="check"><input type="checkbox" name="mascota"> Viajo con mascota</label>
      <label>Comentario (opcional)<textarea name="comentario" rows="2" placeholder="Horario de llegada, preguntas…"></textarea></label>
      <div class="resumen" id="resumen"></div>
      <p class="err" id="err"></p>
      <button class="btn full" type="submit">Enviar consulta</button>
    </form>`;
  }

  function leerForm(form, p) {
    const d = Object.fromEntries(new FormData(form));
    d.mascota = form.mascota.checked;
    const errores = [];
    const personas = Number(d.personas);
    if (!personas || personas < 1) errores.push("Indicá cuántas personas.");
    if (personas > 20) errores.push("Para grupos de más de 20 personas, escribinos en el comentario.");
    if (d.mascota && !p.mascotas) errores.push("Este alojamiento no acepta mascotas.");
    if (!d.desde) errores.push("Elegí la fecha de ingreso.");
    let calc = null;
    if (p.modalidad === "dia") {
      const noches = Math.round((new Date(d.hasta) - new Date(d.desde)) / 86400000);
      if (!d.hasta || !(noches > 0)) errores.push("La fecha de egreso debe ser posterior al ingreso.");
      else if (noches < p.minNoches) errores.push(`La estadía mínima es de ${p.minNoches} noches.`);
      if (noches > 0) {
        const total = noches * p.precio;
        calc = { noches, total, senia: (total * p.senia) / 100 };
      }
    } else {
      calc = { meses: Number(d.meses), deposito: (p.precio * p.senia) / 100 };
    }
    return { d, errores, calc };
  }

  function prepararForm(form, p) {
    const actualizar = () => {
      const { errores, calc } = leerForm(form, p);
      const r = form.querySelector("#resumen");
      if (p.modalidad === "dia") {
        r.innerHTML = calc
          ? `${calc.noches} noches × ${fmt(p.precio)} = <strong>${fmt(calc.total)}</strong><br>Seña ${p.senia}% para reservar: <strong>${fmt(calc.senia)}</strong>`
          : "Elegí las fechas para ver el total estimado.";
      } else {
        r.innerHTML = `Alquiler: <strong>${fmt(p.precio)}/mes</strong> · ${calc.meses} meses<br>Depósito ${p.senia}% para reservar: <strong>${fmt(calc.deposito)}</strong>`;
      }
      form.querySelector("#err").textContent = errores.filter((e) => !e.includes("nombre"))[0] || "";
    };
    form.addEventListener("input", actualizar);
    actualizar();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { d, errores, calc } = leerForm(form, p);
      if (!d.nombre.trim()) errores.unshift("Escribí tu nombre.");
      if (errores.length) { form.querySelector("#err").textContent = errores[0]; return; }
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = "Enviando…";
      const guardada = await guardarConsulta(p, d, calc);
      mostrarMensaje(p, d, calc, guardada);
    });
  }

  // Registra la consulta en public.inquiries para el panel del dueño.
  // El turista no puede leerla de vuelta (RLS), por eso no se pide .select().
  // Si falla, la consulta sigue disponible para copiar y enviar a mano.
  async function guardarConsulta(p, d, calc) {
    if (!sb) return false;
    const dia = p.modalidad === "dia";
    const fila = {
      property_id: p.r.id,
      guest_name: d.nombre.trim().slice(0, 80),
      guest_contact: (d.contacto || "").trim().slice(0, 120) || null,
      start_date: d.desde,
      end_date: dia ? d.hasta : null,
      months: dia ? null : calc.meses,
      guests: Number(d.personas),
      with_pet: !!d.mascota,
      guarantee: dia ? null : d.garantia,
      comment: (d.comentario || "").trim().slice(0, 1000) || null,
    };
    const { error } = await sb.from("inquiries").insert(fila);
    if (error) { console.error("No se pudo registrar la consulta:", error); return false; }
    return true;
  }

  function fechaAR(iso) { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; }

  function mostrarMensaje(p, d, calc, guardada) {
    const r = p.r; // texto original (sin escapar): el mensaje se muestra con textContent
    const lineas = [
      `Hola ${(r.owner_name || "").split(" ")[0]}, te escribo desde GPSAndino 👋`,
      `Consulta por: ${r.name} (${r.locality})`,
      "",
      p.modalidad === "dia"
        ? `📅 Ingreso: ${fechaAR(d.desde)} (${r.checkin_time}) · Egreso: ${fechaAR(d.hasta)} (${r.checkout_time})\n🌙 ${calc.noches} noches`
        : `📅 Desde: ${fechaAR(d.desde)} · ${calc.meses} meses\n📄 Garantía: ${d.garantia}`,
      `👥 Personas: ${d.personas}`,
      ...((d.contacto || "").trim() ? [`📱 Contacto: ${d.contacto.trim()}`] : []),
      `🐾 Mascota: ${d.mascota ? "Sí" : "No"}`,
      p.modalidad === "dia"
        ? `💰 Total estimado: ${fmt(calc.total)} · Seña ${p.senia}%: ${fmt(calc.senia)}`
        : `💰 ${fmt(p.precio)}/mes · Depósito ${p.senia}%: ${fmt(calc.deposito)}`,
      d.comentario.trim() ? `💬 ${d.comentario.trim()}` : "",
      "",
      `— ${d.nombre.trim()}`,
    ].filter((l, i, a) => !(l === "" && a[i - 1] === ""));
    const texto = lineas.join("\n");

    $("#consulta").innerHTML = `
      <p style="margin:0 0 8px">${guardada
        ? "✅ Consulta enviada: el dueño la ve en su panel. También podés copiar el mensaje:"
        : "✅ Consulta lista. Así le llegaría al dueño:"}</p>
      ${guardada ? "" : `<p class="aviso-mini">No se pudo registrar en el sistema: copiá el mensaje y envialo vos.</p>`}
      <div class="msg-preview" id="msg-preview"></div>
      <div class="fila" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
        <button class="btn sec" id="volver">${guardada ? "Nueva consulta" : "Editar"}</button>
        <button class="btn" id="copiar">Copiar mensaje</button>
      </div>
      <p class="card-loc" style="margin-top:8px">Prototipo: todavía no se envía por WhatsApp.</p>`;
    $("#msg-preview").textContent = texto;
    $("#copiar").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(texto); toast("Mensaje copiado"); }
      catch { toast("No se pudo copiar"); }
    });
    $("#volver").addEventListener("click", renderDetalle);
  }

  // ---------- Interruptor de prueba ----------
  const sw = $("#toggle-arrayanes");
  const swLabel = $("#toggle-label");
  const panel = $("#testpanel");
  $("#testpanel-tab").addEventListener("click", () => {
    panel.classList.toggle("cerrado");
    $("#testpanel-tab").setAttribute("aria-expanded", !panel.classList.contains("cerrado"));
  });
  const syncEstado = $("#sync-estado");
  function setSync(texto, tipo) {
    syncEstado.textContent = texto;
    syncEstado.className = `sync ${tipo || ""}`;
  }
  function syncSwitch() {
    const p = getProp(FICTICIO_ID);
    if (!p) return;
    sw.checked = p.disponible;
    swLabel.textContent = p.disponible ? "Disponible" : "Ocupado";
  }

  sw.addEventListener("change", async () => {
    const p = getProp(FICTICIO_ID);
    const nuevo = sw.checked;
    const etiqueta = nuevo ? "Disponible" : "Ocupado";
    sw.disabled = true;
    swLabel.textContent = etiqueta;
    setSync("Guardando en Supabase…", "guardando");

    // Se guarda primero; la interfaz cambia solo si la base confirma.
    const { data, error } = await sb
      .from("properties")
      .update({ is_available: nuevo })
      .eq("id", p.r.id)
      .select("is_available")
      .maybeSingle();
    sw.disabled = false;

    if (error || !data || data.is_available !== nuevo) {
      console.error("No se pudo guardar is_available:", error || "sin filas actualizadas (¿política RLS?)");
      syncSwitch(); // vuelve al estado anterior
      setSync("✕ No se pudo guardar. Probá de nuevo.", "error");
      toast("✕ Error al guardar en Supabase: no se cambió nada");
      return;
    }

    p.disponible = data.is_available;
    p.r.is_available = data.is_available;
    syncSwitch();
    render();
    if (detalleId === FICTICIO_ID) renderDetalle();
    const hora = new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setSync(`✓ Guardado en Supabase · ${hora}`, "ok");

    const corto = p.r.name;
    const oculto = !pasaFiltros(p);
    if (oculto) {
      toast(`✓ Guardado: ${corto} → ${etiqueta} (oculto por los filtros activos)`);
    } else {
      toast(`✓ Guardado: ${corto} → ${etiqueta}`);
      map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 12), { duration: 0.5 });
      setTimeout(() => {
        const el = document.querySelector(`[data-pin="${p.id}"]`);
        if (el) { el.classList.remove("pulso"); void el.offsetWidth; el.classList.add("pulso"); }
      }, 550);
    }
  });

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("visible"), 2600);
  }

  // ---------- Inicio ----------
  $("#count").textContent = "Cargando alojamientos…";
  map.fitBounds(L.latLngBounds(Object.values(localidades).map((c) => [c.lat, c.lng])).pad(0.2));
  syncZoomClase();
  try {
    propiedades = await cargarPropiedades();
  } catch (err) {
    console.error("Error leyendo public.properties:", err);
    $("#count").textContent = "Sin conexión";
    $("#empty").hidden = false;
    $("#empty").textContent = "No se pudieron cargar los alojamientos desde Supabase. Revisá la consola y .env.local.";
    $("#test-nombre").innerHTML = "<strong>Sin datos</strong>";
    setSync("✕ No se pudo conectar con Supabase", "error");
    return;
  }

  propiedades.forEach(crearMarker);
  const prueba = propiedades.find((p) => p.ficticio);
  if (prueba) {
    FICTICIO_ID = prueba.id;
    $("#test-nombre").innerHTML = `<strong>${prueba.nombre}</strong><br><small>Dueño de prueba: ${prueba.duenio}</small>`;
    sw.disabled = false;
    syncSwitch();
    setSync("Conectado a Supabase", "ok");
  } else {
    $("#test-nombre").innerHTML = "<strong>No hay propiedad de prueba</strong><br><small>Marcá una con is_test_property = true</small>";
    setSync("", "");
  }

  render({ encuadrar: false });
  if (propiedades.length) map.fitBounds(L.latLngBounds(propiedades.map((p) => [p.lat, p.lng])).pad(0.2));
  rutear();
})();
