// Servidor estático mínimo para GPSAndino. Uso: npm start  (o: node server.js)
// Lee .env.local al arrancar y expone al navegador SOLO las variables de PUBLICAS
// en /config.js. Si cambiás .env.local, reiniciá el servidor.
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;

function cargarEnv(archivo) {
  const env = {};
  try {
    for (const linea of fs.readFileSync(path.join(ROOT, archivo), "utf8").split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || linea.trim().startsWith("#")) continue;
      env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {
    console.warn(`Aviso: no se encontró ${archivo}`);
  }
  return env;
}

const env = { ...cargarEnv(".env.local"), ...process.env };
const PORT = env.PORT || 5173;
// Solo estas variables llegan al navegador (misma lista que build.js).
const PUBLICAS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];
const publicas = Object.fromEntries(PUBLICAS.filter((k) => env[k]).map((k) => [k, env[k]]));
if (!publicas.NEXT_PUBLIC_SUPABASE_URL || !publicas.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  console.warn("Aviso: faltan NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY en .env.local");
}
const configJs = `window.GPS_ENV = ${JSON.stringify(publicas)};\n`;

// Rutas especiales
const RUTAS = {
  "/config.js": () => ({ tipo: ".js", datos: configJs }),
  "/vendor/supabase.js": () => ({
    tipo: ".js",
    datos: fs.readFileSync(path.join(ROOT, "node_modules/@supabase/supabase-js/dist/umd/supabase.js")),
  }),
  // Agrupación de pines del mapa (leaflet.markercluster): JS + CSS estructural
  "/vendor/leaflet.markercluster.js": () => ({
    tipo: ".js",
    datos: fs.readFileSync(path.join(ROOT, "node_modules/leaflet.markercluster/dist/leaflet.markercluster.js")),
  }),
  "/vendor/MarkerCluster.css": () => ({
    tipo: ".css",
    datos: fs.readFileSync(path.join(ROOT, "node_modules/leaflet.markercluster/dist/MarkerCluster.css")),
  }),
};

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const PROHIBIDOS = new Set(["server.js", "package.json", "package-lock.json"]);

function enviar(res, tipo, datos) {
  res.writeHead(200, { "Content-Type": TYPES[tipo] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(datos);
}

http
  .createServer((req, res) => {
    let rel = decodeURIComponent(req.url.split("?")[0]);
    if (rel === "/") rel = "/index.html";
    if (RUTAS[rel]) {
      try { const { tipo, datos } = RUTAS[rel](); enviar(res, tipo, datos); }
      catch { res.writeHead(500).end("Error: ¿corriste npm install?"); }
      return;
    }
    const file = path.normalize(path.join(ROOT, rel));
    const partes = path.relative(ROOT, file).split(path.sep);
    if (!file.startsWith(ROOT + path.sep) || partes.some((p) => p.startsWith(".")) ||
        partes[0] === "node_modules" || PROHIBIDOS.has(partes.join("/"))) {
      res.writeHead(403).end("Prohibido");
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end("No encontrado"); return; }
      enviar(res, path.extname(file), data);
    });
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`GPSAndino en http://localhost:${PORT}`);
    console.log(`Supabase: ${publicas.NEXT_PUBLIC_SUPABASE_URL || "(sin configurar)"}`);
  });
