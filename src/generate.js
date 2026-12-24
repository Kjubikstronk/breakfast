// Writes random JavaScript programs that always finish and always report what
// they did through log(). They avoid the few things minifiers openly say they
// don't preserve: function names, function source text, and reading a variable
// before its declaration.
import { Rng } from "./rng.js";

const NAMES = [..."abcdefgh"];
const KEYS = ["x", "y", "z", "length", "0", "1"];
const NUMBERS = ["0", "-0", "1", "-1", "2", "3", "7", "10", "0.5", "-1.5", "255", "NaN", "Infinity", "-Infinity",
  "2147483647", "-2147483648", "4294967295", "4294967296", "9007199254740991", "1e21", "1e-7", "0x10", "100", "1000"];
const STRINGS = ['""', '" "', '"0"', '"1"', '"-0"', '"a"', '"ab"', '"x"', '"1e3"', '"0x10"', '" 12 "', '"NaN"', '"null"',
  '"undefined"', '"length"', '"\\n"', '"\\0"', '"\\u2028"', '"é"', '"😀"', '"\\ud83d"', '"</script>"', '"${a}"', '"`"', "'\"'", '"\\\\"', '"use strict"', '"[object Object]"'];
const BIGINTS = ["0n", "1n", "-1n", "2n", "10n", "0x10n", "18446744073709551616n"];
const OTHER = ["null", "undefined", "true", "false", "void 0", "[]", "{}"];

// Each program switches some of these off, so different programs stress
// different combinations.
const FEATURES = ["bigint", "classes", "getters", "generators", "loops", "labels", "switch", "try", "destructure", "spread",
  "optional", "template", "closures", "arguments", "varHoist", "delete", "sequences", "assignOps", "strict", "regex",
  "methods", "iife", "typeofs", "newTarget", "compare", "async", "private", "inherit", "patterns", "tagged"];

class Scope {
  constructor(parent, kind) {
    this.parent = parent;
    this.kind = kind; // "fn" or "block"
    this.vars = new Map(); // name -> { mut, type }
    this.pending = new Set(); // declared later in this block, so not readable yet
  }
  fnScope() { let s = this; while (s.kind !== "fn") s = s.parent; return s; }
  visible() {
    const out = [], hidden = new Set();
    for (let s = this; s; s = s.parent) {
      for (const [name, info] of s.vars) if (!hidden.has(name)) out.push({ name, ...info });
      for (const name of s.vars.keys()) hidden.add(name);
      for (const name of s.pending) hidden.add(name);
    }
    return out;
  }
}

class Generator {
  constructor(seed) {
    this.r = new Rng(seed);
    this.on = new Set(FEATURES.filter((f) => this.r.chance(f === "bigint" ? 0.12 : 0.6)));
    this.budget = 15 + this.r.int(110);
    this.uid = 0;
    this.nest = 0;
    this.ctx = { fn: 0, loop: 0, labels: [], breakable: 0, args: false, gen: false, isAsync: false, cls: null };
  }
  depth() { return Math.max(1, 3 - this.nest); }
  has(f) { return this.on.has(f); }
  fresh(prefix) { return `${prefix}${this.uid++}`; }

  program() {
    const top = new Scope(null, "fn");
    const strict = this.has("strict") ? '"use strict";\n' : "";
    const body = this.statements(top, 4 + this.r.int(9), 0);
    const tail = top.visible().map((v) => `log(${v.name});`).join("\n");
    const code = `${strict}${body}\n${tail}`;
    return this.r.chance(0.7) ? `(function () {\n${code}\n})();` : `(() => {\n${code}\n})();`;
  }

  // ---- statements ----
  statements(scope, n, depth) {
    const names = NAMES.filter(() => this.r.chance(0.25)).filter((name) => !scope.vars.has(name));
    names.forEach((name) => scope.pending.add(name));
    const out = [];
    const slots = names.map(() => this.r.int(n));
    for (let i = 0; i < n; i++) {
      names.forEach((name, k) => { if (slots[k] === i) out.push(this.declare(scope, name, depth)); });
      out.push(this.statement(scope, depth));
    }
    return out.join("\n");
  }

