// Runs a program and returns a text record of everything it reported.
import vm from "node:vm";
import { recorder } from "./record.js";

// Taken now, because running a program hides function source text.
export const recorderSource = String(recorder);

let builtin;
function sweep() {
  for (const k of Reflect.ownKeys(globalThis)) if (!builtin.has(k)) Reflect.deleteProperty(globalThis, k);
}

const nativeToString = Function.prototype.toString;

// Programs that use promises get time to settle before the record is read.
// Function source text is hidden only during the run, since tools may need it.
export async function run(code, timeout = 300) {
  try { return await runHidden(code, timeout); } finally { Function.prototype.toString = nativeToString; }
}

async function runHidden(code, timeout) {
  recorder(globalThis, 400);
  builtin ??= new Set(Reflect.ownKeys(globalThis));
  const lines = globalThis.__lines, flags = globalThis.__flags, fail = globalThis.__fail;
  let script;
  // The wrapper keeps one program's variables away from the next one.
  try { script = new vm.Script(`(function () {${code}\n})()`); } catch (e) {
    return { invalid: e.message, out: `cannot parse: ${e.message}`, flags };
  }
  sweep();
  try { script.runInThisContext({ timeout }); } catch (e) {
    if (e?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT") { sweep(); return { hang: true, out: lines.join("\n") + "\nhang", flags }; }
    fail("threw", e);
  }
  if (/\b(?:async|await|Promise)\b/.test(code)) await new Promise(setImmediate);
  sweep();
  return { out: lines.join("\n"), flags };
}
