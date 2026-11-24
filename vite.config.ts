import { defineConfig, loadEnv } from 'vite';

export default defineConfig(async ({ command, isPreview, mode }) => {
  const localWorkspace = command === 'serve' && !isPreview && !process.env.VERCEL
    && loadEnv(mode, process.cwd(), 'VITE_RESIBILIS_API').VITE_RESIBILIS_API !== 'enabled';
  return {
    plugins: localWorkspace ? [(await import('./scripts/local-receipts.ts')).localReceipts()] : [],
    build: {
      target: ['es2022', 'safari15.4'],
      rolldownOptions: { input: ['index.html', 'honor-x9c.html'] },
    },
  };
});
