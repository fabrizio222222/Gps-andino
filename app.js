(async () => {
  const { localidades, colores } = window.GPS_DATA;
  const sb = window.gpsSupabase;
  let propiedades = [];
  let FICTICIO_ID = null; // la fila con is_test_property = true

  // Texto que viene de la base: siempre escapado antes de meterlo en el HTML
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Fotos de un alojamiento (columna imagenes_url). Acepta:
  //  - text[] (lista de Postgres) o jsonb con una lista,
  //  - texto con una URL, o varias separadas por coma, espacio o salto de línea,
  //  - texto con una lista JSON ('["https://…","https://…"]').
  // Devuelve solo URLs http(s), sin repetir y ya escapadas para el HTML.
  function urlsImagenes(v) {
    let lista = v;
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("[")) {
        try { lista = JSON.parse(t); } catch { lista = t; }
      }
      if (typeof lista === "string") lista = lista.split(/[\s,]+/);
    }
    if (!Array.isArray(lista)) return [];
    const urls = lista.map((u) => String(u ?? "").trim()).filter((u) => /^https?:\/\//i.test(u));
    return [...new Set(urls)].map(esc);
  }

  // Requisitos que escribe el dueño (columna requisitos, texto libre): uno por línea.
  // Vacío, null o de otro tipo → ninguno. Se quitan viñetas al inicio y se limita el largo.
  function lineasRequisitos(v) {
    if (typeof v !== "string") return [];
    return v
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*[-•*·]\s*/, "").trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 20);
  }

  // Teléfono cargado por el dueño -> número para wa.me (solo dígitos, con código de país).
  // "294 434-5730", "+54 9 294 4345730", "0294 4345730" -> "5492944345730".
  // Un número argentino de 10 dígitos sin código de país recibe 549 (celular).
  // Si no queda un número válido devuelve "" y no se muestra el botón.
  function telefonoWhatsApp(v) {
    let d = String(v ?? "").replace(/\D/g, "");
    if (d.startsWith("00")) d = d.slice(2); // prefijo internacional 00
    if (d.length === 11 && d.startsWith("0")) d = d.slice(1); // 0 de larga distancia
    if (d.length === 10) d = "549" + d;
    else if (d.length === 12 && d.startsWith("54") && !d.startsWith("549")) d = "549" + d.slice(2); // 54 sin el 9 de celular
    return d.length >= 11 && d.length <= 15 ? d : "";
  }

  function enlaceWhatsApp(r) {
    const tel = telefonoWhatsApp(r.whatsapp);
    if (!tel) return "";
    const msg = `Hola, vi tu alojamiento ${String(r.name ?? "").trim()} en GPSANDINA y quería consultar disponibilidad.`;
    return `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
  }

  // Fecha de la última actualización (updated_at; si la base todavía no la tiene, created_at)
  // -> "Actualizado hoy", "ayer", "hace 3 días", "hace 2 semanas" o "el 5 dic 2026".
  // Días de calendario entre la fecha y hoy (0 = hoy); null si la fecha no sirve
  function diasDesde(iso) {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return null;
    const inicioDia = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
    return Math.round((inicioDia(Date.now()) - inicioDia(t)) / 86400000);
  }

  // Fecha de una reseña: "Hoy", "Ayer", "Hace 3 días", "Hace 2 semanas" o "oct 2026"
  function fechaResena(iso) {
    const dias = diasDesde(iso);
    if (dias === null) return "";
    if (dias <= 0) return "Hoy";
    if (dias === 1) return "Ayer";
    if (dias < 7) return `Hace ${dias} días`;
    if (dias < 30) { const s = Math.floor(dias / 7); return `Hace ${s} ${s === 1 ? "semana" : "semanas"}`; }
    return new Date(iso).toLocaleDateString("es-AR", { month: "short", year: "numeric" }).replace(".", "");
  }

  function textoActualizado(iso) {
    const dias = diasDesde(iso);
    if (dias === null) return "";
    const t = Date.parse(iso);
    if (dias <= 0) return "Actualizado hoy";
    if (dias === 1) return "Actualizado ayer";
    if (dias < 7) return `Actualizado hace ${dias} días`;
    if (dias < 30) {
      const s = Math.floor(dias / 7);
      return `Actualizado hace ${s} ${s === 1 ? "semana" : "semanas"}`;
    }
    return "Actualizado el " + new Date(t).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });
  }
  const fechaLarga = (iso) => {
    const t = Date.parse(iso || "");
    return Number.isFinite(t)
      ? new Date(t).toLocaleString("es-AR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
      : "";
  };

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
    const fotos = urlsImagenes(r.imagenes_url);
    return {
      r,
      id: String(r.id),
      ficticio: !!r.is_test_property,
      demo: r.is_demo === true, // ficha de ejemplo (data.js): sin contacto ni sello
      pinDorado: r.pin_dorado === true,
      categoria: esc(r.category),
      whatsapp: r.is_demo ? "" : r.whatsapp ?? "",
      waUrl: r.is_demo ? "" : enlaceWhatsApp(r), // "" si no hay teléfono válido: no se muestra el botón
      // Solo se listan aprobados; la cabaña de prueba y las fichas de ejemplo no llevan el sello
      verificado: r.estado_aprobacion === "aprobado" && !r.is_test_property && !r.is_demo,
      actualizado: r.updated_at || r.created_at || null,
      // Reseñas y foto. Ojo: en la base la columna se llama "total_reseñas" (con ñ).
      total_resenas: Number(r["total_reseñas"] ?? r.total_resenas) || 0,
      estrellas_promedio: Number(r.estrellas_promedio) || 0,
      fotos, // todas las fotos (carrusel del detalle)
      imagenes_url: fotos[0] || "", // portada: la usa la tarjeta del listado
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
      // Primero los que salen de los datos (estadía, seña, mascotas) y después los del dueño
      requisitos: [...requisitos, ...lineasRequisitos(r.requisitos)].map(esc),
      descripcion: `${mensual ? "Alquiler mensual" : "Alquiler por día"} en ${esc(r.paraje)}, ${esc(r.locality)}.`,
      color: colores[r.locality] || "#2f6b4f",
    };
  }

  async function cargarPropiedades() {
    if (!sb) throw new Error("Supabase no está configurado (revisá .env.local y reiniciá el servidor).");
    // Público: solo alojamientos aprobados. RLS ya lo exige para visitantes, pero un dueño
    // logueado también ve los suyos pendientes: por eso el filtro va siempre en la consulta.
    const { data, error } = await sb
      .from("properties")
      .select("*")
      .eq("estado_aprobacion", "aprobado")
      .order("created_at", { ascending: true });
    if (error) throw error;
    const lista = (data || [])
      .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)))
      .map(desdeFila);
    await cargarResumenResenas(lista);
    return [...lista, ...cargarDemos()];
  }

  // Fichas de ejemplo (data.js, is_demo: true). Se apagan todas con SHOW_DEMO_LISTINGS = false.
  // Van después de los alojamientos reales; entre ellas, primero las de Pin Dorado.
  function cargarDemos() {
    if (window.GPS_DATA.SHOW_DEMO_LISTINGS !== true) return [];
    return (window.GPS_DATA.demoListings || [])
      .filter((r) => r.is_demo === true)
      .map((r) => ({ ...r, whatsapp: null }))
      .map(desdeFila)
      .sort((a, b) => Number(b.pinDorado) - Number(a.pinDorado));
  }

  // Tabla public.resenas: id, alojamiento_id (→ properties.id), autor_nombre, puntuacion (1-5),
  // comentario (≤ 280), aprobada, created_at. RLS para el público: insertar con aprobada = false
  // y leer solo las aprobada = true (igual se filtra acá, por las dudas).
  const COLS_RESENA = "id, alojamiento_id, autor_nombre, puntuacion, comentario, aprobada, created_at";

  // Promedio y cantidad de reseñas APROBADAS de cada alojamiento (solo dos columnas por fila).
  // Si no se pueden leer, quedan los valores de properties (estrellas_promedio / total_reseñas).
  async function cargarResumenResenas(lista) {
    lista = lista.filter((p) => !p.demo); // las fichas de ejemplo no existen en la base
    if (!sb || !lista.length) return false;
    let data, error;
    try {
      ({ data, error } = await sb
        .from("resenas")
        .select("alojamiento_id, puntuacion")
        .eq("aprobada", true)
        .in("alojamiento_id", lista.map((p) => p.r.id)));
    } catch (e) { error = e; }
    if (error) { console.error("Reseñas: no se pudo leer el resumen:", error); return false; }
    const porId = new Map(); // id → { suma, total }
    for (const f of data || []) {
      const v = Number(f.puntuacion);
      if (!(v >= 1 && v <= 5)) continue;
      const k = String(f.alojamiento_id);
      const acc = porId.get(k) || { suma: 0, total: 0 };
      acc.suma += v;
      acc.total += 1;
      porId.set(k, acc);
    }
    let cambio = false;
    for (const p of lista) {
      const f = porId.get(p.id);
      const total = f ? f.total : 0;
      const promedio = f ? Math.round((f.suma / f.total) * 10) / 10 : 0;
      if (p.total_resenas !== total || p.estrellas_promedio !== promedio) cambio = true;
      p.total_resenas = total;
      p.estrellas_promedio = promedio;
    }
    return cambio;
  }

  const MAX_RESENAS = 10; // nunca más de 10 por alojamiento en la vista pública
  const resenasCache = new Map(); // id → { estado: "cargando" | "ok" | "error", lista }

  async function cargarResenas(id) {
    const previo = resenasCache.get(id);
    if (previo && previo.estado !== "error") return previo;
    const entrada = { estado: "cargando", lista: [] };
    resenasCache.set(id, entrada);
    let data, error;
    try {
      ({ data, error } = await sb
        .from("resenas")
        .select(COLS_RESENA)
        .eq("alojamiento_id", id)
        .eq("aprobada", true)
        .order("created_at", { ascending: false })
        .limit(MAX_RESENAS));
    } catch (e) { error = e; }
    if (error) {
      console.error("Reseñas: no se pudieron leer las reseñas:", error);
      entrada.estado = "error";
    } else {
      entrada.estado = "ok";
      entrada.lista = (data || []).filter((r) => r.aprobada === true).slice(0, MAX_RESENAS);
    }
    return entrada;
  }

  const textoResenas = (n) => `${n} ${n === 1 ? "reseña" : "reseñas"}`;
  // "★ 4.9 (8 reseñas)"; con promedio cargado a mano pero sin cantidad, solo el promedio
  function resumenEstrellas(p) {
    if (!(p.estrellas_promedio > 0)) return "";
    return `★ ${p.estrellas_promedio.toFixed(1)}${p.total_resenas > 0 ? ` (${textoResenas(p.total_resenas)})` : ""}`;
  }

  const filtros = { localidad: "Todas", modalidad: "Todas", mascotas: false, wifi: false };
  let activaId = null;

  const $ = (s) => document.querySelector(s);
  const fmt = (n) => "$" + Math.round(n).toLocaleString("es-AR");
  const fmtCorto = (n) => (n >= 1000 ? "$" + Math.round(n / 1000) + "k" : fmt(n));
  const unidad = (p) => (p.modalidad === "dia" ? "/noche" : "/mes");
  const emoji = (p) => (p.modalidad === "dia" ? "🏡" : "🏠");
  function getProp(id) { return propiedades.find((p) => p.id === id); }

  // ---------- Mapa ----------
  const MAX_ZOOM = 19;
  // El mapa queda encerrado en la Comarca Andina (El Bolsón, Lago Puelo, El Hoyo, Epuyén):
  // no se puede arrastrar fuera de estos límites ni alejar hasta ver el mapa mundial.
  const COMARCA_LIMITES = L.latLngBounds([-42.32, -71.75], [-41.80, -71.25]);
  const COMARCA_CENTRO = [-42.06, -71.52];
  const COMARCA_MIN_ZOOM = 10;
  // Zoom 11 encuadra el corredor completo en escritorio; en pantallas chicas hace falta 10
  // para que entren El Bolsón y Epuyén a la vez.
  const zoomComarca = () => {
    const el = document.getElementById("map");
    return Math.min(el.clientWidth, el.clientHeight) >= 560 ? 11 : COMARCA_MIN_ZOOM;
  };
  const map = L.map("map", {
    zoomControl: false,
    attributionControl: true,
    maxZoom: MAX_ZOOM,
    minZoom: COMARCA_MIN_ZOOM,
    maxBounds: COMARCA_LIMITES,
    maxBoundsViscosity: 1.0,
    bounceAtZoomLimits: false,
  }).setView(COMARCA_CENTRO, zoomComarca());
  function verComarca(animar = true) {
    if (animar) map.flyTo(COMARCA_CENTRO, zoomComarca(), { duration: 0.6 });
    else map.setView(COMARCA_CENTRO, zoomComarca());
  }
  L.control.zoom({ position: "topright" }).addTo(map);
  // El contenedor es cuadrado y cambia de lado con la pantalla (CSS): cada vez que
  // cambia de tamaño, Leaflet recalcula para no dejar franjas grises sin teselas.
  if ("ResizeObserver" in window) {
    let pendiente = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(pendiente);
      pendiente = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    }).observe(document.getElementById("map"));
  }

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

  // Selector de capas: un único botón en la esquina que despliega Calles / Satélite / Relieve
  const selectorEstilo = L.control({ position: "topleft" });
  selectorEstilo.onAdd = () => {
    const d = L.DomUtil.create("div", "capas-mapa");
    d.innerHTML = `
      <button type="button" class="capas-btn" aria-haspopup="true" aria-expanded="false" aria-controls="capas-menu" title="Capas del mapa">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3 2 8.5 12 14l10-5.5L12 3z" fill="currentColor"/><path d="m2 12.5 10 5.5 10-5.5M2 16.5 12 22l10-5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
        <span class="sr-only">Capas del mapa</span>
      </button>
      <div class="capas-menu" id="capas-menu" role="group" aria-label="Estilo de mapa" hidden>
        ${Object.entries(ESTILOS)
          .map(([k, e]) => `<button type="button" data-estilo-btn="${k}" aria-pressed="false"><span aria-hidden="true">${e.icono}</span>${e.nombre}</button>`)
          .join("")}
      </div>`;
    L.DomEvent.disableClickPropagation(d);
    L.DomEvent.disableScrollPropagation(d);
    const btn = d.querySelector(".capas-btn");
    const menu = d.querySelector(".capas-menu");
    const abrir = (si) => { menu.hidden = !si; btn.setAttribute("aria-expanded", si); };
    btn.addEventListener("click", () => abrir(menu.hidden));
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-estilo-btn]");
      if (!b) return;
      if (b.dataset.estiloBtn !== estiloActual) usarEstilo(b.dataset.estiloBtn);
      abrir(false);
    });
    // Se cierra al tocar fuera o con Escape
    document.addEventListener("click", (e) => { if (!menu.hidden && !d.contains(e.target)) abrir(false); });
    map.on("click movestart", () => abrir(false));
    d.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { abrir(false); btn.focus(); } });
    return d;
  };
  selectorEstilo.addTo(map);
  usarEstilo(localStorage.getItem(LS_ESTILO) || "calles");

  // ---------- Pines y agrupación ----------
  // Lejos (zoom < 13): solo clusters o puntos compactos (color = modalidad, estrella = destacado).
  // Cerca (zoom >= 13) o pin seleccionado: píldora con el precio compacto.
  const ZOOM_PRECIOS = 13;
  const conPrecios = () => map.getZoom() >= ZOOM_PRECIOS;
  function syncZoomClase() {
    const el = document.getElementById("map");
    const antes = el.classList.contains("zoom-precios");
    el.classList.toggle("zoom-precios", conPrecios());
    // Al cruzar el umbral se redibujan los pines (con o sin precio)
    if (antes !== conPrecios()) propiedades.forEach((p) => { if (markers[p.id]) refrescarPin(p); });
  }
  map.on("zoomend", syncZoomClase);

  // Leyenda plegable: cerrada por defecto en pantallas chicas para liberar el mapa
  const leyenda = L.control({ position: "bottomleft" });
  leyenda.onAdd = () => {
    const d = L.DomUtil.create("details", "map-legend");
    d.open = document.getElementById("map").clientWidth >= 600;
    d.innerHTML = `<summary title="Referencias del mapa"><span class="dot" style="background:var(--pin-dia)"></span><span class="dot" style="background:var(--pin-mes)"></span><span class="sr-only">Referencias</span></summary>
      <div class="map-legend-items">
        <div><span class="dot" style="background:var(--pin-dia)"></span>Por día</div>
        <div><span class="dot" style="background:var(--pin-mes)"></span>Mensual</div>
        <div><span class="estrella-ref" aria-hidden="true">★</span>Destacado</div>
      </div>`;
    L.DomEvent.disableClickPropagation(d);
    return d;
  };
  leyenda.addTo(map);

  const ESTRELLA_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/></svg>`;
  const markers = {};
  function pinHtml(p) {
    const activo = activaId === p.id;
    const mod = p.modalidad === "mensual" ? "mensual" : "";
    if (conPrecios() || activo) {
      const cls = ["pin", mod, p.disponible ? "" : "ocupado", p.pinDorado ? "dorado" : "", activo ? "activo" : ""].join(" ");
      const txt = p.disponible ? `${p.pinDorado ? "★ " : ""}${fmtCorto(p.precio)}${unidad(p)}` : "Ocupado";
      return `<div class="${cls}" data-pin="${p.id}">${txt}</div>`;
    }
    if (p.pinDorado) return `<div class="pin-punto estrella ${mod}" data-pin="${p.id}">${ESTRELLA_SVG}</div>`;
    return `<div class="pin-punto ${mod}" data-pin="${p.id}"></div>`;
  }
  const iconoPin = (p) => L.divIcon({ className: "pin-icono", html: pinHtml(p), iconSize: [0, 0] });

  // Popup limpio al tocar un pin: foto, nombre, precio, sello y acceso al contacto.
  // El WhatsApp se abre desde la ficha, donde está la casilla de requisitos obligatoria.
  function popupHtml(p) {
    const foto = p.imagenes_url
      ? `<img src="${p.imagenes_url}" alt="" loading="lazy" decoding="async">`
      : `<span aria-hidden="true">${emoji(p)}</span>`;
    const accion = p.demo
      ? `<button type="button" class="btn sec full" data-popup-ver="${p.id}">Ver ficha de ejemplo</button>`
      : p.waUrl
      ? `<button type="button" class="btn full btn-wa" data-popup-wa="${p.id}">Consultar por WhatsApp</button>
         <button type="button" class="link" data-popup-ver="${p.id}">Ver detalle</button>`
      : `<button type="button" class="btn sec full" data-popup-ver="${p.id}">Ver detalle</button>`;
    return `<div class="pop">
      <div class="pop-foto" style="background:${p.demo ? "var(--elevado)" : p.color}">${foto}</div>
      <div class="pop-body">
        ${p.demo ? demoBadgeHtml() : ""}
        <strong class="pop-nombre">${p.nombre}</strong>
        <span class="pop-loc">${p.localidad} · ${p.paraje}</span>
        <span class="precio">${fmt(p.precio)} <span>${unidad(p)}</span></span>
        ${p.verificado ? selloHtml() : ""}
        <div class="pop-acciones">${accion}</div>
      </div>
    </div>`;
  }
  map.on("popupopen", (e) => {
    e.popup.getElement()?.addEventListener("click", (ev) => {
      const ver = ev.target.closest("[data-popup-ver]");
      const wa = ev.target.closest("[data-popup-wa]");
      if (!ver && !wa) return;
      map.closePopup();
      abrirDetalle((ver || wa).dataset.popupVer || wa.dataset.popupWa);
      // Lleva al usuario directo a la casilla de requisitos que habilita el WhatsApp
      if (wa) requestAnimationFrame(() => {
        const check = sheet.querySelector("[data-acepto-req]");
        if (check) { check.scrollIntoView({ block: "center" }); check.focus({ preventScroll: true }); }
      });
    });
  });

  // Clusters: el número se dibuja con la paleta de la marca; si adentro hay un destacado, lleva ★
  const clusters = L.markerClusterGroup({
    maxClusterRadius: 50,
    spiderfyOnMaxZoom: true,
    showCoverageOnHover: false,
    zoomToBoundsOnClick: true,
    chunkedLoading: true,
    spiderLegPolylineOptions: { weight: 1.5, color: "#C8A96A", opacity: 0.7 },
    iconCreateFunction(c) {
      const n = c.getChildCount();
      const lado = n < 10 ? 38 : n < 50 ? 44 : 52;
      const destacado = c.getAllChildMarkers().some((m) => getProp(m.options.gpsId)?.pinDorado);
      return L.divIcon({
        className: "cluster-icono",
        html: `<div class="cluster" aria-label="${n} alojamientos">${n}${destacado ? `<i aria-hidden="true">★</i>` : ""}</div>`,
        iconSize: L.point(lado, lado),
      });
    },
  }).addTo(map);

  function crearMarker(p) {
    const m = L.marker([p.lat, p.lng], { icon: iconoPin(p), title: p.nombre, riseOnHover: true, gpsId: p.id });
    m.bindPopup(() => popupHtml(p), { className: "pop-alojamiento", maxWidth: 280, minWidth: 220, autoPanPadding: [16, 16] });
    m.on("click", () => seleccionar(p.id, { desdeMapa: true }));
    markers[p.id] = m;
    return m;
  }

  function refrescarPin(p) {
    const m = markers[p.id];
    if (!m) return;
    m.setIcon(iconoPin(p));
    m.setZIndexOffset(activaId === p.id ? 1000 : p.pinDorado ? 500 : 0);
  }

  // ---------- Filtros ----------
  // opcional: sin chip "Todas"; tocar el chip ya elegido lo desmarca y vuelve a "Todas"
  function chipsRadio(contenedor, clave, opciones, { opcional = false } = {}) {
    const el = $(contenedor);
    el.innerHTML = opciones
      .map(([valor, etiqueta]) => `<button class="chip" role="radio" data-valor="${valor}" aria-checked="${filtros[clave] === valor}">${etiqueta}</button>`)
      .join("");
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-valor]");
      if (!b) return;
      const desmarcar = opcional && filtros[clave] === b.dataset.valor;
      filtros[clave] = desmarcar ? "Todas" : b.dataset.valor;
      el.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-checked", !desmarcar && c === b));
      render({ encuadrar: true });
    });
  }
  chipsRadio("#f-localidad", "localidad", [["Todas", "📍 Todas"], ...Object.keys(localidades).map((l) => [l, l])]);
  chipsRadio("#f-modalidad", "modalidad", [["dia", "Por día"], ["mensual", "Por mes"]], { opcional: true });

  document.querySelectorAll(".chip.toggle").forEach((b) =>
    b.addEventListener("click", () => {
      const f = b.dataset.flag;
      filtros[f] = !filtros[f];
      b.setAttribute("aria-pressed", filtros[f]);
      render({ encuadrar: true });
    })
  );

  $("#reset").addEventListener("click", () => {
    Object.assign(filtros, { localidad: "Todas", modalidad: "Todas", mascotas: false, wifi: false });
    document.querySelectorAll("[data-valor]").forEach((c) => c.setAttribute("aria-checked", c.dataset.valor === "Todas"));
    document.querySelectorAll(".chip.toggle").forEach((c) => c.setAttribute("aria-pressed", "false"));
    render({ encuadrar: true });
  });

  // Regla fija: el mapa y el listado públicos muestran SOLO alojamientos aprobados (ya
  // filtrado en la consulta) y disponibles. Los ocupados quedan cargados en memoria solo
  // para que un enlace directo abra su ficha con el contacto bloqueado; nunca se dibujan.
  const esPublicable = (p) => p.disponible === true;

  function pasaFiltros(p) {
    if (!esPublicable(p)) return false;
    if (filtros.localidad !== "Todas" && p.localidad !== filtros.localidad) return false;
    if (filtros.modalidad !== "Todas" && p.modalidad !== filtros.modalidad) return false;
    if (filtros.mascotas && !p.mascotas) return false;
    if (filtros.wifi && !p.wifi) return false;
    return true;
  }

  // ---------- Render ----------
  function cardHtml(p) {
    const tags = [
      p.pinDorado ? `<span class="tag pin-dorado">★ Pin Dorado</span>` : "",
      p.categoria ? `<span class="tag">${p.categoria}</span>` : "",
      p.disponible ? `<span class="tag estado-ok">● Disponible</span>` : `<span class="tag estado-no">● Ocupado</span>`,
      `<span class="tag">${p.modalidad === "dia" ? "Por día" : "Mensual"}</span>`,
      p.mascotas ? `<span class="tag">🐾 Mascotas</span>` : "",
      p.wifi ? `<span class="tag">📶 ${p.wifiDetalle}</span>` : "",
    ].join("");
    const ratingTexto = resumenEstrellas(p)
      ? `<span class="estrellas-resumen">${resumenEstrellas(p)}</span>`
      : "Sin reseñas";
    return `<li class="card ${p.disponible ? "" : "ocupada"} ${p.pinDorado ? "dorada" : ""} ${p.demo ? "demo" : ""} ${activaId === p.id ? "activa" : ""}" data-id="${p.id}">
      <div class="thumb${p.demo ? " thumb-demo" : ""}" style="background:${p.demo ? "var(--superficie)" : p.color}">
        ${p.imagenes_url
          ? `<img src="${p.imagenes_url}" alt="${p.nombre}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block">`
          : `${emoji(p)}<small>${p.localidad}</small>`}
      </div>
      <div class="card-body">
        ${p.demo ? demoBadgeHtml() : ""}
        <h3>${p.nombre}</h3>
        <p class="card-loc">${p.localidad} · ${p.paraje} · ${ratingTexto}</p>
        ${p.verificado ? selloHtml() : ""}
        <div class="card-tags">${tags}</div>
        ${actualizadoHtml(p)}
        <div class="card-foot">
          <div class="precio">${fmt(p.precio)} <span>${unidad(p)}</span></div>
          <button class="btn sec" data-ver="${p.id}">Ver detalle</button>
        </div>
      </div>
    </li>`;
  }

  function demoBadgeHtml() {
    return `<span class="badge-demo">Ejemplo · Ficha de prueba</span>`;
  }

  function selloHtml() {
    return `<span class="sello-verificado" title="Alojamiento revisado y aprobado por el equipo de GPSANDINA">
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 .9l1.8 1.3 2.2-.1.7 2.1 1.8 1.3-.7 2.1.7 2.1-1.8 1.3-.7 2.1-2.2-.1L8 15.1l-1.8-1.3-2.2.1-.7-2.1L1.5 10.5l.7-2.1-.7-2.1 1.8-1.3.7-2.1 2.2.1z" fill="currentColor"/><path d="M5.3 8.2l1.8 1.8 3.6-3.7" fill="none" stroke="var(--superficie)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Verificado por GPSANDINA</span>`;
  }

  function actualizadoHtml(p) {
    const txt = textoActualizado(p.actualizado);
    return txt
      ? `<p class="actualizado"><time datetime="${esc(p.actualizado)}" title="${esc(fechaLarga(p.actualizado))}">${txt}</time></p>`
      : "";
  }

  function render({ encuadrar = false } = {}) {
    const visibles = propiedades.filter(pasaFiltros);
    $("#cards").innerHTML = visibles.map(cardHtml).join("");
    $("#empty").hidden = visibles.length > 0;
    $("#count").textContent = `${visibles.length} ${visibles.length === 1 ? "alojamiento" : "alojamientos"}`;

    // Los pines van al grupo de clusters en lote (rápido aunque haya cientos de fichas)
    const visiblesIds = new Set(visibles.map((p) => p.id));
    const sacar = [], poner = [];
    propiedades.forEach((p) => {
      const m = markers[p.id];
      if (visiblesIds.has(p.id)) {
        refrescarPin(p);
        if (!clusters.hasLayer(m)) poner.push(m);
      } else if (clusters.hasLayer(m)) {
        sacar.push(m);
      }
    });
    if (sacar.length) clusters.removeLayers(sacar);
    if (poner.length) clusters.addLayers(poner);

    if (encuadrar) encuadrarMapa(visibles);
  }

  function encuadrarMapa(visibles) {
    map.closePopup();
    if (filtros.localidad !== "Todas" && visibles.length === 0) {
      const c = localidades[filtros.localidad];
      map.flyTo([c.lat, c.lng], 13, { duration: 0.6 });
      return;
    }
    // Sin resultados: volver al encuadre general de la Comarca
    if (!visibles.length) { verComarca(); return; }
    const pts = visibles.map((p) => [p.lat, p.lng]);
    // Con una localidad elegida se acerca más (hasta 14) para que sus clusters se abran solos
    const maxZoom = filtros.localidad !== "Todas" ? 14 : 13;
    if (pts.length === 1) map.flyTo(pts[0], maxZoom, { duration: 0.6 });
    else map.flyToBounds(L.latLngBounds(pts).pad(0.2), { duration: 0.6, maxZoom });
  }

  // Tarjeta <-> mapa
  $("#cards").addEventListener("click", (e) => {
    const ver = e.target.closest("[data-ver]");
    if (ver) { abrirDetalle(ver.dataset.ver); return; }
    const card = e.target.closest(".card");
    if (card) seleccionar(card.dataset.id, { desdeMapa: false });
  });
  // Foto de una ficha de ejemplo que no cargó: se oculta y queda el respaldo (verde + ícono)
  $("#cards").addEventListener("error", (e) => {
    if (e.target.tagName === "IMG" && e.target.closest(".thumb-demo")) e.target.classList.add("rota");
  }, true);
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
      // Si el pin está dentro de un cluster, se abre el cluster; si no, se acerca a la zona
      const m = markers[id];
      if (clusters.hasLayer(m) && clusters.getVisibleParent(m) !== m) clusters.zoomToShowLayer(m);
      else map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 13), { duration: 0.5 });
    }
  }

  // ---------- Detalle ----------
  const sheet = $("#sheet");
  const backdrop = $("#sheet-backdrop");
  let detalleId = null;
  let requisitosAceptados = false; // casilla "leí y cumplo los requisitos" de la ficha abierta

  // Enlace compartible de cada ficha: #alojamiento=<id>. También se acepta el formato
  // anterior #p/<id> (se normaliza sin agregar una entrada al historial).
  const hashDe = (id) => `#alojamiento=${encodeURIComponent(id)}`;
  const enlaceDe = (id) => location.origin + location.pathname + location.search + hashDe(id);
  function idDesdeHash() {
    const m = location.hash.match(/^#(?:alojamiento=|p\/)([^&#]+)$/);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch { return null; }
  }

  function abrirDetalle(id) {
    // Cambiar el hash no recarga: dispara hashchange -> rutear -> abrirDetalle de nuevo
    if (idDesdeHash() !== id) { location.hash = hashDe(id).slice(1); return; }
    if (location.hash !== hashDe(id)) history.replaceState(null, "", hashDe(id));
    const p = getProp(id);
    const yaAbierto = detalleId === id;
    detalleId = id;
    if (!yaAbierto) {
      delete fotoActual[id]; // al abrir, el carrusel arranca en la primera foto
      requisitosAceptados = false; // otra ficha: la casilla de requisitos vuelve a desmarcada
    }
    resaltarPin(id);
    renderDetalle();
    sheet.hidden = false;
    backdrop.hidden = false;
    document.body.style.overflow = "hidden";
    // Centrar el mapa en el pin: al cerrar la ficha (o en un enlace directo) queda a la vista
    if (!yaAbierto && p) {
      const animar = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 14), { duration: animar ? 0.6 : 0, animate: animar });
    }
  }
  function cerrarDetalle() {
    detalleId = null;
    requisitosAceptados = false;
    sheet.hidden = true;
    backdrop.hidden = true;
    document.body.style.overflow = "";
    if (idDesdeHash()) history.replaceState(null, "", location.pathname + location.search);
  }
  backdrop.addEventListener("click", cerrarDetalle);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && detalleId) cerrarDetalle(); });
  window.addEventListener("hashchange", rutear);
  function rutear() {
    const vista = (location.hash.match(/^#(ingresar|duenio)$/) || [])[1];
    if (vista) {
      if (detalleId) cerrarDetalle();
      mostrarVista(vista);
      return;
    }
    if (vistaPanel) ocultarVista();
    const id = idDesdeHash();
    if (id && getProp(id)) abrirDetalle(id);
    else if (detalleId) cerrarDetalle();
  }

  // ---------- Vistas de dueño (#ingresar, #duenio) ----------
  // owner.js decide qué mostrar según la sesión y el rol; app.js solo oculta el catálogo.
  const panelEl = $("#vista-panel");
  let vistaPanel = null;
  function mostrarVista(vista) {
    vistaPanel = vista;
    document.body.classList.add("en-panel");
    panelEl.hidden = false;
    panelEl.scrollTop = 0;
    if (window.gpsOwner) window.gpsOwner.mostrar(vista, panelEl);
    else panelEl.innerHTML = `<div class="panel panel-angosto"><p>El panel de dueños no está disponible.</p><a href="#">← Volver al catálogo</a></div>`;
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
    let data, error;
    try {
      // "*" y no una lista de columnas: así funciona aunque updated_at todavía no exista
      ({ data, error } = await sb.from("properties").select("*").eq("estado_aprobacion", "aprobado"));
    } catch (e) {
      error = e;
    }
    if (error) { console.error("No se pudo refrescar la disponibilidad:", error); return; }
    let cambio = false;
    for (const fila of data || []) {
      const p = getProp(String(fila.id));
      if (!p) continue;
      const actualizado = fila.updated_at || fila.created_at || null;
      if (p.disponible !== !!fila.is_available || p.actualizado !== actualizado) {
        p.disponible = !!fila.is_available;
        p.r.is_available = p.disponible;
        if (!p.disponible && detalleId === p.id) requisitosAceptados = false;
        p.actualizado = actualizado;
        cambio = true;
      }
    }
    // En el panel se pudieron aprobar reseñas: se vuelven a pedir
    resenasCache.clear();
    if (await cargarResumenResenas(propiedades)) cambio = true;
    if (!cambio) {
      if (detalleId) pintarResenas(getProp(detalleId));
      return;
    }
    render();
    if (detalleId) renderDetalle();
  }

  // Enlace del encabezado según la sesión (el admin también usa #duenio)
  function actualizarLinkDuenio(est) {
    const a = $("#link-duenio");
    if (!a) return;
    a.textContent = est.role ? "Mi panel" : est.session ? "Mi cuenta" : "Panel para dueños";
    a.href = "#duenio";
  }
  // auth.js lee la sesión guardada; al estar listo se rutea una vez (#duenio / #ingresar).
  // Al ingresar con correo y contraseña, owner.js pasa a #duenio.
  // Va antes de cargar el catálogo, así las vistas de dueño funcionan aunque este falle.
  if (window.gpsAuth) {
    window.gpsAuth.onCambio(actualizarLinkDuenio);
    window.gpsAuth.listo.then((est) => { actualizarLinkDuenio(est); rutear(); });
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
      ${heroHtml(p)}
      <div class="sheet-content">
        ${p.demo
          ? `<div class="aviso aviso-demo" role="note">${demoBadgeHtml()}
              <p>Esta es una ficha de ejemplo para mostrar cómo se ve tu alojamiento en GPSANDINA.</p></div>`
          : ""}
        <div class="card-tags">${p.pinDorado ? `<span class="tag pin-dorado">★ Pin Dorado</span>` : ""}${p.categoria ? `<span class="tag">${p.categoria}</span>` : ""}${p.ficticio ? `<span class="tag ficticio">Dueño de prueba</span>` : ""}${estado}
          <span class="tag">${esDia ? "Por día" : "Mensual"}</span></div>
        ${actualizadoHtml(p)}
        <h2>${p.nombre}</h2>
        ${resumenEstrellas(p)
          ? `<button type="button" class="resumen-resenas" data-ir-resenas>${resumenEstrellas(p)}</button>`
          : ""}
        ${p.verificado ? selloHtml() : ""}
        <p class="card-loc">${p.localidad} · ${p.paraje} · Dueño: ${p.duenio}</p>
        <p class="precio-grande">${fmt(p.precio)} <span>${unidad(p)}</span></p>
        <div class="ficha-acciones">
          ${p.demo
            ? `<span class="btn full btn-wa sin-contacto" role="button" aria-disabled="true">Sin contacto (Ficha de ejemplo)</span>
              <button type="button" class="btn sec full demo-publicar" data-demo-publicar>Quiero publicar mi alojamiento</button>`
            : !p.disponible
            ? `<div class="requisitos-ok bloqueado">
                <label class="check-req">
                  <input type="checkbox" disabled aria-disabled="true">
                  <span>Confirmo que leí y cumplo con los requisitos y condiciones del alojamiento.</span>
                </label>
              </div>
              <span class="btn full btn-wa no-disponible" role="link" aria-disabled="true">
                Alojamiento no disponible actualmente</span>`
            : p.waUrl
            ? `<div class="requisitos-ok">
                <label class="check-req">
                  <input type="checkbox" data-acepto-req ${requisitosAceptados ? "checked" : ""}>
                  <span>Confirmo que leí y cumplo con los requisitos y condiciones del alojamiento.</span>
                </label>
                <button type="button" class="link ver-req" data-ver-req>Ver requisitos</button>
              </div>
              <a class="btn full btn-wa" data-wa role="link" target="_blank" rel="noopener noreferrer"
                 ${requisitosAceptados ? `href="${esc(p.waUrl)}"` : `aria-disabled="true"`}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1.1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>
                Consultar disponibilidad por WhatsApp</a>`
            : ""}
          <button type="button" class="btn-copiar" data-copiar-enlace aria-live="polite">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>
            <span>Copiar enlace</span></button>
        </div>
        <p>${p.descripcion}</p>
        ${reglas}

        <h4>Servicios</h4>
        <ul class="grid-serv">${p.servicios.map((s) => `<li>${s}</li>`).join("")}</ul>

        <h4 id="tit-requisitos">Requisitos</h4>
        <ul class="reqs">${p.requisitos.map((r) => `<li>${r}</li>`).join("")}</ul>

        <section class="resenas" aria-labelledby="tit-resenas">
          <h4 id="tit-resenas">Experiencias de huéspedes</h4>
          ${p.demo
            ? `<p class="resenas-vacio">Ficha de ejemplo: acá aparecen las reseñas de los huéspedes.</p>`
            : `<div data-resenas-lista aria-live="polite"><p class="card-loc">Cargando reseñas…</p></div>
          ${resenaEnviada.has(p.id)
            ? confirmacionResenaHtml()
            : `<details class="resena-nueva">
                <summary>Dejar una reseña</summary>
                ${formResenaHtml()}
              </details>`}`}
        </section>

      </div>`;

    sheet.querySelector("[data-cerrar]").addEventListener("click", cerrarDetalle);
    sheet.querySelector("[data-copiar-enlace]").addEventListener("click", (e) => copiarEnlace(e.currentTarget, p));
    prepararWhatsApp(p);
    sheet.querySelector("[data-demo-publicar]")?.addEventListener("click", () => {
      cerrarDetalle();
      quieroPublicar();
    });
    sheet.querySelector("[data-ir-resenas]")?.addEventListener("click", () => {
      const animar = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      sheet.querySelector(".resenas").scrollIntoView({ behavior: animar ? "smooth" : "auto", block: "start" });
    });
    const formResena = sheet.querySelector(".resena-form");
    if (formResena) prepararFormResena(formResena, p);
    pintarResenas(p);
    prepararCarrusel(sheet.querySelector(".carrusel"), p);
  }

  // ---------- WhatsApp condicionado a los requisitos ----------
  // Sin la casilla marcada el enlace no tiene href: no abre wa.me ni con clic medio,
  // Ctrl+clic o "abrir en pestaña nueva". Se reinicia al cerrar la ficha o abrir otra.
  function prepararWhatsApp(p) {
    const check = sheet.querySelector("[data-acepto-req]");
    const wa = sheet.querySelector("[data-wa]");
    if (!check || !wa) return;
    // Doble candado: aunque el HTML de una ficha ocupada no trae estos controles,
    // se vuelve a mirar el estado real antes de habilitar o abrir wa.me.
    const habilitado = () => p.disponible === true && check.checked;
    if (!p.disponible) {
      check.checked = false;
      check.disabled = true;
      wa.removeAttribute("href");
      wa.setAttribute("aria-disabled", "true");
      requisitosAceptados = false;
    }
    const aplicar = () => {
      if (!p.disponible) check.checked = false;
      requisitosAceptados = habilitado();
      if (habilitado()) {
        wa.href = p.waUrl;
        wa.removeAttribute("aria-disabled");
      } else {
        wa.removeAttribute("href");
        wa.setAttribute("aria-disabled", "true");
      }
    };
    check.addEventListener("change", aplicar);
    wa.addEventListener("click", (e) => {
      if (habilitado()) return;
      e.preventDefault();
      if (!p.disponible) return;
      check.focus();
      const fila = check.closest(".requisitos-ok");
      fila.classList.remove("marcar");
      void fila.offsetWidth; // reinicia la animación
      fila.classList.add("marcar");
    });
    sheet.querySelector("[data-ver-req]").addEventListener("click", () => {
      const animar = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      sheet.querySelector("#tit-requisitos").scrollIntoView({ behavior: animar ? "smooth" : "auto", block: "start" });
    });
  }

  // ---------- Carrusel de fotos del detalle ----------
  // Sin fotos: el ícono sobre color, como antes. Con una: la foto sola (sin flechas
  // ni puntos). Con varias: deslizar con el dedo (scroll-snap nativo), flechas,
  // teclado ← → y puntos de posición. Si una foto no carga, queda el color de fondo.
  const fotoActual = {}; // id → índice, para no volver a la primera si el detalle se redibuja
  const MAX_PUNTOS = 10; // con más fotos, solo el contador "3 / 14"

  function heroHtml(p) {
    const cerrar = `<button class="sheet-close" aria-label="Cerrar" data-cerrar>✕</button>`;
    const n = p.fotos.length;
    if (!n) return `<div class="sheet-hero" style="background:${p.color}">${emoji(p)}${cerrar}</div>`;
    const varias = n > 1;
    const slides = p.fotos
      .map((u, i) => `<li class="carrusel-slide" ${varias ? `role="group" aria-roledescription="foto" aria-label="${i + 1} de ${n}"` : ""}>
          <img src="${u}" alt="${p.nombre}${varias ? ` — foto ${i + 1} de ${n}` : ""}" ${i ? `loading="lazy"` : ""} decoding="async" draggable="false">
        </li>`)
      .join("");
    const controles = varias
      ? `<button type="button" class="carrusel-btn ant" data-paso="-1" aria-label="Foto anterior">‹</button>
         <button type="button" class="carrusel-btn sig" data-paso="1" aria-label="Foto siguiente">›</button>
         <div class="carrusel-pie">
           ${n <= MAX_PUNTOS
             ? `<div class="carrusel-puntos">${p.fotos.map((_, i) => `<button type="button" data-ir="${i}" aria-label="Ver foto ${i + 1}"></button>`).join("")}</div>`
             : ""}
           <span class="carrusel-cont" aria-live="polite">1 / ${n}</span>
         </div>`
      : "";
    return `<div class="sheet-hero carrusel${varias ? " varias" : ""}${p.demo ? " hero-demo" : ""}" style="background:${p.demo ? "var(--superficie)" : p.color}"
        ${varias ? `role="region" aria-roledescription="carrusel" aria-label="Fotos de ${p.nombre}" tabindex="0"` : ""}>
        <ul class="carrusel-pista">${slides}</ul>${controles}${cerrar}
      </div>`;
  }

  function prepararCarrusel(el, p) {
    if (!el) return;
    // Foto rota: se oculta y queda el color de fondo (sin ícono de imagen rota)
    el.querySelectorAll("img").forEach((img) => {
      img.addEventListener("error", () => img.classList.add("rota"), { once: true });
    });
    if (!el.classList.contains("varias")) return;

    const pista = el.querySelector(".carrusel-pista");
    const n = p.fotos.length;
    const puntos = [...el.querySelectorAll(".carrusel-puntos button")];
    const cont = el.querySelector(".carrusel-cont");
    const ant = el.querySelector(".ant");
    const sig = el.querySelector(".sig");
    let actual = -1;

    const marcar = (i) => {
      if (i === actual) return;
      actual = i;
      fotoActual[p.id] = i;
      puntos.forEach((b, j) => b.setAttribute("aria-current", j === i ? "true" : "false"));
      cont.textContent = `${i + 1} / ${n}`;
      ant.disabled = i === 0;
      sig.disabled = i === n - 1;
    };
    const ir = (i, suave = true) => {
      const destino = Math.max(0, Math.min(n - 1, i));
      const animar = suave && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      pista.scrollTo({ left: destino * pista.clientWidth, behavior: animar ? "smooth" : "auto" });
      marcar(destino);
    };

    el.querySelectorAll("[data-paso]").forEach((b) =>
      b.addEventListener("click", () => ir(actual + Number(b.dataset.paso))));
    puntos.forEach((b) => b.addEventListener("click", () => ir(Number(b.dataset.ir))));
    el.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); ir(actual - 1); }
      if (e.key === "ArrowRight") { e.preventDefault(); ir(actual + 1); }
    });
    // Al deslizar con el dedo (o la rueda), se actualiza la posición
    let espera = 0;
    pista.addEventListener("scroll", () => {
      cancelAnimationFrame(espera);
      espera = requestAnimationFrame(() => marcar(Math.round(pista.scrollLeft / Math.max(1, pista.clientWidth))));
    }, { passive: true });

    // El detalle se dibuja antes de mostrarse (ancho 0): se posiciona en el próximo cuadro
    const inicio = Math.min(fotoActual[p.id] || 0, n - 1);
    marcar(inicio);
    requestAnimationFrame(() => ir(inicio, false));
  }

  // ---------- Reseñas de huéspedes ----------
  // Lectura: tabla resenas, solo aprobada = true y máx. 10 por alojamiento.
  // Envío: insert en resenas; la base lo deja siempre con aprobada = false.
  const MAX_COMENTARIO = 280;
  const resenaEnviada = new Set(); // ids con reseña enviada en esta visita

  const estrellasTexto = (n) => "★".repeat(n) + "☆".repeat(5 - n);

  function resenaHtml(r) {
    const n = Math.max(1, Math.min(5, Math.round(Number(r.puntuacion) || 0)));
    const fecha = fechaResena(r.created_at);
    return `<li class="resena">
      <div class="resena-top">
        <strong>${esc(r.autor_nombre || "Huésped")}</strong>
        <span class="resena-estrellas" role="img" aria-label="${n} de 5 estrellas">${estrellasTexto(n)}</span>
      </div>
      ${fecha ? `<time class="resena-fecha" datetime="${esc(r.created_at)}">${fecha}</time>` : ""}
      ${r.comentario ? `<p class="resena-texto">${esc(r.comentario)}</p>` : ""}
    </li>`;
  }

  async function pintarResenas(p) {
    if (!p || !sb || p.demo) return;
    const dibujar = (entrada) => {
      if (detalleId !== p.id) return; // se cerró o se abrió otra ficha mientras cargaba
      const el = sheet.querySelector("[data-resenas-lista]");
      if (!el) return;
      if (entrada.estado === "error") {
        el.innerHTML = `<p class="resenas-vacio">No pudimos cargar las reseñas en este momento.</p>`;
      } else if (!entrada.lista.length) {
        el.innerHTML = `<p class="resenas-vacio">Sé el primero en compartir tu experiencia en este alojamiento.</p>`;
      } else {
        el.innerHTML = `<ul class="resenas-lista">${entrada.lista.slice(0, MAX_RESENAS).map(resenaHtml).join("")}</ul>`;
      }
    };
    const previa = resenasCache.get(p.id);
    if (previa?.estado === "ok") { dibujar(previa); return; }
    dibujar(await cargarResenas(p.id));
  }

  function formResenaHtml() {
    const estrellas = [1, 2, 3, 4, 5]
      .map((n) => `<label class="estrella on" title="${n} ${n === 1 ? "estrella" : "estrellas"}">
          <input type="radio" name="puntuacion" value="${n}" ${n === 5 ? "checked" : ""}>
          <span aria-hidden="true">★</span><span class="sr-solo">${n} ${n === 1 ? "estrella" : "estrellas"}</span>
        </label>`)
      .join("");
    return `<form class="form resena-form" novalidate>
      <label>Tu nombre<input type="text" name="nombre" maxlength="60" autocomplete="given-name" placeholder="Ej: Laura" required></label>
      <fieldset class="estrellas-input">
        <legend>Tu puntuación</legend>
        <div class="estrellas-opciones">${estrellas}</div>
        <span class="estrellas-valor" data-valor-estrellas>5 de 5</span>
      </fieldset>
      <label>Tu experiencia
        <textarea name="comentario" rows="3" maxlength="${MAX_COMENTARIO}" placeholder="¿Qué te gustó? ¿Qué tendría que saber el próximo huésped?"></textarea>
      </label>
      <p class="contador" data-contador aria-live="polite">0/${MAX_COMENTARIO}</p>
      <label class="trampa" aria-hidden="true">No completar<input type="text" name="sitio" tabindex="-1" autocomplete="off"></label>
      <p class="err" data-err role="alert"></p>
      <button class="btn full" type="submit">Enviar reseña</button>
    </form>`;
  }

  function confirmacionResenaHtml() {
    return `<div class="aviso ok resena-gracias" role="status">¡Gracias! Tu reseña fue enviada y será visible tras ser revisada.</div>`;
  }

  function prepararFormResena(form, p) {
    const etiquetas = [...form.querySelectorAll(".estrella")];
    const valorEl = form.querySelector("[data-valor-estrellas]");
    const valorActual = () => Number(form.querySelector('input[name="puntuacion"]:checked')?.value) || 5;
    const pintarEstrellas = (v) => etiquetas.forEach((l, i) => l.classList.toggle("on", i < v));
    const fijar = () => { const v = valorActual(); pintarEstrellas(v); valorEl.textContent = `${v} de 5`; };
    form.addEventListener("change", (e) => { if (e.target.name === "puntuacion") fijar(); });
    etiquetas.forEach((l, i) => {
      l.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") pintarEstrellas(i + 1); });
      l.addEventListener("pointerleave", fijar);
    });

    form.nombre.addEventListener("input", () => { form.querySelector("[data-err]").textContent = ""; });
    const ta = form.comentario;
    const contador = form.querySelector("[data-contador]");
    ta.addEventListener("input", () => {
      const n = ta.value.length;
      contador.textContent = `${n}/${MAX_COMENTARIO}`;
      contador.classList.toggle("cerca", n >= MAX_COMENTARIO - 20);
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = form.querySelector("[data-err]");
      const nombre = form.nombre.value.trim();
      const comentario = ta.value.trim().slice(0, MAX_COMENTARIO);
      if (!nombre) { err.textContent = "Escribí tu nombre."; form.nombre.focus(); return; }
      err.textContent = "";
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = "Enviando…";

      // Campo trampa: solo lo completan los bots. Se finge el envío.
      let ok = !!form.sitio.value;
      let texto = "";
      if (!ok) ({ ok, texto } = await guardarResena(p, { nombre, puntuacion: valorActual(), comentario }));
      if (!form.isConnected) return;
      if (!ok) {
        btn.disabled = false;
        btn.textContent = "Enviar reseña";
        err.textContent = texto;
        return;
      }
      resenaEnviada.add(p.id);
      form.closest(".resena-nueva").outerHTML = confirmacionResenaHtml();
    });
  }

  async function guardarResena(p, { nombre, puntuacion, comentario }) {
    if (!sb) return { ok: false, texto: "No hay conexión con la base de datos. Probá recargar la página." };
    const fila = {
      alojamiento_id: p.r.id,
      autor_nombre: nombre.slice(0, 60),
      puntuacion: Math.max(1, Math.min(5, Math.round(puntuacion))), // int 1-5
      comentario: comentario.slice(0, MAX_COMENTARIO), // "" si no escribió nada
      aprobada: false, // explícito: la RLS pública solo acepta reseñas sin aprobar
    };
    try {
      // Sin .select() después del insert: el público (anon) puede insertar con
      // aprobada = false pero solo LEER aprobadas, así que pedir la fila de vuelta falla.
      const { error } = await sb.from("resenas").insert([fila]);
      if (error) throw error;
      return { ok: true };
    } catch (error) {
      console.error(error); // detalle técnico para depurar (código, mensaje, hint)
      const msg = String(error?.message || "");
      const sinRed = /failed to fetch|network|load failed/i.test(msg);
      return {
        ok: false,
        texto: msg.startsWith("GPSAndino:")
          ? msg.slice("GPSAndino:".length).trim()
          : sinRed
            ? "No pudimos enviar tu reseña: revisá tu conexión e intentá de nuevo."
            : "No pudimos enviar tu reseña. Probá de nuevo en unos minutos.",
      };
    }
  }

  // ---------- Copiar enlace de la ficha ----------
  async function copiarTexto(texto) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        return true;
      }
    } catch { /* sigue con el método clásico */ }
    // Respaldo (http sin TLS, navegadores viejos): textarea fuera de pantalla + execCommand
    const ta = document.createElement("textarea");
    ta.value = texto;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, texto.length); // iOS
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  let copiarTimer;
  async function copiarEnlace(btn, p) {
    const ok = await copiarTexto(enlaceDe(p.id));
    if (!btn.isConnected) return;
    const etiqueta = btn.querySelector("span");
    etiqueta.textContent = ok ? "¡Enlace copiado!" : "No se pudo copiar";
    btn.classList.toggle("copiado", ok);
    clearTimeout(copiarTimer);
    copiarTimer = setTimeout(() => {
      if (!btn.isConnected) return;
      etiqueta.textContent = "Copiar enlace";
      btn.classList.remove("copiado");
    }, 2200);
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("visible"), 2600);
  }

  // ---------- ¿Cómo funciona? (pestañas Viajeros / Dueños) ----------
  const comoTabs = [...document.querySelectorAll(".como-tab")];
  const comoCta = $("#como-cta");
  function elegirComo(tab, foco) {
    for (const t of comoTabs) {
      const activa = t === tab;
      t.setAttribute("aria-selected", String(activa));
      t.tabIndex = activa ? 0 : -1;
      $("#" + t.getAttribute("aria-controls")).hidden = !activa;
    }
    if (comoCta) comoCta.hidden = tab.id !== "tab-duenos";
    if (foco) tab.focus();
  }
  comoTabs.forEach((t, i) => {
    t.addEventListener("click", () => elegirComo(t));
    t.addEventListener("keydown", (e) => {
      const paso = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (paso) { e.preventDefault(); elegirComo(comoTabs[(i + paso + comoTabs.length) % comoTabs.length], true); }
    });
  });
  function irAComo() {
    const animar = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("#como-funciona").scrollIntoView({ behavior: animar ? "smooth" : "auto", block: "start" });
  }
  $("#como-ir")?.addEventListener("click", irAComo);
  // "Quiero publicar" (encabezado): abre la pestaña "Para dueños" y baja hasta ella.
  // Si está abierto el panel de dueños, primero vuelve al catálogo (rutear oculta la vista).
  $("#quiero-publicar")?.addEventListener("click", quieroPublicar);
  function quieroPublicar() {
    const tabDuenos = $("#tab-duenos");
    if (tabDuenos) elegirComo(tabDuenos);
    if (document.body.classList.contains("en-panel")) {
      window.addEventListener("hashchange", () => requestAnimationFrame(irAComo), { once: true });
      location.hash = "";
    } else {
      irAComo();
    }
  }

  // ---------- Inicio ----------
  $("#count").textContent = "Cargando alojamientos…";
  verComarca(false);
  syncZoomClase();
  try {
    propiedades = await cargarPropiedades();
  } catch (err) {
    console.error("Error leyendo public.properties:", err);
    $("#count").textContent = "Sin conexión";
    $("#empty").hidden = false;
    $("#empty").textContent = /failed to fetch|network|load failed/i.test(String(err?.message || err))
      ? "No pudimos conectarnos para cargar los alojamientos. Revisá tu conexión a internet y recargá la página."
      : "No pudimos cargar los alojamientos en este momento. Probá recargar la página en unos minutos.";
    return;
  }

  propiedades.forEach(crearMarker);
  

  render({ encuadrar: false });
  // Vista inicial: siempre el encuadre de la Comarca Andina
  verComarca(false);
  // Enlace compartido a un alojamiento que ya no está publicado (pausado, borrado o mal copiado)
  const idEnlace = idDesdeHash();
  if (idEnlace && !getProp(idEnlace)) {
    history.replaceState(null, "", location.pathname + location.search);
    toast("Ese alojamiento ya no está publicado");
  }
  rutear();
})();
