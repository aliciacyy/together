import {defineConfig} from 'vite';

// The local UI uses the existing production connection service; it does not
// alter the deployed frontend or its settings.
export default defineConfig({
  server: {
    proxy: {
      '/api/drive-connection': {
        target: 'https://together-react-green.vercel.app',
        changeOrigin: true,
        headers: {origin: 'https://together-react-green.vercel.app'},
      },
    },
  },
});
