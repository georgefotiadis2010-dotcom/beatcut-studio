import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Set by ./dev.sh --phone, which opens the app to other devices on the Wi-Fi.
const phoneKey = process.env.BEATCUT_PHONE_KEY

/** Lets other devices in only with the private link, which leaves a cookie behind. */
function phoneLock(key: string): Plugin {
  const cookie = `beatcut=${key}`
  return {
    name: 'phone-lock',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const from = req.socket.remoteAddress ?? ''
        if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(from)) return next()
        const cookies = (req.headers.cookie ?? '').split(/;\s*/)
        if (cookies.includes(cookie)) return next()
        const url = new URL(req.url ?? '/', 'http://app')
        if (url.searchParams.get('key') === key) {
          res.writeHead(302, {
            Location: '/',
            'Set-Cookie': `${cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`,
          })
          return res.end()
        }
        res.writeHead(403, { 'Content-Type': 'text/plain' })
        res.end('Open the private link shown on your Mac.')
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  // `npm run build:web` makes the GitHub Pages version, which runs without the backend.
  ...(mode === 'web' && { base: '/beatcut-studio/', build: { outDir: '../docs', emptyOutDir: true } }),
  worker: { format: 'es' },
  plugins: [...(phoneKey ? [phoneLock(phoneKey)] : []), react(), tailwindcss()],
  server: {
    host: phoneKey ? '0.0.0.0' : '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/renders': 'http://127.0.0.1:8000',
    },
  },
}))
