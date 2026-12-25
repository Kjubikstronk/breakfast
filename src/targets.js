// Tools the hunter already knows. Each entry loads its package only when used
// and gives back a function from source text to source text.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const babel = (targets) => async () => {
  const { transformSync } = await import("@babel/core");
  const preset = (await import("@babel/preset-env")).default;
  return (code) => transformSync(code, {
    babelrc: false, configFile: false, sourceType: "script", compact: false, targets, presets: [preset],
  }).code;
};

const strict = (get) => Object.assign(get, { strict: true });

// TypeScript reports some programs that it then breaks: a parameter default that
// reads a name from the body, or a name used before its declaration. Its many
// type errors don't count, since random programs are full of them.
const TS_WARNINGS = /error TS(2372|2373|2448|2449|2450|2454|2474|2729):/;
async function typescriptWarns(code) {
  const { spawnSync } = await import("node:child_process");
  const tsc = fileURLToPath(new URL("./tsc.js", import.meta.resolve("typescript")));
  const dir = mkdtempSync(join(tmpdir(), "breakfast-tsc-"));
  try {
    writeFileSync(join(dir, "in.ts"), code);
    const { stdout, status } = spawnSync(process.execPath, [tsc, "--noEmit", "--target", "es2015", "--lib", "esnext", "--types", "", join(dir, "in.ts")], { encoding: "utf8" });
    if (status === null || (status !== 0 && !/error TS/.test(stdout))) throw new Error(`tsc didn't run: ${stdout}`);
    return TS_WARNINGS.test(stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const known = {
  esbuild: async () => {
    const { transformSync } = await import("esbuild");
    return (code) => transformSync(code, { minify: true, logLevel: "silent" }).code;
  },
  terser: async () => {
    const { minify_sync } = await import("terser");
    return (code) => minify_sync(code).code;
  },
  swc: async () => {
    const { minifySync } = await import("@swc/core");
    return (code) => minifySync(code, { compress: true, mangle: true, module: false }).code;
  },
  oxc: async () => {
    const { minifySync } = await import("oxc-minify");
    return (code) => {
      const r = minifySync("input.cjs", code, { module: false });
      if (r.errors?.length) throw new Error(r.errors[0].message);
      return r.code;
    };
  },
  // Translation for older browsers instead of shrinking.
  "swc-es5": async () => {
    const { transformSync } = await import("@swc/core");
    return (code) => transformSync(code, { swcrc: false, isModule: false, jsc: { target: "es5", parser: { syntax: "ecmascript" } } }).code;
  },
  "oxc-es2015": async () => {
    const { transformSync } = await import("oxc-transform");
    const { buildExternalHelpers } = await import("@babel/core");
    const helpers = buildExternalHelpers(null, "var");
    return (code) => {
      const r = transformSync("input.cjs", code, { sourceType: "script", target: "es2015", helpers: { mode: "External" } });
      if (r.errors?.length) throw new Error(r.errors[0].message);
      return r.code.includes("babelHelpers.") ? `${helpers}\n${r.code}` : r.code;
    };
  },
  "esbuild-es2015": async () => {
    const { transformSync } = await import("esbuild");
    return (code) => transformSync(code, { target: "es2015", logLevel: "silent", supported: { bigint: true } }).code;
  },
  // A formatter must not change behaviour either.
  prettier: async () => {
    const { format } = await import("prettier");
    return (code) => format(code, { parser: "babel" });
  },
  uglify: async () => {
    const { minify } = (await import("uglify-js")).default;
    return (code) => { const r = minify(code); if (r.error) throw r.error; return r.code; };
  },
  // Bundlers and TypeScript read a file as a module, which is always strict.
  rollup: strict(async () => {
    const { rollup } = await import("rollup");
    return async (code) => {
      const bundle = await rollup({ input: "in.js", onwarn() {}, plugins: [{ name: "memory", resolveId: (id) => id, load: () => code }] });
      const { output } = await bundle.generate({ format: "es" });
      return output[0].code;
    };
  }),
  rolldown: strict(async () => {
    const { rolldown } = await import("rolldown");
    return async (code) => {
      const bundle = await rolldown({ input: "in.js", logLevel: "silent", plugins: [{ name: "memory", resolveId: (id) => id, load: () => code }] });
      const { output } = await bundle.generate({ format: "es" });
      await bundle.close();
      return output[0].code;
    };
  }),
  "typescript-es2015": strict(async () => {
    const { API, ScriptTarget, ModuleKind } = await import("typescript/sync");
    const api = new API();
    const rewrite = (code) => api.transpileModule(code, { fileName: "in.js", compilerOptions: { allowJs: true, target: ScriptTarget.ES2015, module: ModuleKind.ESNext } }).outputText;
    return Object.assign(rewrite, { warnsAbout: typescriptWarns });
  }),
  "babel-ie11": babel({ ie: 11 }),
  "babel-chrome60": babel({ chrome: 60 }),
};

// Whether a target reads every program as strict code.
export const isStrict = (target) => Boolean(known[target]?.strict);

export const names = Object.keys(known);
const loaded = new Map();

// A target is a known name, or a path to a file whose default export takes
// source text and returns source text.
export async function load(target) {
  if (loaded.has(target)) return loaded.get(target);
  let fn;
  if (known[target]) {
    try { fn = await known[target](); } catch (e) {
      if (e.code !== "ERR_MODULE_NOT_FOUND") throw e;
      throw new Error(`${target} isn't installed here. ${e.message.split("\n")[0]}`);
    }
  } else if (existsSync(resolve(target))) {
    fn = (await import(pathToFileURL(resolve(target)))).default;
    if (typeof fn !== "function") throw new Error(`${target} needs a default export: (code) => code`);
  } else throw new Error(`Unknown target "${target}". Use a file, or one of: ${names.join(", ")}`);
  loaded.set(target, fn);
  return fn;
}
