import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    rules: {
      // Reinforce WCAG 2.1 AA accessibility checks via jsx-a11y (registered by next/core-web-vitals)
      'jsx-a11y/alt-text': 'error',
      'jsx-a11y/anchor-is-valid': 'error',
      'jsx-a11y/aria-props': 'error',
      'jsx-a11y/aria-proptypes': 'error',
      'jsx-a11y/aria-role': 'error',
      'jsx-a11y/aria-unsupported-elements': 'error',
      'jsx-a11y/heading-has-content': 'error',
      'jsx-a11y/interactive-supports-focus': 'error',
      'jsx-a11y/label-has-associated-control': 'error',
      'jsx-a11y/no-autofocus': 'warn',
      'jsx-a11y/role-has-required-aria-props': 'error',
      'jsx-a11y/role-supports-aria-props': 'error',
    },
  },
  {
    files: ['src/lib/finance/**/*.ts'],
    ignores: ['src/lib/finance/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'src/lib/finance/** must remain a pure calculation engine without React.',
            },
            {
              name: 'dexie',
              message: 'src/lib/finance/** must remain pure without IndexedDB/Dexie.',
            },
          ],
          patterns: [
            {
              group: ['next/*', 'react/*'],
              message: 'src/lib/finance/** must not depend on Next.js or React runtime modules.',
            },
            {
              group: [
                '@/lib/storage',
                '@/lib/storage/**',
                '@/lib/ai',
                '@/lib/ai/**',
                '@/lib/import',
                '@/lib/import/**',
                '../storage',
                '../storage/**',
                '../ai',
                '../ai/**',
                '../import',
                '../import/**',
                '../../lib/storage/**',
                '../../lib/ai/**',
                '../../lib/import/**',
              ],
              message:
                'src/lib/finance/** must remain a pure calculation engine without storage, AI, or import dependencies.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lib/finance/**/*.ts'],
    ignores: ['src/lib/finance/__tests__/**', 'src/lib/finance/decimal.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length>0]",
          message:
            'Do not call new Date(arg) in src/lib/finance/** (UTC shift risk). Use CivilDate helpers from ./decimal.',
        },
      ],
    },
  },
  {
    files: ['src/components/**/*.{ts,tsx}'],
    ignores: ['src/components/**/__tests__/**', 'src/components/**/demo-history.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TemplateElement[value.raw=/#\\{[a-zA-Z_]/]',
          message:
            "Template literal contains '#{...}' without '$'. Use '${...}' for interpolation.",
        },
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message:
            'Do not use Math.random() in src/components/** outside tests/demo fixtures. Use crypto.randomUUID() or a deterministic counter.',
        },
      ],
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'next-env.d.ts',
    'packages/**',
  ]),
]);

export default eslintConfig;
