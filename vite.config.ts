import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const PIXI_FEATURE_RANK = 4;
const pixiRanks = new Map<string, number>();

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    {
      name: 'pixi-chunk-ranks',
      buildEnd() {
        pixiRanks.clear();
        const visiting = new Set<string>();
        const rankOf = (id: string): number => {
          const cached = pixiRanks.get(id);
          if (cached !== undefined) return cached;
          if (visiting.has(id)) return 0;
          visiting.add(id);
          const info = this.getModuleInfo(id);
          let rank = 0;
          for (const dep of [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])]) {
            if (!dep.includes('/node_modules/pixi.js/lib/')) continue;
            rank = Math.max(rank, 1 + rankOf(dep));
          }
          visiting.delete(id);
          pixiRanks.set(id, rank);
          return rank;
        };
        for (const id of this.getModuleIds()) {
          if (id.includes('/node_modules/pixi.js/lib/')) rankOf(id);
        }
      },
    },
  ],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (id.includes('/node_modules/pixi.js/lib/')) {
            const rank = pixiRanks.get(id.replaceAll('\\', '/')) ?? 0;
            return rank >= PIXI_FEATURE_RANK ? 'vendor-pixi-features' : 'vendor-pixi-core';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
