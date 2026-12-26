import path from 'node:path'
import pandacss from '@pandacss/vite'
import solid from '@solidjs/vite-plugin'
import wails from '@wailsio/runtime/plugins/vite'
import { defineConfig } from 'vite-plus'

const frontendDir = import.meta.dirname
const isTest = Boolean(process.env.VITEST)

export default defineConfig(({ mode }) => ({
  server: {
    host: '127.0.0.1',
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    cssMinify: true,
    sourcemap: false,
    modulePreload: {
      polyfill: false,
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(frontendDir, 'src'),
      '@tests': path.resolve(frontendDir, 'tests'),
      '@bindings': path.resolve(frontendDir, 'bindings'),
      'styled-system': path.resolve(frontendDir, 'styled-system'),
    },
  },
  plugins: [
    pandacss({
      configPath: 'panda.config.ts',
      cwd: frontendDir,
    }),
    solid(mode === 'development' ? { dev: true } : undefined),
    ...(!isTest ? [wails(path.resolve(frontendDir, 'bindings'))] : []),
  ],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit-node',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
          exclude: ['tests/unit/**/*.dom.test.ts'],
          benchmark: {
            enabled: false,
            include: [],
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-dom',
          environment: 'happy-dom',
          setupFiles: ['tests/setup/dom-setup.ts'],
          include: ['tests/unit/**/*.test.tsx', 'tests/unit/**/*.dom.test.ts'],
          benchmark: {
            enabled: false,
            include: [],
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          environment: 'happy-dom',
          setupFiles: ['tests/setup/dom-setup.ts'],
          include: ['tests/e2e/**/*.e2e.test.{ts,tsx}'],
          passWithNoTests: true,
          benchmark: {
            enabled: false,
            include: [],
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'bench',
          environment: 'node',
          include: [],
          passWithNoTests: true,
          benchmark: {
            enabled: true,
            include: ['tests/bench/**/*.bench.ts'],
          },
        },
      },
    ],
  },
  fmt: {
    ignorePatterns: ['dist/**', 'bindings/**', 'styled-system/**'],
    printWidth: 120,
    semi: false,
    singleQuote: true,
  },
  lint: {
    ignorePatterns: ['dist/**', 'bindings/**', 'styled-system/**'],
    plugins: ['unicorn', 'typescript', 'oxc', 'import'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      'typescript/no-non-null-assertion': 'error',
      'unicorn/filename-case': ['error', { case: 'kebabCase' }],
      'import/no-cycle': 'error',
    },
    overrides: [
      {
        files: ['src/lib/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: [
                    '@/ui/*',
                    '@/ui/**',
                    '@/stores/*',
                    '@/stores/**',
                    '@/features/*',
                    '@/features/**',
                    '@/platform/*',
                    '@/platform/**',
                    '@/app/*',
                    '@/app/**',
                    '@/devtools/*',
                    '@/devtools/**',
                    '@tests/*',
                    '@tests/**',
                    '@bindings/*',
                    '@bindings/**',
                    '@kobalte/core',
                    '@kobalte/core/*',
                    '@wailsio/runtime',
                    'styled-system/*',
                    'styled-system/**',
                    '../ui/*',
                    '../stores/*',
                    '../features/*',
                    '../platform/*',
                    '../app/*',
                    '../devtools/*',
                  ],
                  message: 'src/lib must remain pure and framework/layer agnostic.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/ui/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: [
                    '@/stores/*',
                    '@/stores/**',
                    '@/features/*',
                    '@/features/**',
                    '@/platform/*',
                    '@/platform/**',
                    '@/app/*',
                    '@/app/**',
                    '@/devtools/*',
                    '@/devtools/**',
                    '@tests/*',
                    '@tests/**',
                    '@bindings/*',
                    '@bindings/**',
                    '@wailsio/runtime',
                    '../stores/*',
                    '../features/*',
                    '../platform/*',
                    '../app/*',
                    '../devtools/*',
                  ],
                  message: 'src/ui primitives cannot depend on stores, features, platform, tests, or bindings.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/platform/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: ['@tests/*', '@tests/**'],
                  message: 'Production code cannot import from tests/.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/stores/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: [
                    '@/ui/*',
                    '@/ui/**',
                    '@/features/*',
                    '@/features/**',
                    '@/app/*',
                    '@/app/**',
                    '@/devtools/*',
                    '@/devtools/**',
                    '@tests/*',
                    '@tests/**',
                    '@bindings/*',
                    '@bindings/**',
                    '@kobalte/core',
                    '@kobalte/core/*',
                    '@wailsio/runtime',
                    '../ui/*',
                    '../features/*',
                    '../app/*',
                    '../devtools/*',
                  ],
                  message: 'src/stores cannot depend on UI components, features, app, tests, or raw Wails bindings.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/features/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: [
                    '@/app/*',
                    '@/app/**',
                    '@/devtools/*',
                    '@/devtools/**',
                    '@tests/*',
                    '@tests/**',
                    '@bindings/*',
                    '@bindings/**',
                    '@wailsio/runtime',
                    '../app/*',
                    '../../app/*',
                    '../devtools/*',
                    '../../devtools/*',
                  ],
                  message: 'src/features cannot depend on app shell, devtools, tests, or raw Wails bindings.',
                },
                {
                  group: ['@/features/*/*', '@/features/*/**'],
                  message: 'Import other features through their @/features/<slice> index barrel only.',
                },
                {
                  group: ['@kobalte/core', '@kobalte/core/*'],
                  message: 'Consume Kobalte primitives via @/ui.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/app/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: ['@tests/*', '@tests/**', '@bindings/*', '@bindings/**', '@wailsio/runtime'],
                  message: 'src/app must consume Wails via src/platform or src/stores and cannot import tests.',
                },
                {
                  group: ['@/features/*/*', '@/features/*/**'],
                  message: 'Import features through their @/features/<slice> index barrel only.',
                },
                {
                  group: ['@kobalte/core', '@kobalte/core/*'],
                  message: 'Consume Kobalte primitives via @/ui.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/devtools/**/*.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: [
                    '@/stores/*',
                    '@/stores/**',
                    '@/features/*',
                    '@/features/**',
                    '@/platform/*',
                    '@/platform/**',
                    '@/app/*',
                    '@/app/**',
                    '@tests/*',
                    '@tests/**',
                    '@bindings/*',
                    '@bindings/**',
                    '@wailsio/runtime',
                    '../stores/*',
                    '../features/*',
                    '../platform/*',
                    '../app/*',
                  ],
                  message: 'src/devtools can only depend on src/ui, src/lib, and styled-system.',
                },
                {
                  group: ['@kobalte/core', '@kobalte/core/*'],
                  message: 'Consume Kobalte primitives via @/ui.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['tests/**/*.{ts,tsx}'],
        plugins: ['vitest'],
        rules: {
          'vitest/require-mock-type-parameters': 'off',
        },
      },
    ],
  },
}))
