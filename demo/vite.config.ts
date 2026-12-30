import { mergeConfig } from "vite";
import app from "../vite.config.ts";

/** The normal interface, with backend.ts loaded first. */
export default mergeConfig(app, {
  cacheDir: "node_modules/.vite-demo",
  server: { port: 1430 },
  build: { outDir: "dist-demo" },
  plugins: [{ name: "prism-demo", transformIndexHtml: { order: "pre", handler: (html: string) => html.replace("<script", '<script type="module" src="/demo/backend.ts"></script>\n    <script') } }],
});
