// A second JavaScript engine (QuickJS). When Node says a rewrite changed the
// result but QuickJS sees no change, Node's own engine is the suspect.
import { getQuickJS } from "quickjs-emscripten";
import { recorderSource } from "./run.js";

let engine;
export async function sameElsewhere(before, after) {
  engine ??= await getQuickJS();
  const a = play(before), b = play(after);
  return a !== null && a === b;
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
