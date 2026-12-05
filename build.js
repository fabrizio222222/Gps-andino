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

const env = {
  ...cargarEnv(".env.local"),
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: "https://tvcdtnisnkumhjbzlcmi.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_QgvyWu3WwGgxA2MbTvn71A_KvJtXvCJ" 
};
const publicas = Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith("NEXT_PUBLIC_")));
const faltan = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"].filter((k) => !publicas[k]);
if (faltan.length) {
  console.error(`Error: faltan variables de entorno: ${faltan.join(", ")}`);
  console.error("En Vercel: Project Settings → Environment Variables. En local: .env.local");
  process.exit(1);
}

const SUPABASE_UMD = path.join(ROOT, "node_modules/@supabase/supabase-js/dist/umd/supabase.js");
if (!fs.existsSync(SUPABASE_UMD)) {
  console.error("Error: no se encontró supabase-js. Corré npm install.");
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
fs.writeFileSync(path.join(DIST, "config.js"), `window.GPS_ENV = ${JSON.stringify(publicas)};\n`);

console.log(`Build OK → dist/ (${ARCHIVOS.length + 2} archivos)`);
