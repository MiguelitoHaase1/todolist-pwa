// Inject Supabase credentials into index.html at build time.
// Reads SUPABASE_URL and SUPABASE_KEY from environment variables.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, cpSync } from "node:fs";
import { build } from "esbuild";

const html = readFileSync("index.html", "utf-8");
const url = process.env.SUPABASE_URL || "";
const key = process.env.SUPABASE_KEY || "";

const injected = html.replace(
  "const SB_URL = window.__SB_URL__ || '';",
  `const SB_URL = '${url}';`
).replace(
  "const SB_KEY = window.__SB_KEY__ || '';",
  `const SB_KEY = '${key}';`
);

mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", injected);

// Copy manifest and static assets
writeFileSync("dist/manifest.json", readFileSync("manifest.json", "utf-8"));
for (const f of ["day.js", "day.css", "player.js", "player.css", "yarn.js", "yarn.css", "sketch.js", "sketch.css", "map.js", "map.css", "piece-j-tick.svg", "piece-j-tick-192.png", "piece-j-tick-512.png", "piece-j-tick-180.png"]) {
  if (existsSync(f)) { copyFileSync(f, `dist/${f}`); }
}

// The drawing board (Excalidraw), in pieces the page fetches only when a sketch is opened.
await build({
  entryPoints: { board: "sketch/session.jsx" },
  outdir: "dist/sketch", bundle: true, splitting: true, format: "esm", minify: true, target: "safari16",
  jsx: "automatic", conditions: ["production"], loader: { ".woff2": "file" },
  define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
  chunkNames: "[name]-[hash]", logLevel: "warning",
});
// Its fonts. Not Xiaolai: 12 MB, for Chinese handwriting.
cpSync("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "dist/sketch/fonts", { recursive: true, filter: (from) => !from.includes("Xiaolai") });

console.log(`Built to dist/ (SB_URL: ${url ? "configured" : "empty — demo mode"})`);
