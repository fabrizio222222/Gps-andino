// Build estático para GPSAndino (Vercel). Uso: npm run build
// Genera dist/ con los archivos del sitio + config.js + vendor/supabase.js,
// lo mismo que server.js sirve al vuelo en desarrollo.
// Variables: toma process.env (Vercel) y, si existe, .env.local (local).
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DIST = path.join(ROOT, "dist");

function cargarEnv(archivo) {
  const env = {};
  try {
    for (const linea of fs.readFileSync(path.join(ROOT, archivo), "utf8").split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || linea.trim().startsWith("#")) continue;
      env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {
    // Sin .env.local (normal en Vercel): se usan las variables del entorno.
  }
  return env;
}

// Las de Vercel (process.env) tienen prioridad sobre .env.local.
const env = { ...cargarEnv(".env.local"), ...process.env };

// Solo estas variables llegan al navegador (en config.js). Cualquier otra,
// aunque empiece con NEXT_PUBLIC_, queda fuera: así una clave privada nunca
// se publica por error. Si hace falta una nueva variable pública, agregala acá.
const PUBLICAS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];
const publicas = Object.fromEntries(PUBLICAS.filter((k) => env[k]).map((k) => [k, env[k]]));
const faltan = PUBLICAS.filter((k) => !publicas[k]);
if (faltan.length) {
  console.error(`Error: faltan variables de entorno: ${faltan.join(", ")}`);
  console.error("En Vercel: Project Settings → Environment Variables. En local: .env.local");
  process.exit(1);
}

// Freno de seguridad: la clave del navegador tiene que ser la pública.
if (esClaveSecreta(publicas.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
  console.error("Error: NEXT_PUBLIC_SUPABASE_ANON_KEY es una clave secreta (service_role / sb_secret_).");
  console.error("Usá la clave pública (sb_publishable_… o la anon). La secreta nunca va al front.");
  process.exit(1);
}

function esClaveSecreta(clave) {
  if (clave.startsWith("sb_secret_")) return true;
  const partes = clave.split(".");
  if (partes.length !== 3) return false; // no es un JWT (p. ej. sb_publishable_…)
  try {
    const datos = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
    return datos.role === "service_role";
  } catch {
    return false;
  }
}

const SUPABASE_UMD = path.join(ROOT, "node_modules/@supabase/supabase-js/dist/umd/supabase.js");
if (!fs.existsSync(SUPABASE_UMD)) {
  console.error("Error: no se encontró supabase-js. Corré npm install.");
  process.exit(1);
}

const CLUSTER_DIR = path.join(ROOT, "node_modules/leaflet.markercluster/dist");
if (!fs.existsSync(CLUSTER_DIR)) {
  console.error("Error: no se encontró leaflet.markercluster. Corré npm install.");
  process.exit(1);
}

const ARCHIVOS = [
  "index.html", "terminos.html", "cookies.html", "styles.css",
  "app.js", "data.js", "supabaseClient.js", "auth.js", "owner.js",
];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "vendor"), { recursive: true });
for (const f of ARCHIVOS) fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));
fs.copyFileSync(SUPABASE_UMD, path.join(DIST, "vendor/supabase.js"));
fs.copyFileSync(path.join(CLUSTER_DIR, "leaflet.markercluster.js"), path.join(DIST, "vendor/leaflet.markercluster.js"));
fs.copyFileSync(path.join(CLUSTER_DIR, "MarkerCluster.css"), path.join(DIST, "vendor/MarkerCluster.css"));
fs.writeFileSync(path.join(DIST, "config.js"), `window.GPS_ENV = ${JSON.stringify(publicas)};\n`);

console.log(`Build OK → dist/ (${ARCHIVOS.length + 4} archivos)`);