  declare(scope, name, depth) {
    const r = this.r;
    const done = (type, mut) => { scope.pending.delete(name); scope.vars.set(name, { mut, type }); };
    if (scope.kind === "fn" && r.chance(0.3)) {
      const src = this.fnDecl(scope, name, depth);
      done("fn", false);
      return src;
    }
    if (this.has("classes") && r.chance(0.15)) {
      const src = `class ${name} ${this.classTail(scope, depth)}`;
      done("cls", false);
      return src;
    }
    if (this.has("destructure") && r.chance(0.2)) {
      const kind = r.pick(["let", "const"]);
      const src = r.chance(0.5)
        ? `${kind} { ${r.pick(KEYS)}: ${name} = ${this.expr(scope, 2)} } = ${this.object(scope, 2)};`
        : `${kind} [${r.chance(0.3) ? ", " : ""}${r.chance(0.3) ? "..." : ""}${name}] = ${this.array(scope, 2)};`;
      done("any", kind === "let");
      return src;
    }
    const kind = scope.kind === "fn" ? r.pick(["let", "const", "var", "let"]) : r.pick(["let", "const"]);
    if (kind !== "const" && r.chance(0.12)) { done("any", true); return `${kind} ${name};`; }
    const type = r.pick(["num", "str", "any", "obj", "arr", "bool", "fn", "num"]);
    const src = `${kind} ${name} = ${this.typed(scope, type, this.depth())};`;
    done(type, kind !== "const");
    return src;
  }

  block(scope, depth, n = 1 + this.r.int(3)) {
    return `{\n${this.statements(new Scope(scope, "block"), n, depth + 1)}\n}`;
  }

  // Sometimes a lone statement without braces, which is where printers slip.
  body(scope, depth) {
    return this.r.chance(0.3) ? this.simple(scope) : this.block(scope, depth);
  }

  simple(scope) {
    const r = this.r, deep = this.depth();
    return r.weighted([
      [5, () => `log(${this.expr(scope, deep)});`],
      [3, () => `${this.assign(scope, deep)};`],
      [2, () => `(${this.expr(scope, deep)});`],
      [this.ctx.fn ? 1 : 0, () => `return${r.chance(0.8) ? " " + this.expr(scope, deep) : ""};`],
      [this.ctx.loop ? 1 : 0, () => r.pick(["break;", "continue;"])],
      [this.ctx.labels.length ? 1.5 : 0, () => `break ${r.pick(this.ctx.labels)};`],
      [this.ctx.fn || this.has("try") ? 0.4 : 0, () => (this.has("try") && this.ctx.guarded ? `throw ${this.expr(scope, 2)};` : `log(${this.expr(scope, 2)});`)],
      [this.ctx.gen ? 2 : 0, () => `${r.chance(0.5) ? "log" : ""}(yield ${this.expr(scope, 2)});`],
      [0.2, () => ";"],
    ])();
  }

  statement(scope, depth) {
    const r = this.r;
    if (--this.budget < 0 || depth > 4) return this.simple(scope);
    const w = (f, n) => (this.has(f) ? n : 0);
    return r.weighted([
      [6, () => this.simple(scope)],
      [3, () => `if (${this.cond(scope, 3)}) ${this.body(scope, depth)}${r.chance(0.5) ? ` else ${this.body(scope, depth)}` : ""}`],
      [w("loops", 2), () => this.loop(scope, depth)],
      [w("switch", 1.5), () => this.switch(scope, depth)],
      [w("try", 1.5), () => this.try(scope, depth)],
      [w("labels", 1), () => this.labeled(scope, depth)],
      [0.5, () => this.block(scope, depth)],
      [w("varHoist", 1), () => this.hoistedVar(scope)],
    ])();
  }

  hoistedVar(scope) {
    const name = this.fresh("v");
    const src = `var ${name}${this.r.chance(0.8) ? ` = ${this.expr(scope, 2)}` : ""};`;
    scope.fnScope().vars.set(name, { mut: true, type: "any" });
    return src;
  }

