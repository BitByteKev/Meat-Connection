// build-sitemap.mjs — regenerate public/sitemap.xml from the catalog.
// Product pages, share URLs and the sitemap all use the persisted catalog slug.
//   node build-sitemap.mjs
import { assignProductSlugs, retiredProductSlugs } from './src/product-slugs.js'
import { readFileSync, writeFileSync } from 'node:fs'

const BASE = 'https://meat-connection.vercel.app'
const catalog = JSON.parse(readFileSync('./src/products.json', 'utf8'))
const categories = JSON.parse(readFileSync('./src/categories.json', 'utf8'))

const assigned = assignProductSlugs(catalog, retiredProductSlugs)
if (catalog.some((p, i) => p.slug !== assigned[i].slug)) throw new Error('Save a permanent slug for each new product before building.')
const productSlugs = catalog.map((p) => p.slug)

const urls = [['/', '1.0', 'weekly'], ['/catalogo', '0.9', 'weekly']]
for (const c of categories) urls.push([`/catalogo/${c.slug}`, '0.8', 'weekly'])
for (const s of productSlugs) urls.push([`/producto/${s}`, '0.7', 'monthly'])

const body = urls.map(([path, priority, freq]) =>
  `  <url>\n    <loc>${BASE}${path}</loc>\n    <changefreq>${freq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`
).join('\n')
writeFileSync('./public/sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`, 'utf8')
console.log(`Wrote ${urls.length} URLs to public/sitemap.xml`)
