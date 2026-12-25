// Gives a program log() and logError(), and turns what it reports into text.
// Self-contained, so that it can also be pasted into another engine.
export function recorder(g, max) {
  // Minifiers may change a function's source text, so programs never see it.
  g.Function.prototype.toString = function () { return "fn"; };
  function show(v, depth) {
    if (v === null) return "null";
    switch (typeof v) {
      case "number": return Object.is(v, -0) ? "-0" : String(v);
      case "string": return JSON.stringify(v);
      case "bigint": return `${v}n`;
      case "function": return "fn";
      case "symbol": return "symbol";
      case "object": break;
      default: return String(v);
    }
    if (depth > 3) return "...";
    if (v instanceof Error) return v.name;
    const keys = Object.keys(v).slice(0, 30).map((k) => {
      const d = Object.getOwnPropertyDescriptor(v, k);
      return `${JSON.stringify(k)}:${"value" in d ? show(d.value, depth + 1) : "accessor"}`;
    });
    return Array.isArray(v) ? `[${v.length}|${keys.join(",")}]` : `{${keys.join(",")}}`;
  }
  const say = (s) => { if (g.__lines.length < max) g.__lines.push(s); };
  g.__lines = [];
  g.__flags = new Set();
  g.__fail = (tag, e) => {
    const name = e instanceof Error ? e.name : show(e, 0);
    g.__flags.add(name);
    say(`${tag} ${name}`);
  };
  g.log = (v) => { say(show(v, 0)); return v; };
  g.logError = (e) => g.__fail("caught", e);
}
