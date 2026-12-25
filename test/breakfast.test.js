import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "../src/generate.js";
import { run } from "../src/run.js";
import { check, signature, usable } from "../src/check.js";
import { indent } from "../src/indent.js";
import { shrink } from "../src/shrink.js";
import { hunt } from "../src/hunt.js";

const dir = mkdtempSync(join(tmpdir(), "breakfast-test-"));
const target = (name, body) => { const f = join(dir, name); writeFileSync(f, body); return f; };

test("the same seed gives the same program", () => {
  assert.equal(generate(42), generate(42));
  assert.notEqual(generate(42), generate(43));
});

test("nearly every program is usable", async () => {
  let ok = 0;
  for (let i = 0; i < 500; i++) if (await usable(generate(i))) ok++;
  assert.ok(ok > 450, `${ok} of 500`);
});

test("the record tells -0 from 0 and hides function source", async () => {
  assert.equal((await run("log(-0); log(0); log('' + (x => x));")).out, '-0\n0\n"fn"');
});

test("an endless program is stopped", async () => { assert.ok((await run("for (;;);")).hang); });

test("a tool that changes nothing gets no finds", async () => {
  const { ran, bugs } = await hunt({ targets: [target("same.mjs", "export default (code) => code;")], from: 0, seconds: 2, jobs: 2 });
  assert.ok(ran > 0);
  assert.deepEqual(bugs, []);
});

test("a planted bug is found and shrunk", async () => {
  const bad = target("bad.mjs", 'export default (code) => code.replaceAll(" ?? ", " || ");');
  const { bugs } = await hunt({ targets: [bad], from: 0, seconds: 4, shrinkSeconds: 6, perKind: 1, jobs: 2 });
  assert.ok(bugs.length > 0);
  assert.ok(Math.min(...bugs.map((b) => b.code.length)) < 60, bugs[0].code);
});

test("a target that kills its process is recorded", async () => {
  const killer = target("kill.mjs", "export default (code) => { if (code.includes('switch')) process.abort(); return code; };");
  const { bugs } = await hunt({ targets: [killer], from: 0, seconds: 2, shrinkSeconds: 4, perKind: 1, jobs: 1 });
  assert.equal(bugs[0].kind, "abort");
});

test("a program that never ends through promises can't stop the hunt", async () => {
  const loop = target("loop.mjs", "export default (code) => code.includes('switch') ? '(async () => { for (;;) await 0; })();' : code;");
  const { bugs } = await hunt({ targets: [loop], from: 0, seconds: 1, shrinkSeconds: 1, perKind: 1, jobs: 1 });
  assert.equal(bugs[0].kind, "hang");
});

test("shrinking keeps the failure", async () => {
  const code = await shrink("let a = 1; if (a) { log(a); log([1, 2, 3].map((x) => x * 2)); }", async (c) => c.includes("map"));
  assert.ok(code.includes("map") && code.length < 20, code);
});

test("the second engine spots an engine bug", async () => {
  const swap = target("swap.mjs", "export default () => 'log({ get a() {}, b: 1 });';");
  const bad = await check(swap, "log({ ...{}, get a() {}, b: 1 });");
  // Null once Node's engine is fixed.
  if (bad) assert.equal(signature(bad), "engine");
});

test("the tool stays the suspect when the engines agree on the original", async () => {
  const or = target("or.mjs", 'export default (code) => code.replaceAll(" ?? ", " || ");');
  assert.equal((await check(or, 'for (var k in { ...0 ?? "0" }) log(k); log(0 ?? 1);')).kind, "wrong");
});

test("skips programs TypeScript itself reports", async () => {
  const program = (name) => `const d = { a: { b: 1 } };\nfunction f(e = d?.a?.b) { const ${name} = 0; return e; }\nlog(f());`;
  assert.equal(await check("typescript-es2015", program("d")), null);
  assert.equal(await check("typescript-es2015", program("x")), null);
  assert.equal((await check("typescript-es2015", "({ ...0, get y() { log(1); return 1; } });")).kind, "wrong");
});

const cli = (args, cwd) => spawnSync(process.execPath, [fileURLToPath(new URL("../src/cli.js", import.meta.url)), ...args], { cwd, encoding: "utf8" });

test("without a target it hunts esbuild and Terser", () => {
  const { stdout } = cli(["--seconds", "1", "--seed", "1"], mkdtempSync(join(dir, "none-")));
  assert.match(stdout, /^Hunting in esbuild \d\S+ and terser \d\S+ for 1 seconds, from seed 1\n/);
});

test("the project's own copy of a tool wins", () => {
  const cwd = mkdtempSync(join(dir, "own-")), home = join(cwd, "node_modules", "terser");
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "package.json"), '{ "name": "terser", "version": "0.0.7", "main": "index.js" }');
  writeFileSync(join(home, "index.js"), "exports.minify_sync = (code) => ({ code: code.replaceAll(' ?? ', ' || ') });");
  const { stdout, status } = cli(["terser", "--seconds", "3", "--seed", "0"], cwd);
  assert.match(stdout, /Hunting in terser 0\.0\.7 /);
  assert.match(stdout, /should log {2}/);
  assert.equal(status, 1);
});

test("a wrong number or target is refused", () => {
  assert.equal(cli(["--seconds", "soon"], dir).status, 2);
  assert.equal(cli(["nosuchtool"], dir).status, 2);
});

test("indentation follows the brackets, not the strings", () => {
  assert.equal(indent('f(() => {\nlog("{");\n});\nlog(1);'), 'f(() => {\n  log("{");\n});\nlog(1);');
});
