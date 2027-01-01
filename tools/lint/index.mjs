// typescript-eslint does not support TypeScript 7 yet, which the rest of the repo uses, so this folder
// has a TypeScript 6 for it. npm puts some of its parts (ts-api-utils) at the root, where they would
// find TypeScript 7: while ESLint runs, `typescript` always means the one here. Once typescript-eslint
// supports the root's TypeScript this folder can go, and eslint.config.mjs can import it directly.
import { registerHooks } from 'node:module';

const typescript = import.meta.resolve('typescript');
registerHooks({
  resolve: (name, context, next) => (name === 'typescript' ? { url: typescript, format: 'commonjs', shortCircuit: true } : next(name, context)),
});

export default (await import('typescript-eslint')).default;
