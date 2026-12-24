// A second JavaScript engine (QuickJS). Node's own engine is the suspect when
// QuickJS sees no change, and already disagrees with Node on the original.
// If they only disagree on the output, the tool stays the suspect.
import { getQuickJS } from "quickjs-emscripten";
import { recorderSource } from "./run.js";

let engine;
export async function engineIsSuspect(before, after, nodeResult) {
  engine ??= await getQuickJS();
  const a = play(before), b = play(after);
  return a !== null && a === b && a !== nodeResult;
}

function play(code) {
  const stop = Date.now() + 1000;
  const vm = engine.newContext();
  vm.runtime.setInterruptHandler(() => Date.now() > stop);
  try {
    const r = vm.evalCode(`(${recorderSource})(globalThis, 400);
      try { (function () {${code}\n})(); } catch (e) { __fail("threw", e); } __lines.join("\\n")`);
    if (r.error) { r.error.dispose(); return null; }
    const out = vm.dump(r.value);
    r.value.dispose();
    return out;
  } finally { vm.dispose(); }
}
