// Runs targets in a process of its own, because some of them can take the
// whole process down. Before each risky call it notes the seed and target in a
// file, so the parent knows what to blame.
import { openSync, writeSync } from "node:fs";
import { generate } from "./generate.js";
import { check, hidesErrors, usable } from "./check.js";

const mark = openSync(process.argv[2], "w");

process.on("message", async (job) => {
  if (job.code !== undefined) {
    let bad = null;
    try { if (!await hidesErrors(job.code)) bad = await check(job.target, job.code); } catch {}
    return process.send({ bad });
  }
  let ran = 0;
  for (let seed = job.from; seed < job.to; seed++) {
    const code = generate(seed), before = await usable(code);
    if (!before) continue;
    ran++;
    for (const target of job.targets) {
      writeSync(mark, `${seed}\n${target}`.padEnd(300), 0);
      const bad = await check(target, code, before);
      if (bad) process.send({ find: { seed, target, ...bad } });
    }
  }
  process.send({ ran });
});
