// node wall/build.js   Writes the website into ./site.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { check } from "../src/check.js";
import { version } from "../src/targets.js";

const at = (f) => fileURLToPath(new URL(f, import.meta.url));
const list = JSON.parse(readFileSync(at("trophies.json"), "utf8"));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt()};`);

const fresh = list.filter((t) => t.status === "new").map((t) => `<li id="${t.id}"><h3>${esc(t.title)}</h3><p class="at">${esc(t.where)}</p><p>${esc(t.why)}</p>
<pre tabindex="0"><code>${esc(t.code)}</code></pre><dl><dt>Should give</dt><dd class="good">${esc(t.should)}</dd><dt>Gives</dt><dd class="bad">${esc(t.does)}</dd></dl>
<p class="status"><a href="${esc(t.link)}">Reported ${esc(t.reported)}</a>${t.fix ? `, and <a href="${esc(t.fix)}">someone has sent a fix</a>` : ""}</p></li>`).join("\n");
const groups = Object.entries(Object.groupBy(list.filter((t) => t.status === "known"), (t) => t.where))
  .map(([name, items]) => `<section><h3>${esc(name)}</h3><ul>${items.map((t) => `<li><a href="${esc(t.link)}">${esc(t.title)}</a></li>`).join("")}</ul></section>`).join("\n");

// The bug on show before a visitor hunts for their own, checked while building.
const code = '((plate = log("toast")) => {})();';
const shown = await check("terser", code);
if (!shown) throw new Error("Terser no longer breaks the program on the front page. Pick another one.");

mkdirSync(at("../site"), { recursive: true });
const count = (status) => list.filter((t) => t.status === status).length;
const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const fill = { fresh, known: groups, new: words[count("new")] ?? count("new"), old: count("known"), terser: version("terser"), code: esc(code), output: esc(shown.output || "(nothing at all)") };
writeFileSync(at("../site/index.html"), readFileSync(at("page.html"), "utf8").replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k]));
copyFileSync(at("icon.svg"), at("../site/icon.svg"));

const swap = { name: "browser", setup(b) {
  b.onResolve({ filter: /\/(run|targets|referee)\.js$/ }, ({ path }) => ({ path: at(`browser/${path.split("/").at(-1)}`) }));
} };
await build({ entryPoints: [at("browser/lab.js")], outfile: at("../site/lab.js"), bundle: true, minify: true, format: "iife", platform: "browser", plugins: [swap], legalComments: "eof", logLevel: "warning" });
