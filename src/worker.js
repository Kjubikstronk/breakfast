// Runs targets in a process of its own, because some of them can take the
// whole process down. Before each risky call it notes the seed and target in a
// file, so the parent knows what to blame. While there's no target in it, the
// program itself is to blame.
import { openSync, writeSync } from "node:fs";
import { generate } from "./generate.js";
import { check, hidesErrors, usable } from "./check.js";

const mark = openSync(process.argv[2], "w");
const note = (seed, target = "") => writeSync(mark, `${seed}\n${target}`.padEnd(300), 0);

process.on("message", async (job) => {
  if (job.code !== undefined) {
    let bad = null;
    note(0);
    try {
      const before = await hidesErrors(job.code) ? null : await usable(job.code);
      note(0, job.target);
      if (before) bad = await check(job.target, job.code, before);
    } catch {}
    return process.send({ bad });
  }
  let ran = 0;
  for (let seed = job.from; seed < job.to; seed++) {
    note(seed);
    process.send({ alive: true });
    const code = generate(seed), before = await usable(code);
    if (!before) continue;
    ran++;
    for (const target of job.targets) {
      note(seed, target);
      const bad = await check(target, code, before);
      if (bad) process.send({ find: { seed, target, ...bad } });
    }
  }
  process.send({ ran });
});
