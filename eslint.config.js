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
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is banned.',
  },
  {
    selector: "Property[key.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is banned.',
  },
  {
    selector: "CallExpression[callee.property.name=/^(insertAdjacentHTML|writeln)$/]",
    message: 'insertAdjacentHTML/document.write are banned.',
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

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-restricted-syntax': ['error', ...dangerousSyntax],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    languageOptions: { globals: { ...globals.es2021 } },
    rules: { 'no-restricted-syntax': ['error', ...dangerousSyntax, ...coreOnlySyntax] },
  },
  {
    files: ['src/core/**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...dangerousSyntax] },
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
