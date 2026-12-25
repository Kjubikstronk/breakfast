// Runs a program and returns a text record of everything it reported.
import vm from "node:vm";

// Self-contained, so that it can also be pasted into another engine.
export function recorder(g, max) {
  // Minifiers may change a function's source text, so programs never see it.
  g.Function.prototype.toString = function () { return "fn"; };
  function show(v, depth) {
    if (v === null) return "null";
    switch (typeof v) {
      case "number": return Object.is(v, -0) ? "-0" : String(v);
      case "string": return JSON.stringify(v);
      case "bigint": return `${v}n`;
      case "function": return "fn";
      case "symbol": return "symbol";
      case "object": break;
      default: return String(v);
    }
    if (depth > 3) return "...";
    if (v instanceof Error) return v.name;
    const keys = Object.keys(v).slice(0, 30).map((k) => {
      const d = Object.getOwnPropertyDescriptor(v, k);
      return `${JSON.stringify(k)}:${"value" in d ? show(d.value, depth + 1) : "accessor"}`;
    });
    return Array.isArray(v) ? `[${v.length}|${keys.join(",")}]` : `{${keys.join(",")}}`;
  }
  const say = (s) => { if (g.__lines.length < max) g.__lines.push(s); };
  g.__lines = [];
  g.__flags = new Set();
  g.__fail = (tag, e) => {
    const name = e instanceof Error ? e.name : show(e, 0);
    g.__flags.add(name);
    say(`${tag} ${name}`);
  };
  g.log = (v) => { say(show(v, 0)); return v; };
  g.logError = (e) => g.__fail("caught", e);
}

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
