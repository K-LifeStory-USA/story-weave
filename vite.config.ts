import { defineConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'

// 브라우저에서 화면만 확인할 때: SW_DEV_MS=<원고 폴더> npm run web  → /ms/* 로 원고 폴더를 읽는다(저장은 하지 않음)
const devMs = () => ({
  name: 'sw-dev-ms',
  configureServer(server: any) {
    const root = process.env.SW_DEV_MS
    server.middlewares.use('/ms', (req: any, res: any, next: any) => {
      if (!root) return next()
      const p = path.join(root, decodeURIComponent((req.url || '/').split('?')[0]))
      if (!p.startsWith(path.resolve(root)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end() }
      if (p.endsWith('.svg')) res.setHeader('Content-Type', 'image/svg+xml')
      fs.createReadStream(p).pipe(res)
    })
  },
})

export default defineConfig({
  base: './',
  plugins: [devMs()],
  esbuild: { jsxFactory: 'h', jsxFragment: 'Fragment' },
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },   // 글꼴을 data:로 넣지 않는다(CSP)
  server: { port: 5173, strictPort: true },
})
