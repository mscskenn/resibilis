import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: ['es2022', 'safari15.4'],
    rolldownOptions: { input: ['index.html', 'honor-x9c.html'] },
  },
});
