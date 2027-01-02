// Rules that find mistakes, never style. A rule that mostly fires on code that is fine is turned off
// here rather than the code bent to it.
import js from '@eslint/js';
import tseslint from '@proxytable/lint';

const node = ['Buffer', 'URL', 'WebSocket', 'clearTimeout', 'console', 'fetch', 'process', 'setTimeout'];

export default tseslint.config(
  { ignores: ['**/dist/', 'release/', '.claude/', 'packages/desktop/src-tauri/', 'packages/shared/fixtures/', 'packages/shared/src/progress/items.ts'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ['**/*.mjs'], languageOptions: { globals: Object.fromEntries(node.map((name) => [name, 'readonly'])) } },
  {
    rules: {
      // All of these fired only on code that is meant as it is.
      'no-control-regex': 'off',
      'no-useless-assignment': 'off',
      'no-useless-escape': 'off',
      'preserve-caught-error': 'off',
      'prefer-const': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-this-alias': 'off',
      '@typescript-eslint/no-unsafe-function-type': 'off',
      // It cannot allow `if (x) (a = 1), (b = 2);`, so only a forgotten call or a comparison is looked for.
      '@typescript-eslint/no-unused-expressions': 'off',
      'no-restricted-syntax': ['error', {
        selector: 'ExpressionStatement > :matches(Identifier, MemberExpression, BinaryExpression).expression',
        message: 'This statement does nothing: a call or an assignment is missing.',
      }],
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
    },
  },
  {
    // The rules that need types read each package as its tsconfig files do.
    files: ['packages/*/src/**/*.ts'],
    languageOptions: { parserOptions: { project: ['packages/*/tsconfig.json', 'packages/*/tsconfig.test.json'], tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      // An async function as an event handler is fine; a promise as a condition is not.
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
    },
  },
  {
    // Left-over imports in the tests of the other packages. Worth turning on there one day.
    files: ['**/*.test.ts'],
    ignores: ['packages/rules/**'],
    rules: { '@typescript-eslint/no-unused-vars': 'off' },
  },
  { files: ['**/*.test.ts'], rules: { 'no-sparse-arrays': 'off' } },
  // `case 'phaseOut'` stands twice, with the same outcome.
  { files: ['packages/rules/src/text/compile.ts'], rules: { 'no-duplicate-case': 'off' } },
  // `false ? 'gain' : 'gains'`, and a switch whose other cases are answered after it.
  { files: ['packages/rules/src/text/explain.ts'], rules: { 'no-constant-condition': 'off', '@typescript-eslint/switch-exhaustiveness-check': 'off' } },
);
