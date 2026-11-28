import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { appVersionDefine } from './version.config.ts';

const sharedSrc = fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url));

export default defineConfig({
  define: appVersionDefine,
  plugins: [react()],
  resolve: {
    alias: { '@m100/shared': sharedSrc },
  },
  test: {
    // jsdom workers are memory-heavy; keep the full workspace regression within a predictable budget.
    maxWorkers: 2,
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test-setup.ts'],
  },
});