  loop(scope, depth) {
    const r = this.r, i = this.fresh("i"), n = 1 + r.int(4);
    const inner = new Scope(scope, "block");
    const enter = (fn) => { this.ctx.loop++; const s = fn(); this.ctx.loop--; return s; };
    return r.weighted([
      [3, () => {
        inner.vars.set(i, { mut: false, type: "num" });
        const step = r.pick([`${i}++`, `++${i}`, `${i} += 1`]);
        return `for (${r.pick(["let", "let", "var"])} ${i} = 0; ${i} < ${n}${r.chance(0.3) ? ` && ${this.cond(scope, 2)}` : ""}; ${step}) ${enter(() => this.body(inner, depth))}`;
      }],
      [1, () => {
        const head = `let ${i} = ${n};`;
        scope.vars.set(i, { mut: false, type: "num" });
        return `${head}\nwhile (${i}-- > 0${r.chance(0.3) ? ` && ${this.cond(scope, 2)}` : ""}) ${enter(() => this.body(inner, depth))}`;
      }],
      [1, () => {
        const head = `let ${i} = ${n};`;
        scope.vars.set(i, { mut: false, type: "num" });
        return `${head}\ndo ${enter(() => this.block(inner, depth))} while (--${i} > 0${r.chance(0.3) ? ` && ${this.cond(scope, 2)}` : ""});`;
      }],
      [1.5, () => {
        const src = `for (${r.pick(["let", "const", "var"])} ${i} of ${this.array(scope, 2)}) `;
        inner.vars.set(i, { mut: false, type: "any" });
        return src + enter(() => this.body(inner, depth));
      }],
      [1, () => {
        const src = `for (${r.pick(["let", "const", "var"])} ${i} in ${this.object(scope, 2)}) `;
        inner.vars.set(i, { mut: false, type: "str" });
        return src + enter(() => this.body(inner, depth));
      }],
    ])();
  }

  switch(scope, depth) {
    const r = this.r, inner = new Scope(scope, "block");
    const head = `switch (${this.expr(scope, 2)}) {\n`;
    const n = 1 + r.int(4), dflt = r.chance(0.6) ? r.int(n) : -1;
    let out = head;
    for (let k = 0; k < n; k++) {
      out += k === dflt ? "default:\n" : `case ${this.expr(inner, 1)}:\n`;
      if (r.chance(0.8)) out += this.simple(inner) + "\n";
      if (r.chance(0.3)) out += this.block(inner, depth) + "\n";
      if (r.chance(0.6)) out += "break;\n";
    }
    return out + "}";
  }

  try(scope, depth) {
    const r = this.r, e = this.fresh("e");
    const saved = this.ctx.guarded;
    this.ctx.guarded = true;
    const body = this.block(scope, depth);
    this.ctx.guarded = saved;
    const inner = new Scope(scope, "block");
    const fin = r.chance(0.35);
    const caught = !fin || r.chance(0.6);
    // Without a catch the exception leaves through finally, which is fine.
    const handler = caught ? ` catch (${e}) {\nlogError(${e});\n${this.statements(inner, 1, depth + 1)}\n}` : "";
    return `try ${body}${handler}${fin ? ` finally ${this.block(scope, depth)}` : ""}`;
  }

  labeled(scope, depth) {
    const l = this.fresh("L");
    this.ctx.labels.push(l);
    const body = this.r.chance(0.5) && this.has("loops") ? this.loopOnly(scope, depth) : this.block(scope, depth, 2 + this.r.int(2));
    this.ctx.labels.pop();
    return `${l}: ${body}`;
  }
  loopOnly(scope, depth) {
    const i = this.fresh("i"), inner = new Scope(scope, "block");
    inner.vars.set(i, { mut: false, type: "num" });
    this.ctx.loop++;
    const s = `for (let ${i} = 0; ${i} < 3; ${i}++) ${this.block(inner, depth)}`;
    this.ctx.loop--;
    return s;
  }

