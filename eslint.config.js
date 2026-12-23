import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const dangerousSyntax = [
  {
    selector: "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]",
    message: 'innerHTML/outerHTML are banned. Build DOM with textContent or React.',
  },
  {
    selector: "AssignmentExpression[left.property.value=/^(innerHTML|outerHTML)$/]",
    message: 'innerHTML/outerHTML are banned. Build DOM with textContent or React.',
  },
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is banned.',
  },
  {
    selector: "Property[key.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is banned.',
  },
  {
    selector: "CallExpression[callee.property.name=/^(insertAdjacentHTML|setHTMLUnsafe|createContextualFragment)$/]",
    message: 'Parsing strings as HTML is banned. Build DOM with textContent or React.',
  },
  {
    selector: "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]",
    message: 'document.write is banned.',
  },
  { selector: "CallExpression[callee.name='eval']", message: 'eval is banned.' },
  { selector: "NewExpression[callee.name='Function']", message: 'new Function is banned.' },
  { selector: "CallExpression[callee.name='Function']", message: 'Function() is banned.' },
];

const coreOnlySyntax = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'src/core must not read the clock: take "now" or "today" as a parameter.',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'src/core must not read the clock: take "now" or "today" as a parameter.',
  },
  {
    selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
    message: 'src/core must not use Math.random: inject an id/random source.',
  },
  {
    selector: "CallExpression[callee.property.name='randomUUID']",
    message: 'src/core must not generate ids: inject an id factory.',
  },
];

const testOnlySyntax = [
  {
    selector: "ExpressionStatement > CallExpression[callee.object.name='fc'][callee.property.name='assert']",
    message:
      'fc.assert returns a promise in fast-check 5: write "await fc.assert(...)" (or return it), or a failing property passes.',
  },
];

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules', 'playwright-report', 'test-results', '.claude'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser }, parserOptions: { tsconfigRootDir: import.meta.dirname } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-restricted-syntax': ['error', ...dangerousSyntax],
    },
  },
  {
    // Catches eval reached through window/globalThis and string timers too.
    files: ['**/*.{ts,tsx,js,mjs}'],
    rules: { 'no-eval': ['error', { allowIndirect: false }], 'no-implied-eval': 'error', 'no-new-func': 'error' },
  },
  {
    files: ['src/core/**/*.ts'],
    languageOptions: { globals: { ...globals.es2021 } },
    rules: {
      'no-restricted-syntax': ['error', ...dangerousSyntax, ...coreOnlySyntax],
      // The core is pure: no UI, storage or app-state imports (tsconfig.core.json bans DOM types).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^(react|react-dom)(/|$)', message: 'src/core must not import React.' },
            {
              regex: '(^|/)(ui|state|features|storage|diag)(/|$)',
              message: 'src/core must not import app, UI or storage modules.',
            },
          ],
        },
      ],
    },
  },
  {
    // Tests and their fixtures: the clock/id bans do not apply, but a property
    // test must be awaited (fast-check 5 reports a failure by rejecting).
    files: ['src/**/*.test.{ts,tsx}', 'src/core/__spec__/**', 'src/core/test-support/**'],
    rules: { 'no-restricted-syntax': ['error', ...dangerousSyntax, ...testOnlySyntax] },
  },
  {
    files: ['*.config.{ts,js}', 'vite-plugins/**', 'e2e/**', 'scripts/**'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['public/sw.js', 'sw/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
);
