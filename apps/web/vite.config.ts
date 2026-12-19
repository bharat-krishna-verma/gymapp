import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@gymcoach/form-engine': path.resolve(__dirname, '../../packages/form-engine/src/index.ts'),
      '@gymcoach/exercise-configs': path.resolve(__dirname, '../../packages/exercise-configs/src/index.ts'),
    },
  },
  optimizeDeps: {
    exclude: ['@gymcoach/form-engine', '@gymcoach/exercise-configs'],
  },
  server: {
    port: 5173,
    fs: { allow: [path.resolve(__dirname, '../..')] },
  },
});
