import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'apps/crm/src'),
      '@mesaas/i18n': path.resolve(__dirname, 'packages/i18n/index.ts'),
      '@mesaas/rewind': path.resolve(__dirname, 'packages/rewind'),
      '@mesaas/ui': path.resolve(__dirname, 'packages/ui'),
      '@mesaas/ios-kit': path.resolve(__dirname, 'packages/ios-kit'),
      '@mesaas/report-blocks': path.resolve(__dirname, 'packages/report-blocks'),
      '@mesaas/import-parsers': path.resolve(__dirname, 'packages/import-parsers/index.ts'),
      '@mesaas/app-lifecycle': path.resolve(__dirname, 'packages/app-lifecycle/index.ts'),
      '@mesaas/link-policy': path.resolve(__dirname, 'packages/link-policy/index.ts'),
      '@mesaas/text-diff': path.resolve(__dirname, 'packages/text-diff/index.ts'),
      '@mesaas/platforms': path.resolve(
        __dirname,
        'supabase/functions/_shared/platform-registry.ts',
      ),
      '@mesaas/tiktok-messages': path.resolve(
        __dirname,
        'supabase/functions/_shared/tiktok-messages.ts',
      ),
      '@shared': path.resolve(__dirname, 'supabase/functions/_shared'),
    },
  },
  define: {
    __BUILD_YEAR__: JSON.stringify(String(new Date().getFullYear())),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://mesaas.supabase.co'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('anon-key-for-tests'),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/vitest.setup.ts'],
    // Must outlast the CI-only 10s testing-library asyncUtilTimeout set in
    // vitest.setup.ts, or slow waits fail on the test ceiling instead.
    testTimeout: process.env.CI ? 20_000 : 5_000,
    include: [
      'apps/**/__tests__/**/*.test.{ts,tsx}',
      'apps/**/*.{test,spec}.{ts,tsx}',
      'packages/**/__tests__/**/*.test.{ts,tsx}',
      'packages/**/*.{test,spec}.{ts,tsx}',
      'test/**/*.{test,spec}.{ts,tsx}',
      'scripts/**/*.test.mjs',
      'scripts/**/*.test.ts',
      'workers/site/**/__tests__/**/*.test.ts',
      // Scoped to e2e/screenshots/__tests__ today (safety.ts unit tests).
      // Correct as-is, but this glob is repo-wide under e2e/** -- if a future
      // __tests__ dir appears elsewhere under e2e/ (e.g. alongside actual
      // Playwright specs), vitest would also try to collect those .test.ts
      // files, which are meant for the Playwright runner, not vitest.
      'e2e/**/__tests__/**/*.test.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: [
        'apps/crm/src/**/*.{ts,tsx}',
        'apps/hub/src/**/*.{ts,tsx}',
        'packages/import-parsers/src/**/*.{ts,tsx}',
        'packages/ios-kit/src/**/*.{ts,tsx}',
      ],
      exclude: ['**/*.d.ts', '**/__tests__/**'],
    },
  },
});
