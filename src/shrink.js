// Cuts a failing program down while the failure stays.
import { parse } from "acorn";
import { walk } from "./check.js";

const isExpr = (n) => /Expression$|Literal$|^Identifier$/.test(n.type) && n.type !== "ParenthesizedExpression";
const isStmt = (n) => /Statement$|Declaration$/.test(n.type);
const LISTS = { body: 1, params: 1, arguments: 1, elements: 1, properties: 1, cases: 1, consequent: 1, declarations: 1, expressions: 1 };

// Every smaller version worth trying for one node, as [start, end, text].
function edits(node, parent, key, code) {
  const out = [], src = (n) => code.slice(n.start, n.end);
  const put = (text) => { if (text.length < node.end - node.start) out.push([node.start, node.end, text]); };
  if (Array.isArray(parent?.[key]) && LISTS[key]) {
    const list = parent[key], i = list.indexOf(node);
    if (["params", "arguments", "elements", "properties", "declarations"].includes(key)) {
      const nextNode = list.slice(i + 1).find(Boolean), prev = list.slice(0, i).findLast(Boolean);
      if (nextNode) out.push([node.start, nextNode.start, ""]);
      else if (prev) out.push([prev.end, node.end, ""]);
      else out.push([node.start, node.end, ""]);
    } else put("");
  }
  if (isStmt(node) && parent) {
    // Jump straight to code buried in functions, classes and blocks.
    const inside = [];
    walk(node, (c) => { if (c !== node && (c.type === "BlockStatement" || c.type === "StaticBlock") && c.body.length) inside.push(c); });
    for (const c of inside.reverse().slice(0, 25)) put(c.body.map(src).join("\n"));
    walk(node, (c, p) => { if (c !== node && p === node && isStmt(c)) { put(src(c)); if (c.type === "BlockStatement") put(c.body.map(src).join("\n")); } });
    if (node.type === "BlockStatement" && isStmt(parent)) put(node.body.map(src).join("\n") || ";");
    if (node.type === "BlockStatement" && node.body.length === 1) put(src(node.body[0]));
    if (node.type === "IfStatement") { put(`${src(node.test)};`); if (node.alternate) put(code.slice(node.start, node.consequent.end)); }
    if (node.type === "TryStatement" && node.finalizer && node.handler) { put(code.slice(node.start, node.handler.end)); put(`try ${src(node.block)} finally ${src(node.finalizer)}`); }
    if (node.type === "SwitchStatement") for (const c of node.cases) put(c.consequent.map(src).join("\n"));
    for (const k of ["expression", "argument", "discriminant", "init"]) if (node[k]?.type) put(`${src(node[k])};`);
    if (node.type === "ReturnStatement" && node.argument) put("return;");
    if (node.type === "VariableDeclaration" && key !== "left") for (const d of node.declarations) if (d.init) { put(`${src(d.init)};`); put(`${node.kind} ${src(d.id)};`); }
  } else if (isExpr(node) && parent && !["key", "property", "id", "params", "label"].includes(key)) {
    const kids = [];
    walk(node, (c, p) => { if (c !== node && isExpr(c) && (p === node || p.type === "SpreadElement" || p.type === "Property" || p.type === "TemplateLiteral" || p.type === "ReturnStatement")) kids.push(c); });
    for (const c of kids) { put(src(c)); put(`(${src(c)})`); }
    for (const t of ["0", "1", '""', "{}", "[]", "x=>x"]) if (node.type !== "Identifier") put(t === "{}" ? "({})" : t);
    if (node.type === "CallExpression" && /Function/.test(node.callee.type) && node.callee.body.type === "BlockStatement" && parent.type === "ExpressionStatement") out.push([parent.start, parent.end, node.callee.body.body.map(src).join("\n")]);
    if (node.type === "FunctionExpression" && node.generator) put(src(node).replace("*", ""));
  } else if (node.type === "AssignmentPattern") put(src(node.left));
  else if (node.type === "CatchClause" && node.param) put(`catch ${src(node.body)}`);
  if ((parent?.type !== undefined) && node.start > 0) {
    // Drop parentheses the program writer added everywhere.
    let a = node.start - 1, b = node.end;
    while (/\s/.test(code[a])) a--;
    while (/\s/.test(code[b])) b++;
    if (code[a] === "(" && code[b] === ")") out.push([a, b + 1, src(node)], [a, b + 1, ` ${src(node)}`]);
  }
  return out;
}

export async function shrink(code, stillBad, { seconds = 60 } = {}) {
  const stop = Date.now() + seconds * 1000, tried = new Set();
  let changed = true;
  const parses = (c) => { try { return parse(c, { ecmaVersion: "latest" }); } catch { return null; } };
  while (changed && Date.now() < stop) {
    changed = false;
    // Largest pieces first; after a success carry on from the same place.
    for (let at = 0; ;) {
      const nodes = [];
      walk(parses(code), (n, p, k) => nodes.push([n, p, k]));
      nodes.sort((a, b) => (b[0].end - b[0].start) - (a[0].end - a[0].start));
      let hit = false;
      for (; at < nodes.length && !hit; at++) {
        for (const [s, e, text] of edits(...nodes[at], code)) {
          const next = code.slice(0, s) + text + code.slice(e);
          if (next.length >= code.length || tried.has(next)) continue;
          tried.add(next);
          if (Date.now() > stop) return tidy(code);
          if (!parses(next)) continue;
          if (await stillBad(next)) { code = next; hit = changed = true; break; }
        }
      }
      if (!hit) break;
      at = Math.max(0, at - 3);
    }
  }
  return tidy(code);
}

const tidy = (code) => code.replace(/\{\s*\n\s*\}/g, "{}").replace(/\{  \}/g, "{}").replace(/\n\s*\n+/g, "\n").trim();
