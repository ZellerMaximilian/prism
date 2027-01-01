// `npm test`: node's test runner, with Vite translating the TypeScript.
import { readdirSync } from "node:fs";
import { createServer } from "vite";

// The logic under test lives next to interface code that touches these when it is loaded.
let lang = "de";
const nothing = () => {};
globalThis.window = { addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }) };
globalThis.document = { addEventListener: nothing, documentElement: { dataset: {}, style: { setProperty: nothing }, classList: { toggle: nothing } } };
globalThis.localStorage = { getItem: (key) => (key === "prism.lang" ? lang : null), setItem: nothing, removeItem: nothing };

// A file that does not load would otherwise leave Vite running and the command hanging.
process.on("unhandledRejection", fail);
process.on("uncaughtException", fail);
function fail(e) {
  console.error(e);
  process.exit(1);
}

// The language is fixed once the modules are loaded, so *.en.test.ts gets modules of its own.
const files = readdirSync("tests").filter((f) => f.endsWith(".test.ts"));
for (lang of ["de", "en"]) {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
  for (const file of files.filter((f) => f.endsWith(".en.test.ts") === (lang === "en"))) await vite.ssrLoadModule(`/tests/${file}`).catch(fail);
  await vite.close();
}
