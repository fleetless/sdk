// SPDX-License-Identifier: MIT
/**
 * The Fleetless coding rules a tool can check, and nothing else: no
 * recommended preset. Today's violations sit in `eslint-suppressions.json`;
 * `pnpm lint` passes unpruned suppressions, so a fix never turns it red, and
 * the baseline is pruned in a pull request of its own.
 *
 * The size rules keep ESLint's default counting (every line, blank or
 * comment): `scripts/ceiling.mjs` reads their limits from here and measures
 * with the same rules.
 */
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

const TS = ['**/*.ts', '**/*.mts', '**/*.cts']
const JS = ['**/*.js', '**/*.mjs', '**/*.cjs']
const TESTS = ['test/**', '**/*.test.*']

// A double cast forces any shape through; outside data is parsed with its schema.
const DOUBLE_CAST = {
  selector: "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']",
  message: 'No `as unknown as`: parse outside data with its zod schema.',
}

export default defineConfig(
  // `.github/release/` is the release library every component repository
  // carries as the same copy.
  globalIgnores(['dist/', '.github/']),
  {
    files: [...TS, ...JS],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      // Sizes for new and touched code.
      'max-lines': ['error', { max: 600 }],
      'max-lines-per-function': ['error', { max: 80 }],
      complexity: ['error', { max: 15 }],
      '@typescript-eslint/max-params': ['error', { max: 4 }],
      'max-depth': ['error', { max: 4 }],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-syntax': ['error', DOUBLE_CAST],
      // An empty `catch` swallows the failure it was written for.
      'no-empty': 'error',
      // Only scripts talk to the terminal.
      'no-console': 'error',
    },
  },
  {
    files: TS,
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // The type-aware rules over the tsconfig project (`src/`, `test/`);
    // scripts and root configs are outside it and lint without types.
    files: ['src/**/*.ts', 'test/**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    // Configuration is read once by the application and passed in; the
    // package reads no environment of its own.
    files: ['src/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'env', message: 'No process.env in package code: take it as an option.' },
      ],
    },
  },
  {
    files: TESTS,
    rules: {
      'max-lines': ['error', { max: 2000 }],
      // A sleep makes a test slow when it passes and flaky when it does not.
      'no-restricted-syntax': [
        'error',
        DOUBLE_CAST,
        {
          selector: "CallExpression[callee.name='setTimeout'], CallExpression[callee.property.name='setTimeout']",
          message: 'No sleeping in tests: fake timers or a named deadline.',
        },
      ],
    },
  },
  {
    files: ['scripts/**'],
    rules: {
      'no-console': 'off',
    },
  },
)
