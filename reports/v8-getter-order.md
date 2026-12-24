# Draft for issues.chromium.org (sent 2026-12-24: https://issues.chromium.org/issues/600398823)

Where: https://issues.chromium.org/issues/new, type Bug, component V8 (Blink>JavaScript>Language if it asks)

## Title

Getters and setters after a leading object spread are defined last, so key order is wrong

## Text

```js
Reflect.ownKeys({ ...{}, get a() {}, b: 1 });
```

Expected: `["a", "b"]`
Actual: `["b", "a"]`

Without the spread the order is right. It's visible in JSON too:

```js
JSON.stringify({ ...{}, get a() { return 1; }, b: 2 });
// {"b":2,"a":1}, should be {"a":1,"b":2}
```

The spec defines the properties one by one in source order (PropertyDefinitionEvaluation), and OrdinaryOwnPropertyKeys lists string keys in creation order. QuickJS gives `a, b`.

It happens when the literal starts with a spread, and a getter or setter with a plain name comes before a plain data property or method. With a computed name (`get ["a"]() {}`) the order is right.

From reading the source, this looks like `BytecodeGenerator::VisitObjectLiteral`. In the first loop, accessors go into `accessor_table` and are defined after the loop. That's fine when the boilerplate map already has the keys in order. When `clone_object_spread` is true there's no boilerplate, so the data properties are added first. I haven't tried a fix.

Seen in Chrome 159.0.8154.112, Node 22 (V8 12.4.254.21) and Node 27 alpha (V8 15.6.75.60). The code on main today still looks the same.

I found it with a fuzzer I'm building that compares programs before and after a minifier rewrites them. AI (Claude) helped build the fuzzer and write this report.