  // ---- functions and classes ----
  inFunction(opts, fn) {
    const saved = this.ctx;
    this.nest++;
    this.ctx = { fn: 1, loop: 0, labels: [], args: false, gen: false, isAsync: false, guarded: false, cls: null, ...opts };
    const out = fn();
    this.ctx = saved;
    this.nest--;
    return out;
  }
  params(outer, inner) {
    const r = this.r, out = [];
    const names = NAMES.filter(() => r.chance(0.2)).slice(0, 3);
    // A default value may only use names that are certainly initialised already.
    names.forEach((name) => inner.pending.add(name));
    let simple = true;
    names.forEach((name, k) => {
      let p = name;
      if (r.chance(0.25)) { p = `${name} = ${this.expr(inner, 1)}`; simple = false; }
      else if (this.has("destructure") && r.chance(0.12)) { p = `{ ${r.pick(KEYS)}: ${name} } = {}`; simple = false; }
      else if (this.has("spread") && k === names.length - 1 && r.chance(0.25)) { p = `...${name}`; simple = false; }
      out.push(p);
      inner.pending.delete(name);
      inner.vars.set(name, { mut: true, type: "any" });
    });
    return { src: out.join(", "), simple };
  }
  fnBody(inner, opts) {
    const r = this.r;
    return this.inFunction(opts, () => {
      const body = this.statements(inner, 1 + r.int(3), 2);
      const ret = r.chance(0.75) ? `\nreturn ${this.expr(inner, this.depth())};` : "";
      return `{\n${body}${ret}\n}`;
    });
  }
  fnDecl(scope, name, depth) {
    const inner = new Scope(scope, "fn");
    const { src } = this.params(scope, inner);
    const gen = this.has("generators") && this.r.chance(0.2);
    return `function${gen ? "*" : ""} ${name}(${src}) ${this.fnBody(inner, { args: true, gen })}`;
  }
  fnExpr(scope, d) {
    const r = this.r, inner = new Scope(scope, "fn");
    this.budget -= 2;
    const { src } = this.params(scope, inner);
    if (r.chance(0.55)) {
      if (r.chance(0.6) || this.budget < 0) {
        const e = this.inFunction({ args: this.ctx.args, cls: this.ctx.cls }, () => this.expr(inner, Math.min(d - 1, 2)));
        return `((${src}) => (${e}))`;
      }
      return `((${src}) => ${this.fnBody(inner, { args: this.ctx.args, cls: this.ctx.cls })})`;
    }
    const gen = this.has("generators") && r.chance(0.15);
    if (this.budget < 0) return `(function${gen ? "*" : ""} (${src}) { return ${this.inFunction({ args: true }, () => this.expr(inner, 1))}; })`;
    return `(function${gen ? "*" : ""} (${src}) ${this.fnBody(inner, { args: true, gen })})`;
  }
  // A class from its optional "extends" on. Private members are known while the
  // body is written, so methods can use them.
  // Starts an async function and reports how it ended.
  asyncCall(scope, d) {
    const r = this.r;
    if (this.budget < 0) return this.leaf(scope);
    this.budget -= 4;
    const inner = new Scope(scope, "fn"), { src } = this.params(scope, inner);
    const arrow = r.chance(0.5);
    const body = this.fnBody(inner, arrow ? { isAsync: true, args: this.ctx.args, cls: this.ctx.cls } : { isAsync: true, args: true });
    const fn = arrow ? `(async (${src}) => ${body})` : `(async function (${src}) ${body})`;
    return `(${fn}(${this.args(scope, d - 1)}).then(log, logError), 0)`;
  }
  classTail(scope, d) {
    const r = this.r, parts = [], bases = scope.visible().filter((v) => v.type === "cls");
    this.budget -= 4;
    const derived = this.has("inherit") && bases.length > 0 && r.chance(0.5);
    const head = derived ? `extends ${r.pick(bases).name} ` : "";
    const privs = [];
    if (this.has("private")) {
      for (const name of ["#p", "#q", "#r"]) if (r.chance(0.35)) privs.push({ name, st: r.chance(0.4), kind: r.pick(["field", "field", "method", "accessor"]) });
    }
    const inClass = (st) => ({ cls: { st, derived, privs: [...privs.filter((p) => p.st === st)] } });
    for (const p of privs) {
      const st = p.st ? "static " : "", inner = new Scope(scope, "fn");
      if (p.kind === "field") parts.push(`${st}${p.name} = ${this.inFunction({ fn: 0 }, () => this.expr(scope, 1))};`);
      else if (p.kind === "method") parts.push(`${st}${p.name}(${this.params(scope, inner).src}) ${this.fnBody(inner, { args: true })}`);
      else parts.push(`${st}get ${p.name}() ${this.fnBody(inner, { args: true })}`, `${st}set ${p.name}(v) { log(v); }`);
    }
    const member = () => {
      const inner = new Scope(scope, "fn");
      const isStatic = r.chance(0.4), st = isStatic ? "static " : "", ctx = inClass(isStatic);
      const key = r.chance(0.25) ? `[${this.expr(scope, 1)}]` : r.pick(["x", "y", "z", "m"]);
      return r.weighted([
        [3, () => { const p = this.params(scope, inner); return `${st}${key}(${p.src}) ${this.fnBody(inner, { args: true, ...ctx })}`; }],
        [2, () => `${st}${key} = ${this.inFunction({ fn: 0, ...ctx }, () => this.expr(scope, 2))};`],
        [1, () => `${st}get ${key}() ${this.fnBody(inner, { args: true, ...ctx })}`],
        [1, () => `static { log(${this.inFunction({ fn: 0, ...inClass(true) }, () => this.expr(scope, 2))}); }`],
      ])();
    };
    if (r.chance(0.3)) {
      const inner = new Scope(scope, "fn"), p = this.params(scope, inner);
      const sup = derived ? `super(${this.inFunction({ args: true }, () => this.args(inner, 1))});\n` : "";
      const body = this.inFunction({ args: true, ...inClass(false) }, () => `log(${this.expr(inner, 2)});\nthis.${r.pick(["x", "y"])} = ${this.expr(inner, 1)};`);
      parts.push(`constructor(${p.src}) {\n${sup}${body}\n}`);
    }
    const n = r.int(4);
    for (let k = 0; k < n; k++) parts.push(member());
    return `${head}{\n${parts.join("\n")}\n}`;
  }
  // Something only the inside of a class can say.
  inside(scope, d) {
    const r = this.r, { privs, derived } = this.ctx.cls;
    const options = [() => `this.${r.pick(["x", "y", "z"])}`, () => `(this.${r.pick(["x", "y", "z"])} = ${this.expr(scope, d - 1)})`];
    if (derived) options.push(() => `super.${r.pick(["x", "y", "z"])}`, () => `super.${r.pick(["x", "y", "m"])}?.(${this.args(scope, d - 1)})`);
    for (const p of privs) {
      options.push(() => `(${p.name} in this)`, () => (p.kind === "method" ? `this.${p.name}(${this.args(scope, d - 1)})` : `this.${p.name}`));
      if (p.kind !== "method") {
        options.push(() => `(this.${p.name} ${r.pick(["=", "&&=", "||=", "??="])} ${this.expr(scope, d - 1)})`);
        if (!this.has("bigint")) options.push(() => r.pick([`this.${p.name}++`, `--this.${p.name}`, `(this.${p.name} += ${this.num(scope, d - 1)})`]));
      }
    }
    return r.pick(options)();
  }
  // The left side of a destructuring assignment, writing to things that exist.
  pattern(scope, d) {
    const r = this.r;
    const leaf = () => { const t = d > 1 && r.chance(0.25) ? { src: this.pattern(scope, d - 1), nested: true } : this.target(scope, 1); return t && `${t.src}${t.nested ? ` = ${t.src.startsWith("[") ? "[]" : "{}"}` : r.chance(0.35) ? ` = ${this.expr(scope, 1)}` : ""}`; };
    const items = Array.from({ length: 1 + r.int(3) }, leaf).filter(Boolean);
    if (r.chance(0.5)) return `[${items.map((i) => (r.chance(0.15) ? `, ${i}` : i)).join(", ")}]`;
    return `{ ${items.map((i) => `${r.chance(0.25) ? `[${this.str(scope, 1)}]` : r.pick(KEYS)}: ${i}`).join(", ")} }`;
  }

