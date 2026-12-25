#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, styleText } from "node:util";
import { hunt } from "./hunt.js";
import { load, names, version } from "./targets.js";
import { generate } from "./generate.js";

const HELP = `Finds programs that a JavaScript tool breaks.

  breakfast                        hunt in esbuild and Terser
  breakfast <target...> [options]
  breakfast --show <seed>          print the program a seed makes

Targets: ${names.join(", ")}
  or a file of your own that exports (code) => code

  --seconds <n>   how long to hunt (default 30)
  --seed <n>      where to start; the same seed gives the same programs
  --out <folder>  where to save the bugs (default ./bugs)

Exits with 1 when it finds something.`;

process.stdout.on("error", () => process.exit());
const die = (message) => { console.error(message); process.exit(2); };
let args;
try {
  args = parseArgs({ allowPositionals: true, options: {
    seconds: { type: "string", default: "30" }, seed: { type: "string" }, out: { type: "string", default: "bugs" },
    show: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
} catch (e) { die(`${e.message}\nSee --help.`); }
const { values: o, positionals } = args;
const number = (name) => { const n = Number(o[name]); return o[name].trim() && n >= 0 && Number.isFinite(n) ? n : die(`--${name} needs a number, not "${o[name]}"`); };

if (o.help) { console.log(HELP); process.exit(0); }
if (o.show !== undefined) { console.log(generate(number("show"))); process.exit(0); }
const targets = positionals.length ? positionals : ["esbuild", "terser"];
const seconds = number("seconds"), from = o.seed === undefined ? Math.floor(Math.random() * 1e9) : number("seed");
for (const t of targets) await load(t).catch((e) => die(e.message));

const TITLE = {
  wrong: "changes what the program does", invalid: "writes code that doesn't parse", hang: "makes the program run forever",
  crash: "refuses or crashes on a valid program", abort: "takes the whole process down",
  engine: "looks right, but Node's own engine gives a different answer than QuickJS",
};
const paint = (style, text) => styleText(style, text, { stream: process.stdout });
const live = (text) => process.stdout.isTTY && process.stdout.write(`\r\x1b[K${text}`);
const cut = (text) => { const line = text.trim().replace(/\s+/g, " "); return line.length > 100 ? `${line.slice(0, 100)} ...` : line; };

// Shrinking leaves the lines flat, so this puts the indentation back for reading.
function tidy(code) {
  let depth = 1;
  return code.split("\n").map((line) => {
    const text = line.trim(), bare = text.replace(/"(?:[^"\\]|\\.)*"/g, "");
    const at = Math.max(1, depth - (/^[\])}]+/.exec(bare)?.[0].length ?? 0));
    depth = Math.max(1, depth + (bare.match(/[[({]/g)?.length ?? 0) - (bare.match(/[\])}]/g)?.length ?? 0));
    return "  ".repeat(at) + " " + text;
  }).join("\n");
}

// The first line where the two records part ways, since the rest is noise.
function difference({ before, after }) {
  const a = before.split("\n"), b = after.split("\n"), i = a.findIndex((line, i) => line !== b[i]);
  return i < 0 ? ["nothing more", b[a.length]] : [a[i] || "nothing", b[i] || "nothing"];
}

console.log(`Hunting in ${targets.map((t) => `${t} ${version(t)}`.trim()).join(" and ")} for ${seconds} seconds, from seed ${from}\n`);
let n = 0;
const { ran, bugs } = await hunt({
  targets, from, seconds,
  onProgress: ({ ran, finds }) => live(`${ran.toLocaleString("en")} programs, ${finds} broken`),
  onShrink: (count) => live(`Cutting ${count} broken programs down to the lines that matter`),
  onBug(b) {
    mkdirSync(o.out, { recursive: true });
    const file = join(o.out, `${b.target.replace(/[^\w-]+/g, "_")}-${b.seed}.js`);
    const after = b.output ?? b.detail;
    writeFileSync(file, `${b.code}\n\n/* ${b.target} ${TITLE[b.kind]} (seed ${b.seed})\n\n${after.replaceAll("*/", "* /")}\n${b.before === undefined ? "" : `\nbefore:\n${b.before}\n\nafter:\n${b.after}\n`}*/\n`);
    live("");
    console.log(`${paint("bold", `${++n}. ${b.target} ${TITLE[b.kind]}`)}\n\n${paint("yellow", tidy(b.code))}\n`);
    if (b.before === undefined) console.log(`   ${paint("red", cut(b.detail))}`);
    else {
      const [should, does] = difference(b);
      console.log(`   should log  ${paint("green", cut(should))}\n   now logs    ${paint("red", cut(does ?? "nothing"))}`);
    }
    console.log(`   saved to    ${file}\n`);
  },
});
live("");
console.log(bugs.length
  ? `${ran.toLocaleString("en")} programs, ${bugs.length} different failure${bugs.length > 1 ? "s" : ""}. Some may share a cause or be known already, so search the tool's issues first.`
  : `${ran.toLocaleString("en")} programs, nothing broke. Run it again for new ones, or longer with --seconds.`);
process.exit(bugs.length ? 1 : 0);
