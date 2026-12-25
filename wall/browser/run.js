// The browser's version of src/run.js. It runs inside a worker, which the page
// replaces when a program never ends.
import { recorder } from "../../src/record.js";

let builtin;
function sweep() {
  for (const k of Reflect.ownKeys(globalThis)) if (!builtin.has(k)) Reflect.deleteProperty(globalThis, k);
}
const nativeToString = Function.prototype.toString;
const settle = () => new Promise((done) => setTimeout(done, 0));

export async function run(code) {
  recorder(globalThis, 400);
  builtin ??= new Set(Reflect.ownKeys(globalThis));
  const lines = globalThis.__lines, flags = globalThis.__flags, fail = globalThis.__fail;
  try {
    let program;
    try { program = (0, eval)(`(function () {${code}\n})`); } catch (e) {
      return { invalid: e.message, out: `cannot parse: ${e.message}`, flags };
    }
    try { program.call(globalThis); } catch (e) { fail("threw", e); }
    if (/\b(?:async|await|Promise)\b/.test(code)) await settle();
    return { out: lines.join("\n"), flags };
  } finally { sweep(); Function.prototype.toString = nativeToString; }
}
