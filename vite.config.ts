import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { randomUUID } from 'node:crypto'

const nonce = randomUUID()

export default defineConfig({
  base: './',
  html: { cspNonce: nonce },
  plugins: [
    react(),
    {
      name: 'vythra-dev-csp',
      apply: 'serve',
      transformIndexHtml(html) {
        return html
          .replace("script-src 'self'", "script-src 'self' 'nonce-" + nonce + "'")
          .replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:5175")
      },
    },
  ],
  server: { host: '127.0.0.1', port: 5175, strictPort: true },
  resolve: { dedupe: ['react', 'react-dom'] },
})
