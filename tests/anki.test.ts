import assert from "node:assert/strict";
import { test } from "node:test";
import { exportAnki, fromAnkiHtml, parseAnki, toAnkiHtml } from "../src/lib/anki";
import { parseCallout } from "../src/lib/callouts";
import { blockMd } from "../src/lib/miniMarkdown";
import { parseNote } from "../src/lib/vaultData";

const cardsOf = (md: string) => parseNote("Uni/Analysis.md", md).cards;

test("Formeln und Auszeichnungen überstehen den Weg nach Anki und zurück", () => {
  const md = "**Satz**: $a < b$ und `x<1`";
  assert.equal(toAnkiHtml(md), "<b>Satz</b>: \\(a &lt; b\\) und <code>x&lt;1</code>");
  assert.equal(fromAnkiHtml(toAnkiHtml(md)), md);
});

test("Exportierte Karten lassen sich wieder einlesen", () => {
  const cards = cardsOf('- Was ist "das"? :: $\\frac{1}{x}$\n- Mehr ::\n    - eins\n    - zwei\n- Die {{erste}} und {{zweite}} Lücke\n- ![[Bild.png#m=1,1,1,1]]\n- Bild :: ![[x.png]]');
  const { text, count, skipped } = exportAnki(cards);
  assert.equal(count, 4);
  assert.equal(skipped, cards.length - 4);
  const back = parseAnki(text);
  assert.equal(back.cards[0].deck, "Prism::Uni::Analysis");
  assert.equal(back.cards[0].md, '- Was ist "das"? :: $\\frac{1}{x}$');
  assert.match(back.cards[2].md, /Die \[…\] und zweite Lücke :: Die erste und zweite Lücke/);
  assert.equal(cardsOf(back.cards[1].md)[0].front, "Mehr");
});

test("Anki-Dateien: Lücken, Zeilenumbrüche, Spalten und Überflüssiges", () => {
  const file = '\uFEFF#separator:tab\r\n#html:true\r\n#notetype column:1\r\n#deck column:2\r\n#tags column:5\r\n' +
    'Basic\tUni::Bio\tFront\t"<div>eins</div><div>zwei &amp; ""drei""</div>"\tt1\r\n' +
    "Cloze\tUni::Bio\t{{c1::Die Zelle::Hinweis}} hat {{c2::\\(\\frac{a}{b}\\)}}\t\t\r\n" +
    'Basic\tUni::Bio\t<img src="a.png">\tBild\t\r\n' +
    "Basic\tUni::Bio\tstd :: vector\tJa\t\r\n";
  const { cards, skipped } = parseAnki(file);
  assert.equal(skipped, 1);
  assert.equal(cards[0].md, '- Front ::\n    - eins\n    - zwei & "drei"');
  assert.equal(cards[1].md, "- {{Die Zelle}} hat {{$\\frac{a}{b}$}}");
  assert.deepEqual(cardsOf(cards[1].md).map((c) => c.kind), ["cloze", "cloze"]);
  assert.equal(cardsOf(cards[2].md)[0].front, "std – vector");
  assert.deepEqual(parseAnki("Frage;Antwort\nF2;A2").cards.map((c) => c.md), ["- Frage :: Antwort", "- F2 :: A2"]);
});

test("Merkkästen: Namen, Titel, und was keiner ist", () => {
  assert.deepEqual(parseCallout("[!Satz]- Mittelwertsatz"), { kind: "theorem", label: "Satz", title: "Mittelwertsatz", length: 9 });
  assert.equal(parseCallout("[!unbekannt]")?.kind, "note");
  assert.equal(parseCallout("[Link](x)"), null);
  const html = blockMd("> [!tip] Merke\n> - a\n> - b\n\n> Zitat\n```python\n# x\n> y\n```\n2. zwei");
  assert.match(html, /md-callout co-tip.*Merke.*• a.*• b.*<\/div><div class="md-quote">/s);
  assert.match(html, /<pre class="md-code" data-info="python"># x\n&gt; y<\/pre>/);
  assert.match(html, /2\. zwei/);
});
