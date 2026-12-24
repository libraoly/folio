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
  resolve: {
    alias: {
      '@': path.resolve(frontendDir, 'src'),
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
    environment: 'happy-dom',
    setupFiles: ['src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
  fmt: {
    ignorePatterns: ['dist/**', 'bindings/**', 'styled-system/**'],
    printWidth: 120,
    semi: false,
    singleQuote: true,
  },
  lint: {
    ignorePatterns: ['dist/**', 'bindings/**', 'styled-system/**'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      'typescript/no-non-null-assertion': 'error',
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
                    '@bindings/*',
                    '@bindings/**',
                    '@wailsio/runtime',
                    '../stores/*',
                    '../features/*',
                    '../platform/*',
                    '../app/*',
                    '../devtools/*',
                  ],
                  message: 'src/ui primitives cannot depend on stores, features, platform, or bindings.',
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
                  message: 'src/stores cannot depend on UI components, features, app, or raw Wails bindings.',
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
                    '@bindings/*',
                    '@bindings/**',
                    '@wailsio/runtime',
                    '../app/*',
                    '../../app/*',
                    '../devtools/*',
                    '../../devtools/*',
                  ],
                  message: 'src/features cannot depend on app shell, devtools, or raw Wails bindings.',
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
                  group: ['@bindings/*', '@bindings/**', '@wailsio/runtime'],
                  message: 'src/app must consume Wails via src/platform or src/stores.',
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
    ],
  },
}))
