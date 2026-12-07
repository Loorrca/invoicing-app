// Construit l'application telephone dans mobile/www/ (copiee ensuite dans
// le projet Android par "npx cap sync android").
//
// Un seul paquet JavaScript (esbuild) contient :
//   - l'interface React de src/ (la meme que sur PC) ;
//   - la logique de electron/ (la meme que sur PC), dont les dependances Node
//     (fs, crypto, electron, google-auth-library...) sont remplacees par les
//     equivalents de mobile/shims/ ;
//   - la "plateforme" telephone de mobile/src/.

import { build } from "esbuild";
import { readFileSync, mkdirSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ici = dirname(fileURLToPath(import.meta.url));
const mobile = resolve(ici, "..");
const racine = resolve(mobile, "..");
const sortie = join(mobile, "www");
const modules = join(mobile, "node_modules");

const version = JSON.parse(readFileSync(join(racine, "package.json"), "utf-8")).version;

const shims = {
  electron: join(mobile, "shims/electron.js"),
  "electron-updater": join(mobile, "shims/electron-updater.js"),
  "google-auth-library": join(mobile, "shims/google-auth-library.js"),
  fs: join(mobile, "shims/fs.js"),
  "node:fs": join(mobile, "shims/fs.js"),
  crypto: join(mobile, "shims/crypto.js"),
  "node:crypto": join(mobile, "shims/crypto.js"),
  zlib: join(mobile, "shims/zlib.js"),
  "node:zlib": join(mobile, "shims/zlib.js"),
  url: join(mobile, "shims/url.js"),
  "node:url": join(mobile, "shims/url.js"),
  path: join(mobile, "shims/path.js"),
  "node:path": join(mobile, "shims/path.js"),
  buffer: join(modules, "buffer/index.js"),
  "node:buffer": join(modules, "buffer/index.js"),
  "pdfjs-dist/legacy/build/pdf.mjs": join(mobile, "shims/pdfjs.js"),
};

// Les fichiers de src/ et electron/ sont hors de mobile/ : leurs "import
// react", "require('adm-zip')"... doivent trouver les paquets installes dans
// mobile/node_modules (le depot n'installe pas forcement ceux du PC).
const paquetsPartages = ["react", "react-dom", "adm-zip", "xlsx", "pdf-lib", "pdfjs-dist", "@capacitor", "@capgo", "@capacitor-community", "@noble", "fflate", "scheduler"];

const resolution = {
  name: "resolution-telephone",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      if (shims[args.path]) return { path: shims[args.path] };
      return undefined;
    });
    const re = new RegExp(`^(${paquetsPartages.map((p) => p.replace(/[/@-]/g, "\\$&")).join("|")})(/|$)`);
    b.onResolve({ filter: re }, async (args) => {
      if (args.importer.startsWith(modules) || args.pluginData === "deja") return undefined;
      const r = await b.resolve(args.path, { resolveDir: mobile, kind: args.kind, pluginData: "deja" });
      return r.errors.length ? undefined : { path: r.path };
    });
  },
};

rmSync(sortie, { recursive: true, force: true });
mkdirSync(sortie, { recursive: true });

await build({
  entryPoints: { app: join(mobile, "src/main-mobile.js") },
  outdir: sortie,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome100"],
  minify: true,
  sourcemap: false,
  legalComments: "none",
  jsx: "automatic",
  loader: { ".woff2": "dataurl" },
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __dirname: JSON.stringify("/app/electron"),
    __filename: JSON.stringify("/app/electron/main.js"),
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  inject: [join(mobile, "shims/buffer-global.js"), join(mobile, "shims/fetch.js")],
  plugins: [resolution],
  logLevel: "warning",
});

copyFileSync(join(mobile, "src/index.html"), join(sortie, "index.html"));
copyFileSync(join(modules, "pdfjs-dist/build/pdf.worker.min.mjs"), join(sortie, "pdf.worker.min.mjs"));
writeFileSync(join(sortie, "version.txt"), version + "\n");

console.log(`Application telephone construite (version ${version}) dans mobile/www/`);
