import { parse } from "acorn";
import { run } from "./run.js";
import { isStrict, load } from "./targets.js";
import { engineIsSuspect, refereeRuns } from "./referee.js";

const UNTRUSTED = ["TypeError", "RangeError", "ReferenceError", "SyntaxError"];
const untrusted = (flags) => UNTRUSTED.some((e) => flags.has(e));

// A program only counts if its own result can be trusted: it parses, finishes,
// and doesn't lean on errors that a correct rewrite may move or remove.
export async function usable(code) {
  const r = await run(code);
  return r.invalid || r.hang || untrusted(r.flags) ? null : r;
}

// Returns null when the target behaved, otherwise what went wrong.
export async function check(target, code, before) {
  if (isStrict(target) && !/^\s*"use strict"/.test(code)) {
    code = `"use strict";\n${code}`;
    before = null;
    // These tools read modules, where a few scripts don't parse, such as one with a variable named await.
    try { parse(code, { ecmaVersion: "latest", sourceType: "module", allowReturnOutsideFunction: true }); } catch { return null; }
  }
  before ??= await usable(code);
  if (!before) return null;
  const rewrite = await load(target);
  let output;
  try { output = await rewrite(code); } catch (e) {
    return { kind: "crash", detail: String(e?.message ?? e).slice(0, 300) };
  }
  if (typeof output !== "string") return { kind: "crash", detail: `returned ${typeof output} instead of text` };
  const after = await run(output);
  if (after.out === before.out) return null;
  // The tool said so itself, so it isn't a silent bug.
  if (await rewrite.warnsAbout?.(code)) return null;
  const kind = after.invalid ? "invalid" : after.hang ? "hang" : "wrong";
  const bad = { kind, output, before: before.out, after: after.out };
  if (kind === "wrong" && await engineIsSuspect(code, output, before.out)) bad.kind = "engine";
  // Node refuses the output, but a second engine runs it and agrees with the original.
  if (kind === "invalid" && await refereeRuns(output, before.out)) bad.kind = "engine";
  return bad;
}

export function walk(node, visit, parent = null, key = null) {
  visit(node, parent, key);
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) if (c?.type) walk(c, visit, node, k); }
    else if (v?.type) walk(v, visit, node, k);
  }
}

// While shrinking, an error can end up swallowed by an empty catch. This runs
// the program with every catch reporting, and says whether that turned one up.
export async function hidesErrors(code) {
  const inserts = [];
  walk(parse(code, { ecmaVersion: "latest", allowReturnOutsideFunction: true }), (n) => {
    if (n.type !== "CatchClause") return;
    if (!n.param) inserts.push([n.body.start, "(e_) "], [n.body.start + 1, "logError(e_);"]);
    else if (n.param.type === "Identifier") inserts.push([n.body.start + 1, `logError(${n.param.name});`]);
  });
  if (!inserts.length) return false;
  let out = code;
  for (const [at, text] of inserts.sort((a, b) => b[0] - a[0])) out = out.slice(0, at) + text + out.slice(at);
  return untrusted((await run(out)).flags);
}

// Two failures count as the same kind of trouble when these match.
export function signature(bad) {
  if (!bad) return null;
  const clean = (s) => s.split("\n").slice(0, 2).join(" ").replace(/<stdin>:\d+:\d+/g, "").replace(/(['"`])(?:(?!\1).)*\1|\d+/g, "#").slice(0, 90);
  if (bad.kind === "abort") return "abort " + (bad.detail.match(/panicked at ([^:]+)/)?.[1] ?? "");
  if (bad.kind === "crash") return "crash " + clean(bad.detail);
  if (bad.kind === "invalid") return "invalid " + clean(bad.after);
  return bad.kind;
}
