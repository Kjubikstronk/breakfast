// Shrinking leaves the lines flat, so this puts the indentation back for reading.
// Brackets opened on the same line count as one step.
export function indent(code) {
  const open = [];
  return code.split("\n").map((line, i) => {
    const text = line.trim(), bare = text.replace(/"(?:[^"\\]|\\.)*"/g, "");
    let inside = false, depth = 0;
    const measure = () => { inside = true; depth = new Set(open).size; };
    for (const c of bare) {
      if ("([{".includes(c)) { if (!inside) measure(); open.push(i); }
      else if (")]}".includes(c)) open.pop();
      else if (!inside) measure();
    }
    if (!inside) measure();
    return "  ".repeat(depth) + text;
  }).join("\n");
}
