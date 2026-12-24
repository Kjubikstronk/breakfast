// node wall/verify.js   Replays every trophy and says whether it still fails.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { check, usable } from "../src/check.js";

const list = JSON.parse(readFileSync(new URL("trophies.json", import.meta.url)));
const one = process.argv[2] && list.find((t) => t.id === process.argv[2]);
if (one) {
  const bad = await usable(one.code) ? await check(one.target, one.code) : { kind: "unusable program" };
  console.log(bad?.kind ?? "fixed");
} else {
  let off = 0;
  for (const t of list) {
    // One process each, because one of them takes the process down.
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), t.id], { encoding: "utf8" });
    const got = r.signal ? "abort" : r.stdout.trim();
    if (got !== t.kind) off++;
    console.log(`${got === t.kind ? "still fails" : `CHANGED (${got})`}  ${t.id}`);
  }
  process.exitCode = off ? 1 : 0;
}
