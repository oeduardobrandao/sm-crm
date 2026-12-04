import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig(({ command }) => ({
  root: path.resolve(__dirname, '.'),
  envDir: path.resolve(__dirname, '../..'),
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@mesaas/i18n': path.resolve(__dirname, '../../packages/i18n/index.ts'),
      '@mesaas/rewind': path.resolve(__dirname, '../../packages/rewind'),
      '@mesaas/ios-kit': path.resolve(__dirname, '../../packages/ios-kit'),
      '@mesaas/ui': path.resolve(__dirname, '../../packages/ui'),
      '@mesaas/report-blocks': path.resolve(__dirname, '../../packages/report-blocks'),
      '@mesaas/app-lifecycle': path.resolve(__dirname, '../../packages/app-lifecycle/index.ts'),
      '@mesaas/link-policy': path.resolve(__dirname, '../../packages/link-policy/index.ts'),
      '@mesaas/text-diff': path.resolve(__dirname, '../../packages/text-diff/index.ts'),
      '@mesaas/platforms': path.resolve(
        __dirname,
        '../../supabase/functions/_shared/platform-registry.ts',
      ),
    },
  },
  base: command === 'serve' ? '/' : '/hub/',
  build: {
    outDir: '../../dist/hub',
  },
}));
