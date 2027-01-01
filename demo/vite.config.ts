import { mergeConfig } from "vite";
import app from "../vite.config.ts";

const SITE = "https://zellermaximilian.github.io/prism/";
const TITLE = "Prism – notes, PDFs, flashcards and training in one Mac app";
const TEXT = "One folder of Markdown. Everything you study, plan and train. Try it in the browser with made-up notes.";
const meta = (attrs: Record<string, string>) => ({ tag: "meta", attrs, injectTo: "head" as const });

/** The normal interface, with backend.ts loaded first. The built page is published by .github/workflows/demo.yml. */
export default mergeConfig(app, {
  base: "./",
  cacheDir: "node_modules/.vite-demo",
  server: { port: 1430 },
  build: { outDir: "dist-demo" },
  plugins: [
    {
      name: "prism-demo",
      transformIndexHtml: {
        order: "pre",
        handler: (html: string) => ({
          // Phones show the whole window in small; the layout is made for a Mac.
          html: html.replace('lang="de"', 'lang="en"').replace("width=device-width, initial-scale=1.0", "width=1100").replace("<title>Prism</title>", `<title>${TITLE}</title>`).replace("<script", '<script type="module" src="/demo/backend.ts"></script>\n    <script'),
          tags: [
            { tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: "./prism-mark.svg" }, injectTo: "head" as const },
            meta({ name: "description", content: TEXT }),
            meta({ property: "og:title", content: TITLE }),
            meta({ property: "og:description", content: TEXT }),
            meta({ property: "og:url", content: SITE }),
            meta({ property: "og:image", content: "https://raw.githubusercontent.com/ZellerMaximilian/prism/main/docs/bilder/social-preview.png" }),
            meta({ name: "twitter:card", content: "summary_large_image" }),
          ],
        }),
      },
    },
  ],
});
