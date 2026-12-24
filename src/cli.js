#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { hunt } from "./hunt.js";
import { load, names } from "./targets.js";
import { generate } from "./generate.js";

const HELP = `Finds programs that a JavaScript tool breaks.

  breakfast <target...> [options]
  breakfast --show <seed>          print the program a seed makes

Targets: ${names.join(", ")}
  or a file of your own that exports (code) => code

  --seconds <n>   how long to hunt (default 60)
  --seed <n>      where to start; the same seed gives the same programs
  --out <folder>  where to save the bugs (default ./bugs)

Exits with 1 when it finds something.`;

const { values: o, positionals: targets } = parseArgs({ allowPositionals: true, options: {
  seconds: { type: "string", default: "60" }, seed: { type: "string" }, out: { type: "string", default: "bugs" },
  show: { type: "string" }, help: { type: "boolean", short: "h" },
} });

if (o.show !== undefined) { console.log(generate(Number(o.show))); process.exit(0); }
if (o.help || !targets.length) { console.log(HELP); process.exit(o.help ? 0 : 2); }
for (const t of targets) await load(t).catch((e) => { console.error(e.message); process.exit(2); });

const TITLE = {
  wrong: "changes what the program does", invalid: "writes code that doesn't parse", hang: "makes the program run forever",
  crash: "refuses or crashes on a valid program", abort: "takes the whole process down",
  engine: "looks right, but Node's own engine gives a different answer than QuickJS",
};
const from = o.seed === undefined ? Math.floor(Math.random() * 1e9) : Number(o.seed);
console.log(`Hunting in ${targets.join(", ")} for ${o.seconds} s, starting at seed ${from}`);
let n = 0;
const { ran, bugs } = await hunt({
  targets, from, seconds: Number(o.seconds),
  onProgress: ({ ran, finds }) => process.stdout.isTTY && process.stdout.write(`\r${ran} programs, ${finds} suspicious `),
  onBug(b) {
    mkdirSync(o.out, { recursive: true });
    const file = join(o.out, `${b.target.replace(/[^\w-]+/g, "_")}-${b.seed}.js`);
    const after = b.output ?? b.detail;
    writeFileSync(file, `${b.code}\n\n/* ${b.target} ${TITLE[b.kind]} (seed ${b.seed})\n\n${after.replaceAll("*/", "* /")}\n${b.before === undefined ? "" : `\nbefore:\n${b.before}\n\nafter:\n${b.after}\n`}*/\n`);
    console.log(`\n${++n}. ${b.target} ${TITLE[b.kind]}   ${file}\n${b.code.replace(/^/gm, "   ")}`);
  },
});
console.log(`\n${ran} programs, ${bugs.length} different failures. Some may share a cause, and some may be known already.`);
process.exit(bugs.length ? 1 : 0);
