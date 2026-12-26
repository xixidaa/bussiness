import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/m/': { target: 'http://localhost:5174', ws: true },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: false
      }
    }
  }
});
