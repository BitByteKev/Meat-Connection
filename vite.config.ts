import { defineConfig, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import deployment from './vercel.json' with { type: 'json' }
import products from './src/products.json' with { type: 'json' }
import categories from './src/categories.json' with { type: 'json' }

function catalogRoutes(): Plugin {
  const redirects = new Map(deployment.redirects.map((r) => [r.source, r.destination]))
  const pages = new Set([
    '/catalogo',
    ...products.map((p) => '/producto/' + p.slug),
    ...categories.map((c) => '/catalogo/' + c.slug),
  ])
  function middleware(preview: boolean): Connect.NextHandleFunction {
    return (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost')
      const path = url.pathname.replace(/\/index\.html$/, '').replace(/\/$/, '')
      const destination = redirects.get(path)
      if (destination) {
        res.writeHead(308, { Location: destination + url.search }).end()
      } else if (pages.has(path)) {
        // Vercel resolves clean URLs to directory indexes. Vite preview needs
        // the filename explicitly to avoid falling back to the homepage HTML.
        if (preview) req.url = path + '/index.html' + url.search
        next()
      } else if (path.startsWith('/producto/') || path.startsWith('/catalogo/')) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end('<html lang="es"><title>Página no encontrada</title><main><h1>Página no encontrada</h1><a href="/catalogo">Ver catálogo</a></main></html>')
      } else next()
    }
  }
  return {
    name: 'catalog-routes',
    configureServer(server) { server.middlewares.use(middleware(false)) },
    configurePreviewServer(server) { server.middlewares.use(middleware(true)) },
  }
}

export default defineConfig({ plugins: [react(), catalogRoutes()] })
