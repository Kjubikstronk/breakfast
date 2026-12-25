![Breakfast: breaks the tools that build the web](media/banner.png)

Breakfast writes random JavaScript programs, runs each one, lets a tool rewrite it, and runs the result. If the two disagree, it cuts the program down to the few lines that matter.

```sh
npx github:Kjubikstronk/breakfast
```

That hunts in esbuild and Terser for 30 seconds. Or [break Terser in your browser](https://kjubikstronk.github.io/breakfast/), with nothing to install.

![A five second hunt in Rollup that finds three programs it breaks](media/hunt.gif)

Rollup really does that. A string with half an emoji in it counts as empty, so the code behind the `if` disappears. It's [reported](https://github.com/rollup/rollup/issues/6834).

## What it has found

- **V8**, in Chrome and Node: [getters end up in the wrong order after a spread](https://issues.chromium.org/issues/600398823)
- **Rollup**: [deletes code behind a string with half an emoji](https://github.com/rollup/rollup/issues/6834)
- **esbuild**: [turns half an emoji into garbage](https://github.com/evanw/esbuild/issues/4711)
- **Terser**: [reads a regular expression after await as a division](https://github.com/terser/terser/issues/1842)
- **Babel**: [can't build a method with rest arguments next to a constant of the same name](https://github.com/babel/babel/issues/18992)
- **Babel**: [breaks a class with a computed key in a loop head](https://github.com/babel/babel/issues/18993)
- **Babel**: [loses a private field when the class is a default argument](https://github.com/babel/babel/issues/18997)
- **Babel**: [can't build a private method inside a for...of list](https://github.com/babel/babel/issues/18998)

The [trophy wall](https://kjubikstronk.github.io/breakfast/) shows the code for each. `node wall/verify.js` replays them all.

## Hunt in your own tool

Give it a file that exports a function from code to code:

```js
// my-tool.js
import { minify } from "./minify.js";
export default (code) => minify(code);
```

```sh
npx github:Kjubikstronk/breakfast ./my-tool.js
```

These work by name, using the version in your project:

| | |
| --- | --- |
| Shrinking | `esbuild` `terser` `swc` `oxc` `uglify` |
| Bundling | `rollup` `rolldown` |
| Older browsers | `babel-ie11` `babel-chrome60` `swc-es5` `oxc-es2015` `esbuild-es2015` `typescript-es2015` |
| Formatting | `prettier` |

Bugs land in `./bugs`, and the exit code is 1 when there are any. `--seconds` sets how long it hunts, and `--seed` repeats a run.

## Every night

This GitHub workflow hunts for five minutes a night with new programs each time. A find fails the run, and the program is in its summary.

```yaml
on:
  schedule:
    - cron: "0 3 * * *"
  workflow_dispatch:
jobs:
  breakfast:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - run: npm ci
      - uses: Kjubikstronk/breakfast@main
        with:
          target: ./my-tool.js
```

## What counts as a bug

The output doesn't parse, crashes, never ends, or reports something else than the original did. Programs never look at function names or source text, never read a variable before its declaration, and are thrown away if they end in a built-in error, because minifiers don't promise to keep those.

QuickJS, a second JavaScript engine, checks every wrong answer. If it sees no difference and already disagrees with Node about the original program, the bug is marked as a likely engine bug instead of the tool's.

## Before you report one

Search the project's tracker first. Many of these are known. Read the project's rules too: SWC wants bugs found this way in [swc-ai-issues](https://github.com/swc-project/swc-ai-issues), and Babel and Oxc ask you to say when AI helped.

## Limits

It needs Node 22 or newer. The programs are plain scripts: no imports, TypeScript or JSX yet. Code inside a tool's own unsafe options isn't tested.

## Similar tools

[eslump](https://github.com/lydell/eslump) makes random JavaScript for testing parsers and printers, and you write the check. [TransFuzz](https://github.com/clhiker/TransFuzz) is a research tool that mutates existing code to test transpilers.

## License

MIT. Built by Miodrag Obradovic with help from Claude.
