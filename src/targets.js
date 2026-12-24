// Tools the hunter already knows. Each entry loads its package only when used
// and gives back a function from source text to source text.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const babel = (targets) => async () => {
  const { transformSync } = await import("@babel/core");
  const preset = (await import("@babel/preset-env")).default;
  return (code) => transformSync(code, {
    babelrc: false, configFile: false, sourceType: "script", compact: false, targets, presets: [preset],
  }).code;
};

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
  "babel-ie11": babel({ ie: 11 }),
  "babel-chrome60": babel({ chrome: 60 }),
};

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