  // ---- expressions ----
  args(scope, d) {
    const r = this.r, n = r.int(3), out = [];
    for (let k = 0; k < n; k++) out.push((this.has("spread") && r.chance(0.12) ? `...${this.array(scope, 1)}` : this.expr(scope, d - 1)));
    return out.join(", ");
  }
  literal() {
    const r = this.r;
    return r.weighted([
      [5, () => `(${r.pick(NUMBERS)})`],
      [4, () => r.pick(STRINGS)],
      [3, () => `(${r.pick(OTHER)})`],
      [this.has("bigint") ? 1 : 0, () => `(${r.pick(BIGINTS)})`],
    ])();
  }
  leaf(scope, type) {
    const vars = scope.visible();
    const fit = type ? vars.filter((v) => v.type === type) : vars;
    if (fit.length && this.r.chance(0.7)) return this.r.pick(fit).name;
    if (type === "num") return `(${this.r.pick(NUMBERS)})`;
    if (type === "str") return this.r.pick(STRINGS);
    if (type === "bool") return this.r.pick(["true", "false"]);
    return this.literal();
  }
  typed(scope, type, d) {
    if (type === "num") return this.num(scope, d);
    if (type === "str") return this.str(scope, d);
    if (type === "bool") return this.cond(scope, d);
    if (type === "obj") return this.object(scope, d);
    if (type === "arr") return this.array(scope, d);
    if (type === "fn") return this.fnExpr(scope, d);
    return this.expr(scope, d);
  }
  num(scope, d) {
    const r = this.r;
    this.budget -= 0.4;
    if (d <= 0 || this.budget < 0) return this.leaf(scope, "num");
    return r.weighted([
      [2, () => this.leaf(scope, "num")],
      [3, () => `(${this.num(scope, d - 1)} ${r.pick(["+", "-", "*", "%", "&", "|", "^", "<<", ">>", ">>>", "/"])} ${this.num(scope, d - 1)})`],
      [2, () => `(${r.pick(["-", "+", "~"])}${this.expr(scope, d - 1)})`],
      [1, () => `(${this.base(scope, d - 1)}).length`],
      [this.has("methods") ? 2 : 0, () => r.pick([
        () => `Math.${r.pick(["max", "min"])}(${this.num(scope, d - 1)}, ${this.num(scope, d - 1)})`,
        () => `Math.${r.pick(["floor", "ceil", "round", "trunc", "abs", "sign", "clz32", "fround", "imul"])}(${this.num(scope, d - 1)})`,
        () => `(${this.str(scope, d - 1)}).${r.pick(["indexOf", "lastIndexOf", "charCodeAt", "codePointAt"])}(${this.leaf(scope)})`,
        () => `Number(${this.expr(scope, d - 1)})`,
        () => `parseInt(${this.str(scope, d - 1)}${r.chance(0.3) ? ", " + r.pick(["0", "2", "10", "16", "36"]) : ""})`,
        () => `parseFloat(${this.str(scope, d - 1)})`,
      ])()],
    ])();
  }
  str(scope, d) {
    const r = this.r;
    this.budget -= 0.4;
    if (d <= 0 || this.budget < 0) return this.leaf(scope, "str");
    return r.weighted([
      [2, () => this.leaf(scope, "str")],
      [2, () => `(${this.str(scope, d - 1)} + ${this.expr(scope, d - 1)})`],
      [this.has("template") ? 2 : 0, () => `\`${r.pick(["", "a", "\\n", "$", "\\\\", "{"])}\${${this.leaf(scope, r.pick(["num", "str", "bool"]))}}${r.pick(["", "b", "\\`", "$", "}"])}\``],
      [1, () => `(typeof ${this.expr(scope, d - 1)})`],
      [this.has("methods") ? 3 : 0, () => r.pick([
        () => `(${this.str(scope, d - 1)}).${r.pick(["slice", "substring", "charAt", "at", "repeat", "padStart"])}(${r.pick(["0", "1", "2", "-1", "", "NaN", "1.5"])})`,
        () => `(${this.str(scope, d - 1)}).${r.pick(["toUpperCase", "toLowerCase", "trim", "toString", "trimStart"])}()`,
        () => `(${this.str(scope, d - 1)}).${r.pick(["replace", "replaceAll", "concat"])}(${this.leaf(scope, "str")}, ${this.leaf(scope, "str")})`,
        () => `(${this.array(scope, d - 1)}).join(${this.leaf(scope, "str")})`,
        () => `String(${this.leaf(scope, r.pick(["num", "str", "bool"]))})`,
        () => `(${this.num(scope, d - 1)}).toString(${r.pick(["", "2", "16", "10"])})`,
        () => `String.fromCharCode(${this.num(scope, d - 1)})`,
      ])()],
    ])();
  }
  cond(scope, d) {
    const r = this.r;
    this.budget -= 0.4;
    if (d <= 0 || this.budget < 0) return this.leaf(scope, "bool");
    return r.weighted([
      [1, () => this.leaf(scope, "bool")],
      [2, () => `(!${this.expr(scope, d - 1)})`],
      [1, () => `(!!${this.expr(scope, d - 1)})`],
      [4, () => `(${this.expr(scope, d - 1)} ${r.pick(["==", "!=", "===", "!==", "<", ">", "<=", ">="])} ${this.expr(scope, d - 1)})`],
      [this.has("typeofs") ? 2 : 0, () => `(typeof ${this.expr(scope, d - 1)} ${r.pick(["==", "!=", "===", "!==", "<", ">"])} ${r.pick(['"undefined"', '"object"', '"function"', '"number"', '"string"', '"u"'])})`],
      [2, () => `(${this.cond(scope, d - 1)} ${r.pick(["&&", "||"])} ${this.cond(scope, d - 1)})`],
      [this.has("compare") ? 1 : 0, () => `(${this.leaf(scope, "str")} in ${this.object(scope, d - 1)})`],
      [this.has("compare") ? 0.7 : 0, () => `(${this.expr(scope, d - 1)} instanceof ${r.pick(["Object", "Array", "Function", "Number"])})`],
      [this.has("methods") ? 1 : 0, () => r.pick([() => `Array.isArray(${this.expr(scope, d - 1)})`, () => `Object.is(${this.expr(scope, d - 1)}, ${this.expr(scope, d - 1)})`,
        () => `isNaN(${this.num(scope, d - 1)})`, () => `(${this.str(scope, d - 1)}).${r.pick(["includes", "startsWith", "endsWith"])}(${this.leaf(scope, "str")})`,
        () => `Boolean(${this.expr(scope, d - 1)})`])()],
      [this.has("regex") ? 0.7 : 0, () => `/${r.pick(["a", "^$", "\\d+", "[/]", "\\/", "."])}/${r.pick(["", "i", "u"])}.test(${this.str(scope, d - 1)})`],
    ])();
  }
  array(scope, d) {
    const r = this.r, n = r.int(4), out = [];
    for (let k = 0; k < n; k++) out.push(this.has("spread") && r.chance(0.15) ? `...${d > 0 ? this.array(scope, d - 1) : "[1, 2]"}` : r.chance(0.05) ? "" : this.expr(scope, d - 1));
    const base = `[${out.join(", ")}${n && out.at(-1) === "" ? "," : ""}]`;
    if (d > 0 && this.has("methods") && r.chance(0.2)) {
      return `${base}.${r.pick([() => `map(${this.fnExpr(scope, 1)})`, () => `filter(${this.fnExpr(scope, 1)})`, () => `concat(${this.expr(scope, d - 1)})`, () => `slice(${r.pick(["0", "1", "-1"])})`])()}`;
    }
    return base;
  }
  object(scope, d) {
    const r = this.r, n = r.int(4), out = [];
    const key = () => r.weighted([[4, () => r.pick(KEYS)], [1, () => r.pick(['"a b"', '"__proto__x"', '""', '"-1"', "1.5", "1e3"])], [1, () => `[${this.expr(scope, d - 1)}]`]])();
    for (let k = 0; k < n; k++) {
      const inner = new Scope(scope, "fn");
      out.push(r.weighted([
        [5, () => `${key()}: ${this.expr(scope, d - 1)}`],
        [this.has("spread") ? 1 : 0, () => `...${this.expr(scope, d - 1)}`],
        [this.has("getters") && this.budget > 0 ? 1.2 : 0, () => { this.budget -= 3; return `get ${key()}() ${this.fnBody(inner, { args: true })}`; }],
        [this.has("getters") && this.budget > 0 ? 0.6 : 0, () => { this.budget -= 3; inner.vars.set("p", { mut: true, type: "any" }); return `set ${key()}(p) ${this.fnBody(inner, { args: true })}`; }],
        [this.budget > 0 ? 0.8 : 0, () => { this.budget -= 3; const p = this.params(scope, inner); return `${key()}(${p.src}) ${this.fnBody(inner, { args: true })}`; }],
      ])());
    }
    return `({ ${out.join(", ")} })`;
  }
  // Something that can usually be read from without throwing.
  base(scope, d) {
    const r = this.r;
    if (r.chance(0.07)) return this.expr(scope, d);
    const vars = scope.visible().filter((v) => ["obj", "arr", "str", "fn", "cls"].includes(v.type));
    if (vars.length && r.chance(0.6)) return r.pick(vars).name;
    return r.pick([() => this.object(scope, d), () => this.array(scope, d), () => this.str(scope, d)])();
  }
  target(scope, d) {
    const r = this.r, vars = scope.visible(), muts = vars.filter((v) => v.mut);
    const objs = vars.filter((v) => v.type === "obj" || v.type === "arr");
    if (objs.length && (r.chance(0.35) || !muts.length)) {
      return { src: `${r.pick(objs).name}${r.chance(0.8) ? `.${r.pick(["x", "y", "z"])}` : `[${this.str(scope, d - 1)}]`}`, type: "any" };
    }
    if (!muts.length) return null;
    const v = r.pick(muts);
    return { src: v.name, type: v.type };
  }
  assign(scope, d) {
    const r = this.r, t = this.target(scope, d);
    if (!t) return `log(${this.expr(scope, d)})`;
    const open = t.type === "any" || t.type === "num";
    if (this.has("assignOps") && r.chance(0.5)) {
      if (open && r.chance(0.35)) return r.pick([`${t.src}++`, `${t.src}--`, `++${t.src}`, `--${t.src}`]);
      const op = r.pick(open ? ["+=", "-=", "*=", "|=", "&=", "^=", "<<=", ">>=", ">>>=", "&&=", "||=", "??="] : ["&&=", "||=", "??="]);
      return `${t.src} ${op} ${this.typed(scope, t.type, d - 1)}`;
    }
    return `${t.src} = ${this.typed(scope, t.type, d - 1)}`;
  }
  expr(scope, d) {
    const r = this.r;
    this.budget -= 0.4;
    if (d <= 0 || this.budget < 0) return this.leaf(scope);
    const w = (f, n) => (this.has(f) ? n : 0);
    return r.weighted([
      [3, () => this.leaf(scope)],
      [2.5, () => this.num(scope, d)],
      [2, () => this.str(scope, d)],
      [2, () => this.cond(scope, d)],
      [2, () => `(${this.expr(scope, d - 1)} ${r.pick(["&&", "||"])} ${this.expr(scope, d - 1)})`],
      [1, () => `(${this.expr(scope, d - 1)} ?? ${this.expr(scope, d - 1)})`],
      [2, () => `(${this.cond(scope, d - 1)} ? ${this.expr(scope, d - 1)} : ${this.expr(scope, d - 1)})`],
      [1.2, () => `(${this.expr(scope, d - 1)} + ${this.expr(scope, d - 1)})`],
      [1.2, () => `log(${this.expr(scope, d - 1)})`],
      [1.5, () => `(${this.assign(scope, d)})`],
      [1, () => this.object(scope, d)],
      [1, () => this.array(scope, d)],
      [w("closures", 1), () => this.fnExpr(scope, d)],
      [w("iife", 1), () => `${this.fnExpr(scope, d)}(${this.args(scope, d)})`],
      [1.5, () => {
        const fns = scope.visible().filter((v) => v.type === "fn");
        return fns.length ? `${r.pick(fns).name}(${this.args(scope, d)})` : this.leaf(scope);
      }],
      [1.5, () => `(${this.base(scope, d - 1)})${this.has("optional") && r.chance(0.5) ? "?." : "."}${r.pick(["x", "y", "z", "length"])}`],
      [0.8, () => `(${this.base(scope, d - 1)})${this.has("optional") && r.chance(0.5) ? "?." : ""}[${this.expr(scope, d - 1)}]`],
      [w("optional", 0.6), () => `(${this.expr(scope, d - 1)})?.${r.pick(["x", "y", "z"])}?.(${this.args(scope, d - 1)})`],
      [this.ctx.cls ? 2.5 : 0, () => this.inside(scope, d)],
      [w("patterns", 0.9), () => { const p = this.pattern(scope, 2); return p.startsWith("[") ? `(${p} = ${this.array(scope, d - 1)})` : `(${p} = ${this.object(scope, d - 1)})`; }],
      [w("tagged", 0.5), () => `((s, ...v) => log([...s, ...s.raw, ...v]))\`${r.pick(["", "a", "\\n", "\\u0041"])}\${${this.expr(scope, d - 1)}}${r.pick(["", "b"])}\``],
      [w("classes", 0.8), () => { const c = scope.visible().filter((v) => v.type === "cls"); const m = r.pick(["x", "y", "z", "m"]); return c.length ? r.pick([`new ${r.pick(c).name}().${m}`, `new ${r.pick(c).name}().${m}?.()`, `${r.pick(c).name}.${m}`]) : this.leaf(scope); }],
      [this.ctx.isAsync ? 2 : 0, () => `(await ${r.pick([() => this.expr(scope, d - 1), () => `Promise.resolve(${this.expr(scope, d - 1)})`])()})`],
      [w("async", 0.8), () => this.asyncCall(scope, d)],
      [w("sequences", 1), () => `(${this.expr(scope, d - 1)}, ${this.expr(scope, d - 1)})`],
      [0.5, () => `(void ${this.expr(scope, d - 1)})`],
      [w("delete", 0.5), () => { const o = scope.visible().filter((v) => v.type === "obj"); return o.length ? `(delete ${r.pick(o).name}.${r.pick(["x", "y", "z"])})` : this.leaf(scope); }],
      [this.has("arguments") && this.ctx.args ? 1 : 0, () => r.pick(["arguments.length", "arguments[0]", "arguments[1]", "[...arguments]"])],
      [this.ctx.args && this.has("newTarget") ? 0.3 : 0, () => "(typeof new.target)"],
      [w("classes", 0.5), () => { const c = scope.visible().filter((v) => v.type === "cls"); return c.length ? `new ${r.pick(c).name}(${this.args(scope, d - 1)})` : `(class ${this.budget > 0 ? this.classTail(scope, d) : "{}"})`; }],
      [w("generators", 0.5), () => { const f = scope.visible().filter((v) => v.type === "fn"); return f.length ? `[...${r.pick(f).name}(${this.args(scope, 1)})]` : this.leaf(scope); }],
    ])();
  }
}

export const generate = (seed) => new Generator(seed).program();
