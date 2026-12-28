import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import globals from 'globals';

export default [
  { ignores: ['**/node_modules/', '**/dist/', '**/dist-demo/', '**/build/', '**/coverage/', '**/*.config.js', '**/*.config.ts'] },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { '@typescript-eslint': tsPlugin },
    rules: {
      // TypeScript finds unknown names itself and also knows the types
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'prefer-const': 'warn',
      'no-var': 'error',
      eqeqeq: ['error', 'always'],
      'no-duplicate-imports': ['error', { includeExports: false }],
    },
  },
  {
    files: ['**/*.test.{ts,tsx}', '**/__tests__/**', 'tests/**', 'api/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
];
