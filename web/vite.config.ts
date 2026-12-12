import { defineConfig } from 'vite-plus'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { fileURLToPath } from 'node:url'
const proxy: import('vite').ProxyOptions = { target: 'http://localhost:8080', changeOrigin: false }
export default defineConfig({
  plugins: [tanstackRouter({ autoCodeSplitting: true }), react(), tailwind()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'rpc', test: /node_modules\/(@bufbuild|@connectrpc)\// }],
        },
      },
    },
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { proxy: { '/hackstage.v1.': proxy, '/map/': proxy } },
  fmt: { semi: false, singleQuote: true },
})
