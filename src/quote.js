// The wholesale tier applies to the combined weight of all selected cuts.
export const MAYOREO_MIN = 25
export const cartKg = (items) => items.reduce((kg, item) => kg + item.qty, 0)
export const cartType = (items) => cartKg(items) >= MAYOREO_MIN ? 'mayoreo' : 'menudeo'

export function variantLabel(v, system) {
  return v.label || (system === 'bms' && v.lo >= 10 ? '10-12' : v.lo >= 9 ? '9+' : v.lo >= 8 ? '8-9' : v.lo >= 6 ? '6-7' : v.lo >= 4 ? '4-5' : '0-3')
}

export function makeQuoteLine(product, variant, brand, qty) {
  return {
    id: product.id, slug: product.slug, qty, brand: brand || '', sku: (variant ? variant.sku : product.sku) || '',
    grade: variant ? variantLabel(variant, product.marbling.system) : '',
    lo: variant?.lo ?? null, hi: variant?.hi ?? null,
  }
}

export const lineKey = ({ id, brand, grade, sku, lo, hi }) =>
  JSON.stringify([id, brand || '', grade || '', sku || '', lo ?? null, hi ?? null])

export function addQuoteLine(items, line) {
  const key = lineKey(line)
  const index = items.findIndex((item) => lineKey(item) === key)
  if (index < 0) return [...items, line]
  return items.map((item, i) => i === index ? { ...item, qty: item.qty + line.qty } : item)
}

export function restoreQuote(saved, catalog) {
  const items = [], unavailable = []
  for (const line of Array.isArray(saved) ? saved : []) {
    if (!line || typeof line.id !== 'string' || !Number.isSafeInteger(line.qty) || line.qty < 1) continue
    const product = line.slug ? catalog.find((p) => p.slug === line.slug) : catalog.find((p) => p.id === line.id)
    const variants = product?.marbling?.variants || []
    // Older quotes only recorded a grade or product ID. Keep those selections
    // unspecified instead of silently assigning the current default brand.
    const matches = variants.some((v) =>
      (!line.grade || line.grade === variantLabel(v, product.marbling.system)) &&
      (!line.brand || v.marcas?.includes(line.brand)) &&
      (line.lo == null || (line.lo === v.lo && line.hi === v.hi)) &&
      (!line.sku || line.sku === v.sku))
    if (!product || product.available === false || ((line.grade || line.brand || line.lo != null) && !matches)) {
      unavailable.push(line.id)
      continue
    }
    items.push({ id: product.id, slug: product.slug, qty: line.qty, grade: line.grade || '', brand: line.brand || '',
      sku: line.sku || '', lo: line.lo ?? null, hi: line.hi ?? null })
  }
  return { items, unavailable: [...new Set(unavailable)] }
}
