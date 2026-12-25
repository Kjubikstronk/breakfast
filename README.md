# Breakfast

Breaks the tools that build the web.

Breakfast writes random JavaScript programs, runs each one, lets a tool rewrite it, and runs the result. If the two disagree, it cuts the program down to the few lines that matter.

```sh
git clone https://github.com/Kjubikstronk/breakfast
cd breakfast
npm install
node src/cli.js esbuild --seconds 60
node src/cli.js ./my-tool.js
```

`my-tool.js` exports a function that takes code and returns code:

```js
import { minify } from "./minify.js";
export default (code) => minify(code);
```

It knows these by name, if they're installed: `esbuild`, `terser`, `swc`, `oxc` and `uglify` for shrinking, `prettier` for formatting, `rollup` and `rolldown` for bundling, and `babel-ie11`, `babel-chrome60`, `swc-es5`, `oxc-es2015`, `esbuild-es2015` and `typescript-es2015` for translating to older browsers. Bugs land in `./bugs`, and the exit code is 1 when there are any, so it works in CI. `--seed` repeats a run.

## What it has found

- [Chrome's engine puts getters in the wrong order after a spread](https://issues.chromium.org/issues/600398823)
- [Babel can't build a method with rest arguments next to a constant of the same name](https://github.com/babel/babel/issues/18992)
- [Babel breaks a class with a computed key in a loop head](https://github.com/babel/babel/issues/18993)
- [esbuild turns half an emoji into garbage](https://github.com/evanw/esbuild/issues/4711)
- [Babel loses a private field when the class is a default argument](https://github.com/babel/babel/issues/18997)
- [Babel can't build a private method inside a for...of list](https://github.com/babel/babel/issues/18998)
- [Terser reads a regular expression after await as a division](https://github.com/terser/terser/issues/1842)

`node wall/verify.js` replays these and every other bug on the trophy wall.

## What counts as a bug

The output doesn't parse, crashes, never ends, or reports something else than the original did. Programs never look at function names or source text, never read a variable before its declaration, and are thrown away if they end in a built-in error, because minifiers don't promise to keep those.

QuickJS, a second JavaScript engine, checks every wrong answer. If it sees no difference and already disagrees with Node about the original program, the bug is marked as a likely engine bug instead of the tool's.

## Before you report one

Search the project's tracker first. Many of these are known. Read the project's rules too: SWC wants bugs found this way in [swc-ai-issues](https://github.com/swc-project/swc-ai-issues), and Babel and Oxc ask you to say when AI helped.

## Similar tools

[eslump](https://github.com/lydell/eslump) makes random JavaScript for testing parsers and printers, and you write the check. [TransFuzz](https://github.com/clhiker/TransFuzz) is a research tool that mutates existing code to test transpilers.

## Limits

It needs Node 22 or newer. The programs are plain scripts: no modules, TypeScript or JSX yet. Code inside a tool's own unsafe options isn't tested.

## License

MIT. Built by Miodrag Obradovic with help from Claude.
