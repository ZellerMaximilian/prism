// Puts files into public/ that are not part of this repository. Runs after `npm install`.
import { closeSync, cpSync, existsSync, openSync, readSync, rmSync, writeFileSync } from "node:fs";

// PDF.js: character maps, fonts and decoders
const pdf = "public/pdfjs";
rmSync(pdf, { recursive: true, force: true });
for (const dir of ["cmaps", "standard_fonts", "wasm"]) cpSync(`node_modules/pdfjs-dist/${dir}`, `${pdf}/${dir}`, { recursive: true });

// draw.io: the drawing code of the installed app. Its icons and stencils have their own terms, so it is not redistributed here.
const app = "/Applications/draw.io.app/Contents/Resources/app.asar";
if (!existsSync(app)) {
  console.log("draw.io ist nicht installiert: Prism läuft, zeigt aber keine .drawio-Diagramme.");
} else {
  const fd = openSync(app, "r");
  const read = (at, size) => {
    const b = Buffer.alloc(size);
    readSync(fd, b, 0, size, at);
    return b;
  };
  // asar: four numbers, a JSON directory, then all files one after another
  const head = read(0, 16);
  const start = 8 + head.readUInt32LE(4);
  const root = JSON.parse(read(16, head.readUInt32LE(12)).toString());
  const js = "drawio/src/main/webapp/js".split("/").reduce((dir, name) => dir.files[name], root).files;
  const shapes = Object.keys(js).find((n) => /^shapes-.*\.min\.js$/.test(n));
  for (const [from, to] of [["app.min.js"], ["stencils.min.js"], [shapes, "shapes.min.js"]]) writeFileSync(`public/drawio/${to ?? from}`, read(start + Number(js[from].offset), js[from].size));
  closeSync(fd);
}
