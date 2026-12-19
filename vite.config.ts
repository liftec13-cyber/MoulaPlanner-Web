import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ command, mode }) => {
  if (command === 'build' && (mode === 'e2e' || process.env.MOULA_E2E_TRUST))
    throw Error('Test trust is forbidden in a production build');
  return {
    plugins: [react()],
    base: process.env.BASE_PATH || './',
    resolve: {
      alias:
        command === 'serve' && mode === 'e2e' && process.env.MOULA_E2E_TRUST
          ? [{ find: /^\.\/public-trust\.ts$/, replacement: process.env.MOULA_E2E_TRUST }]
          : [],
    },
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    build: { sourcemap: false },
  };
});
