import { fork } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { generate } from "./generate.js";
import { signature } from "./check.js";
import { shrink } from "./shrink.js";

const CHUNK = 100;
// Promises can loop forever where no timeout reaches them, so a process that
// says nothing for this long, or fills its memory, is stopped from outside.
const SILENCE = 8000;

class Process {
  constructor(mark) { this.mark = mark; }
  start() {
    this.child = fork(new URL("./worker.js", import.meta.url), [this.mark], { execArgv: ["--max-old-space-size=1024"], stdio: ["ignore", "ignore", "pipe", "ipc"] });
    this.err = "";
    this.child.stderr.on("data", (d) => { this.err = (this.err + d).slice(-4000); });
  }
  // Sends one job. onFind hears about finds on the way; the result says how it
  // ended, with `died` when the process went down and `hung` when it never came back.
  send(job, onFind = () => {}) {
    if (!this.child) this.start();
    const { child } = this;
    return new Promise((resolve) => {
      let timer, hung = false;
      const wait = () => { clearTimeout(timer); timer = setTimeout(() => { hung = true; child.kill("SIGKILL"); }, SILENCE); };
      const end = (r) => { clearTimeout(timer); child.removeAllListeners("message"); child.removeAllListeners("close"); resolve(r); };
      child.on("message", (m) => { wait(); if (m.find) onFind(m.find); else if (!m.alive) end(m); });
      child.on("close", () => {
        this.child = null;
        end({ hung: hung || /heap out of memory/.test(this.err), died: this.err.trim() || "the process ended without a message" });
      });
      wait();
      child.send(job);
    });
  }
  // What a job that went down says about the tool: nothing when the program
  // was still running on its own.
  blame(r) {
    const [seed, target] = readFileSync(this.mark, "utf8").trim().split("\n");
    return { seed, bad: !target ? null : r.hung ? { kind: "hang", detail: "never finished" } : { kind: "abort", detail: r.died.slice(0, 600) }, target };
  }
  stop() { this.child?.removeAllListeners(); this.child?.kill(); this.child = null; }
}

const shape = (code) => {
  const names = new Map();
  return code.replace(/\b[a-h]\b|\b[vieL]\d+\b/g, (n) => names.get(n) ?? (names.set(n, `$${names.size}`), names.get(n))).replace(/"[^"]*"|\b\d[\w.]*\b/g, "0").replace(/\s+/g, " ");
};

// Hunts for `seconds`, then shrinks what turned up. Calls onBug for every
// distinct small program, and returns the totals.
export async function hunt({ targets, from, seconds, shrinkSeconds = 20, perKind = 6, jobs = availableParallelism(), onProgress = () => {}, onShrink = () => {}, onBug = () => {} }) {
  const tmp = mkdtempSync(join(tmpdir(), "breakfast-"));
  const crew = Array.from({ length: jobs }, (_, i) => new Process(join(tmp, String(i))));
  const stop = Date.now() + seconds * 1000;
  const finds = [];
  let next = from, ran = 0;
  try {
    await Promise.all(crew.map(async (p) => {
      while (Date.now() < stop) {
        let at = next;
        const to = (next += CHUNK);
        while (at < to && Date.now() < stop) {
          const r = await p.send({ from: at, to, targets }, (f) => finds.push(f));
          if (r.died === undefined) { ran += r.ran; break; }
          const { seed, target, bad } = p.blame(r);
          if (!seed) throw new Error(r.died);
          if (bad) finds.push({ seed: Number(seed), target, ...bad });
          at = Number(seed) + 1;
        }
        onProgress({ ran, finds: finds.length });
      }
    }));

    const count = {}, queue = [];
    finds.sort((a, b) => (a.before?.length ?? 0) - (b.before?.length ?? 0));
    for (const f of finds) {
      const sig = signature(f), key = `${f.target} ${sig}`;
      // "wrong" covers many different bugs, so look at more of those.
      if ((count[key] = (count[key] ?? 0) + 1) <= perKind * (sig === "wrong" ? 4 : 1)) queue.push({ f, sig });
    }
    if (queue.length) onShrink(queue.length);
    const seen = new Set(), bugs = [];
    await Promise.all(crew.map(async (p) => {
      for (let job; (job = queue.shift());) {
        const { f, sig } = job;
        const ask = async (code) => { const r = await p.send({ target: f.target, code }); return r.died === undefined ? r.bad : p.blame(r).bad; };
        const code = await shrink(generate(f.seed), async (c) => signature(await ask(c)) === sig, { seconds: shrinkSeconds });
        const bad = await ask(code), key = `${f.target} ${shape(code)}`;
        if (!bad || seen.has(key)) continue;
        seen.add(key);
        const bug = { target: f.target, seed: f.seed, code, ...bad };
        bugs.push(bug);
        onBug(bug);
      }
    }));
    return { ran, finds: finds.length, bugs };
  } finally {
    for (const p of crew) p.stop();
    rmSync(tmp, { recursive: true, force: true });
  }
}
