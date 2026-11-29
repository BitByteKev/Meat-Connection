// Post-build: prerender a static HTML shell per product so social crawlers
// (WhatsApp, Facebook, iMessage) — which don't run JS — see product-specific
// OG tags with the product photo. Humans still get the SPA: these shells load
// the same bundle, and Vercel serves these pages from the filesystem.
// Runs as part of `npm run build`, and every
// admin save triggers a rebuild, so the pages stay in sync with the catalog.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = 'https://meat-connection.vercel.app'

const catalog = JSON.parse(readFileSync(join(root, 'src/products.json'), 'utf8'))
const categories = JSON.parse(readFileSync(join(root, 'src/categories.json'), 'utf8'))
const template = readFileSync(join(root, 'dist/index.html'), 'utf8')

// Map a source image in /images to the hashed asset the vite build emitted.
// Matched by CONTENT, not filename: vite dedupes byte-identical files and only
// emits one of them, so name-based matching misses the duplicates.
const md5 = (buf) => createHash('md5').update(buf).digest('hex')
const assetByContent = new Map(
  readdirSync(join(root, 'dist/assets'))
    .filter((a) => /\.webp$/i.test(a))
    .map((a) => [md5(readFileSync(join(root, 'dist/assets', a))), a])
)
const hashedAsset = (file) => {
  try {
    const hit = assetByContent.get(md5(readFileSync(join(root, 'images', file))))
    return hit ? `${SITE}/assets/${hit}` : null
  } catch { return null }
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const esc = (s) => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const setMeta = (html, attr, key, value) =>
  html.replace(new RegExp(`(<meta ${attr}="${escapeRe(key)}" content=")[^"]*(">)`), `$1${value}$2`)

let done = 0
const missing = []

for (const p of catalog) {
  const nm = (p.es && p.es.name) || p.id
  const slug = p.slug
  const cover = (p.images || [])[0]
  const photo = cover && hashedAsset(cover)
  const img = photo || SITE + '/images/og-card.png?v=2'
  if (!photo) missing.push(p.id)

  const title = esc(`${nm} · Meat Connection`)
  const firstLine = ((p.es && p.es.description) || '').split('\n').map((l) => l.trim()).find(Boolean) || ''
  const desc = esc(firstLine.slice(0, 200) || 'Carne premium de importación directa. Cotiza por WhatsApp.')
  const url = `${SITE}/producto/${slug}`

  let html = template
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*(">)/, `$1${url}$2`)
    .replace(/(<meta property="og:image:type" content=")[^"]*(">)/, photo ? '$1image/webp$2' : '$1image/png$2')
    .replace(/<meta property="og:image:width" content="[^"]*">\s*/, '')
    .replace(/<meta property="og:image:height" content="[^"]*">\s*/, '')
  html = html.replace(/<main[\s\S]*?<\/main>/, () => `<main><h1>${esc(nm)}</h1><p>${desc}</p><p>${p.available === false ? 'Agotado · Consultar disponibilidad' : 'Precio por cotización · Mayoreo desde 25 kg combinados.'}</p><a href="/catalogo">Ver catálogo</a></main>`)
  html = setMeta(html, 'name', 'description', desc)
  html = setMeta(html, 'property', 'og:title', title)
  html = setMeta(html, 'property', 'og:description', desc)
  html = setMeta(html, 'property', 'og:url', url)
  html = setMeta(html, 'property', 'og:image', img)
  html = setMeta(html, 'property', 'og:image:alt', title)
  html = setMeta(html, 'name', 'twitter:title', title)
  html = setMeta(html, 'name', 'twitter:description', desc)
  html = setMeta(html, 'name', 'twitter:image', img)

  const dir = join(root, 'dist/producto', slug)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), html)
  done++
}
// Serve a crawlable catalog with the same available cuts as the interactive grid.
for (const category of [null, ...categories]) {
  const path = category ? `catalogo/${category.slug}` : 'catalogo'
  const heading = category ? category.es : 'El Catálogo'
  const title = esc(heading + ' · Meat Connection')
  const url = SITE + '/' + path
  const rows = catalog.filter((p) => p.available !== false && (!category || p.cat === category.key || category.aliases?.includes(p.cat)))
  const links = rows.map((p) => `<li><a href="/producto/${p.slug}">${esc(p.es.name)}</a></li>`).join('')
  const desc = esc(`${heading}. ${rows.length} cortes disponibles. Menudeo y mayoreo desde 25 kg combinados. Precio por cotización.`)
  let html = template.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(/<link rel="canonical" href="[^"]*">/, () => `<link rel="canonical" href="${url}">`)
    .replace(/<main[\s\S]*?<\/main>/, () => `<main><h1>${esc(heading)}</h1><p>${desc}</p><ul>${links}</ul></main>`)
  html = setMeta(html, 'name', 'description', desc)
  html = setMeta(html, 'property', 'og:title', title)
  html = setMeta(html, 'property', 'og:url', url)
  html = setMeta(html, 'property', 'og:description', desc)
  html = setMeta(html, 'name', 'twitter:title', title)
  html = setMeta(html, 'name', 'twitter:description', desc)
  const dir = join(root, 'dist', path)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), html)
}
console.log(`prerender-og: ${done} product pages written` + (missing.length ? ` · sin foto en dist/assets: ${missing.join(', ')}` : ''))
