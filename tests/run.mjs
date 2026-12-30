// `npm test`: node's test runner, with Vite translating the TypeScript.
import { readdirSync } from "node:fs";
import { createServer } from "vite";

// The logic under test lives next to interface code that touches these when it is loaded.
const nothing = () => {};
globalThis.window = { addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }) };
globalThis.document = { addEventListener: nothing, documentElement: { dataset: {}, style: { setProperty: nothing }, classList: { toggle: nothing } } };
globalThis.localStorage = { getItem: () => null, setItem: nothing, removeItem: nothing };

const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
for (const file of readdirSync("tests").filter((f) => f.endsWith(".test.ts"))) await vite.ssrLoadModule(`/tests/${file}`);
await vite.close();
