// Hunts in Terser inside the visitor's browser.
import { generate } from "../../src/generate.js";
import { check, hidesErrors, signature, usable } from "../../src/check.js";
import { indent } from "../../src/indent.js";
import { shrink } from "../../src/shrink.js";

// Chrome puts getters after a spread in the wrong order, which isn't Terser's fault.
const enginesDisagree = (code) => code.includes("...") && /\b[gs]et\b/.test(code);

const judge = async (code) => (enginesDisagree(code) || await hidesErrors(code) ? null : check("terser", code));

// Programs leave rejected promises behind on purpose.
self.addEventListener("unhandledrejection", (e) => e.preventDefault());

self.onmessage = async ({ data: { from, seen } }) => {
  for (let seed = from; ; seed++) {
    self.postMessage({ seed });
    const code = generate(seed);
    if (enginesDisagree(code)) continue;
    const before = await usable(code);
    if (!before) continue;
    self.postMessage({ ran: true });
    const bad = await check("terser", code, before), kind = signature(bad);
    if (!bad || seen.includes(kind)) continue;
    self.postMessage({ shrinking: code });
    let tries = 0;
    const small = await shrink(code, async (c) => {
      if (++tries % 20 === 0) self.postMessage({ alive: true });
      return signature(await judge(c)) === kind;
    }, { seconds: 8 });
    const end = await judge(small);
    if (!end || seen.includes(indent(small))) continue;
    self.postMessage({ bug: { ...end, code: indent(small), seed, signature: kind } });
    return;
  }
};
