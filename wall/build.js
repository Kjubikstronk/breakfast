// node wall/build.js   Writes wall/index.html from trophies.json and page.html.
import { readFileSync, writeFileSync } from "node:fs";
const at = (f) => new URL(f, import.meta.url);
const list = JSON.parse(readFileSync(at("trophies.json"), "utf8"));
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt()};`);
const fresh = list.filter((t) => t.status === "new").map((t) => `<li><h3>${esc(t.title)}</h3><p class="at">${esc(t.where)}</p><p>${esc(t.why)}</p>
<pre tabindex="0"><code>${esc(t.code)}</code></pre><dl><div><dt>Should give</dt><dd>${esc(t.should)}</dd></div><div><dt>Gives</dt><dd class="bad">${esc(t.does)}</dd></div><div><dt>Reported</dt><dd>${t.link ? `<a href="${esc(t.link)}">${esc(t.reported)}</a>` : "not yet"}</dd></div></dl></li>`).join("\n");
const groups = Object.entries(Object.groupBy(list.filter((t) => t.status === "known"), (t) => t.where))
  .map(([name, items]) => `<section><h3>${esc(name)}</h3><ul>${items.map((t) => `<li><a href="${esc(t.link)}">${esc(t.title)}</a></li>`).join("")}</ul></section>`).join("\n");
writeFileSync(at("index.html"), readFileSync(at("page.html"), "utf8").replace("{{fresh}}", () => fresh).replace("{{known}}", () => groups));
