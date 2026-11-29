import config from '../vercel.json' with { type: 'json' }

export const retiredProductSlugs = config.redirects.map(({ source }) => source.slice('/producto/'.length))

// Keep published paths verbatim. A new cut gets its own suffix so reusing a
// retired product name cannot silently send an old link to a different cut.
export function assignProductSlugs(products, reserved = []) {
  const used = new Set(reserved)
  const canonical = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  for (const p of products) {
    if (!p.slug) continue
    if (typeof p.slug !== 'string' || !canonical.test(p.slug) || used.has(p.slug)) throw new Error('Invalid or duplicate product URL: ' + p.slug)
    used.add(p.slug)
  }
  return products.map((p) => {
    if (p.slug) return p
    const base = (p.es?.name || p.id || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'corte'
    let slug
    do { slug = base + '-' + crypto.randomUUID().slice(0, 12).replace('-', '') } while (used.has(slug))
    used.add(slug)
    return { ...p, slug }
  })
}
