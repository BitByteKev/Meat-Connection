import test from 'node:test'
import assert from 'node:assert/strict'
import { addQuoteLine, cartType, makeQuoteLine, restoreQuote } from '../src/quote.js'
import { assignProductSlugs, retiredProductSlugs } from '../src/product-slugs.js'
import catalog from '../src/products.json' with { type: 'json' }
import categories from '../src/categories.json' with { type: 'json' }
import deployment from '../vercel.json' with { type: 'json' }

const cut = { id: 'rib-eye', slug: 'rib-eye', marbling: { system: 'aus', variants: [
  { label: '0-3', lo: 0, hi: 3, sku: 'K03', marcas: ['kingriver'] },
  { label: '4-5', lo: 4, hi: 5, sku: 'K45', marcas: ['kingriver'] },
  { label: '6-7', lo: 6, hi: 7, sku: 'K67', marcas: ['kingriver'] },
  { label: '6-7', lo: 6, hi: 7, marcas: ['lgrow'] },
] } }
const stock = [cut, { id: 'picana', available: false }]
const makeLine = (brand, grade, qty) => {
  const variant = cut.marbling.variants.find((v) => v.marcas.includes(brand) && v.label === grade)
  return makeQuoteLine(cut, variant, brand, qty)
}

test('quote and reorder retain each brand, SKU, grade and quantity through storage', () => {
  const first = makeLine('kingriver', '0-3', 5)
  const second = makeLine('kingriver', '4-5', 5)
  const third = makeLine('lgrow', '6-7', 5)
  const fourth = makeLine('kingriver', '6-7', 5)
  const quote = [first, second, third, fourth, second].reduce(addQuoteLine, [])
  assert.deepEqual(quote, [first, { ...second, qty: 10 }, third, fourth])
  assert.deepEqual(restoreQuote(JSON.parse(JSON.stringify(quote)), stock).items, quote)
  assert.equal(restoreQuote(quote, [{ ...cut, id: 'new-id' }]).items[0].id, 'new-id')
  assert.equal(cartType(quote), 'mayoreo')
  assert.equal(cartType(quote.map((it, i) => i === 0 ? { ...it, qty: 4 } : it)), 'menudeo')
})

test('sold-out cuts and discontinued variants are excluded, legacy selections are preserved without guessing', () => {
  const saved = [{ id: cut.id, qty: 2 }, { id: cut.id, qty: 1, grade: '4-5' },
    { id: 'picana', qty: 8 }, makeLine('lgrow', '6-7', 3)]
  const { items, unavailable } = restoreQuote(saved, stock.map((p) => p === cut ? { ...p, marbling: {
    ...p.marbling, variants: p.marbling.variants.filter((v) => !v.marcas.includes('lgrow')) } } : p))
  assert.deepEqual(items.map(({ qty, brand, grade }) => [qty, brand, grade]), [[2, '', ''], [1, '', '4-5']])
  assert.equal(unavailable.length, 2)
})

test('renames, reordering, duplicate names and historical aliases preserve published product paths', () => {
  const fixed = [{ slug: 'rib-eye-1', es: { name: 'Nuevo nombre' } }, { slug: 'rib-eye', es: { name: 'Otro nombre' } }]
  const result = assignProductSlugs([{ es: { name: 'Rib eye' } }, ...fixed], ['rib-eye-2'])
  assert.match(result[0].slug, /^rib-eye-[a-f0-9]+$/)
  assert.deepEqual(result.slice(1), fixed)
  assert.deepEqual(assignProductSlugs(result.slice().reverse()), result.slice().reverse())
  assert.throws(() => assignProductSlugs([fixed[0], fixed[0]]))
  assert.deepEqual(assignProductSlugs(catalog, retiredProductSlugs), catalog)
  const targets = new Set([...catalog.map((p) => '/producto/' + p.slug), ...categories.map((c) => '/catalogo/' + c.slug)])
  for (const r of deployment.redirects) assert.ok(!targets.has(r.source) && targets.has(r.destination), r.source)
})
