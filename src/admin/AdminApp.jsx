// Catalog admin (password-gated). Edits the product catalog and commits it to
// GitHub via /api/save-products, which triggers a Vercel rebuild (~1 min to live).
// Content admin only — not a CRM. See docs/superpowers/specs/2026-06-27-catalog-admin-simplify.md
import React from 'react'
import { RAW_CATALOG, CATEGORIES, IMAGE_FILES } from '../products.js'
import { CATEGORY_LIST } from '../categories.js'
import { TextField, btn, btnPrimary, move, ADMIN_FONT } from './fields.jsx'
import ProductsTable, { rowKey } from './ProductsTable.jsx'
import { exportProductsXlsx } from './exportXlsx.js'
import ProductDetail from './ProductDetail.jsx'
import MediaLibrary from './MediaLibrary.jsx'
import CategoriesEditor from './CategoriesEditor.jsx'
import { assignProductSlugs, retiredProductSlugs } from '../product-slugs.js'
import { UPLOADED } from './uploads.js'

const PW_KEY = 'mc_admin_pw'
const clone = (x) => JSON.parse(JSON.stringify(x))

// Labeled category options for the product dropdown/filter: the editable
// categories (key → Spanish label) plus any legacy/alias code still present on a
// product (e.g. "kingriver") so those products stay selectable.
function categoryOptions(catalog) {
  const opts = CATEGORY_LIST.map((c) => ({ value: c.key, label: c.es }))
  const known = new Set(opts.map((o) => o.value))
  for (const p of catalog) if (p.cat && !known.has(p.cat)) { known.add(p.cat); opts.push({ value: p.cat, label: p.cat }) }
  return opts
}

const page = { maxWidth: '980px', margin: '0 auto', padding: '28px 18px 120px', fontFamily: ADMIN_FONT, color: '#1a1a1a' }

// Trim outer whitespace only — internal newlines are meaningful (paragraphs/bullets).
// Preserves structured fields the form now edits (marbling grades, availability,
// SKU, weight, prices) — previously these were silently dropped on every save.
const priceNum = (x) => { const n = parseFloat(x); return Number.isFinite(n) ? n : null }
function pruneCatalog(catalog) {
  return catalog.map((p) => ({
    id: p.id.trim(),
    ...(p.slug ? { slug: p.slug } : {}),
    cat: p.cat,
    tone: p.tone,
    images: p.images,
    ...(p.marbling ? { marbling: cleanMarbling(p.marbling) } : {}),
    ...(p.available === false ? { available: false } : {}),
    ...((p.sku || '').trim() ? { sku: p.sku.trim() } : {}),
    ...((p.weight || '').trim() ? { weight: p.weight.trim() } : {}),
    ...(priceNum(p.mayoreo) != null ? { mayoreo: priceNum(p.mayoreo) } : {}),
    ...(priceNum(p.menudeo) != null ? { menudeo: priceNum(p.menudeo) } : {}),
    badge: {
      es: (p.badge.es || '').trim() || null,
      en: (p.badge.en || '').trim() || null,
    },
    es: lang(p.es),
    en: lang(p.en),
  }))
  function lang(L) {
    return {
      name: L.name.trim(),
      description: L.description.trim(),
      origin: L.origin.trim(),
      cooking: L.cooking.trim(),
    }
  }
}

// Coerce grade numbers, drop blank rows, and strip empty optional keys so the
// saved marbling matches the shape the storefront's MarblingScale expects.
function cleanMarbling(m) {
  const variants = (m.variants || [])
    .map((v) => {
      const lo = parseInt(v.lo, 10)
      // An empty “Hasta” means the range extends to the top of the scale.
      const openEnded = v.hi == null || String(v.hi).trim() === ''
      const hi = openEnded ? (m.system === 'bms' ? 12 : m.system === 'angus' ? 9 : 10) : parseInt(v.hi, 10)
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null
      const out = { lo, hi, image: v.image || '' }
      const label = (v.label || '').trim()
      out.label = label || (lo === hi ? String(lo) : `${lo}-${hi}`)
      if ((v.sku || '').trim()) out.sku = v.sku.trim()
      const mayoreo = priceNum(v.mayoreo)
      if (mayoreo != null) out.mayoreo = mayoreo
      const menudeo = priceNum(v.menudeo)
      if (menudeo != null) out.menudeo = menudeo
      if (Array.isArray(v.marcas) && v.marcas.length) out.marcas = v.marcas
      return out
    })
    .filter(Boolean)
  return { system: m.system, variants }
}

function validate(catalog) {
  const seen = new Set()
  for (const p of catalog) {
    if (!p.id.trim()) return 'Cada producto necesita un id.'
    if (seen.has(p.id.trim())) return `Id duplicado: "${p.id.trim()}".`
    seen.add(p.id.trim())
    if (!CATEGORIES.includes(p.cat)) return `Categoría inválida en "${p.id}".`
    if (!p.es.name.trim()) return `Falta el nombre en Español (ES) en "${p.id}".`
    if (!p.en.name.trim()) return `Falta el nombre en Inglés (EN) en "${p.id}".`
    if (!Array.isArray(p.images) || p.images.length === 0) return `Agrega al menos una imagen en "${p.id}".`
    for (const f of p.images) if (!IMAGE_FILES.includes(f) && !UPLOADED.has(f)) return `Imagen no encontrada en "${p.id}": ${f}.`
    if (p.marbling && Array.isArray(p.marbling.variants)) {
      const byGrade = {}
      for (const v of p.marbling.variants) {
        const k = v.lo + '-' + v.hi
        ;(byGrade[k] = byGrade[k] || []).push(v)
      }
      for (const k in byGrade) {
        const group = byGrade[k]
        if (group.length > 1 && group.some((v) => !Array.isArray(v.marcas) || v.marcas.length === 0)) {
          return `Grado repetido "${k}" en "${p.id}": marca cada variante para distinguirlas.`
        }
      }
    }
  }
  return null
}

function newProduct() {
  const blank = () => ({ name: '', description: '', origin: '', cooking: '' })
  return {
    id: '', cat: 'jp', tone: 'charcoal', images: IMAGE_FILES[0] ? [IMAGE_FILES[0]] : [],
    marbling: null, available: true, sku: '', weight: '', priceMayoreo: '', priceMenudeo: '',
    badge: { es: null, en: null },
    es: blank(), en: blank(),
  }
}

// The password is verified server-side via /api/verify-password before the
// admin opens — previously any password "logged in" and only failed on save.
function LoginGate({ onLogin }) {
  const [pw, setPw] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [err, setErr] = React.useState(null)

  async function submit(e) {
    e.preventDefault()
    if (!pw || busy) return
    setErr(null)
    setBusy(true)
    try {
      const res = await fetch('/api/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw }),
      })
      if (res.ok) onLogin(pw)
      else if (res.status === 401) setErr('Contraseña incorrecta.')
      else setErr('No se pudo verificar la contraseña, intenta de nuevo.')
    } catch {
      setErr('Error de red, intenta de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ ...page, maxWidth: '380px', paddingTop: '80px' }}>
      <h1 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '4px' }}>Catálogo · Admin</h1>
      <p style={{ fontSize: '13px', color: '#616a75', marginTop: 0 }}>Meat Connection</p>
      <form onSubmit={submit}>
        <TextField label="Contraseña" type="password" value={pw} onChange={setPw} />
        <button type="submit" disabled={busy}
          style={{ ...btnPrimary, padding: '9px 16px', fontSize: '13px', opacity: busy ? 0.6 : 1, cursor: busy ? 'default' : 'pointer' }}>
          {busy ? 'Verificando…' : 'Entrar'}
        </button>
        {err && <div style={{ marginTop: '10px', fontSize: '12px', color: '#9b1c1c' }}>{err}</div>}
      </form>
    </div>
  )
}

export default function AdminApp() {
  const [pw, setPw] = React.useState(() => { try { return sessionStorage.getItem(PW_KEY) || '' } catch { return '' } })
  const [authed, setAuthed] = React.useState(() => { try { return !!sessionStorage.getItem(PW_KEY) } catch { return false } })
  const [catalog, setCatalog] = React.useState(() => clone(RAW_CATALOG))
  const [status, setStatus] = React.useState(null) // { ok, msg }
  const [saving, setSaving] = React.useState(false)
  const [section, setSection] = React.useState('products')
  const [detailIndex, setDetailIndex] = React.useState(null) // index into catalog, or null = list
  const [selected, setSelected] = React.useState(() => new Set())
  const [query, setQuery] = React.useState('')
  const [filterCat, setFilterCat] = React.useState('all')
  const [sort, setSort] = React.useState('manual')
  React.useEffect(() => { setSelected(new Set()) }, [query, filterCat, sort, section])

  // Snapshot of the last-saved (pruned) catalog. dirty = current prune differs.
  const [savedJson, setSavedJson] = React.useState(() => JSON.stringify(pruneCatalog(clone(RAW_CATALOG))))
  const dirty = React.useMemo(() => JSON.stringify(pruneCatalog(catalog)) !== savedJson, [catalog, savedJson])

  function login(password) {
    try { sessionStorage.setItem(PW_KEY, password) } catch {}
    setPw(password); setAuthed(true)
  }
  function logout() {
    try { sessionStorage.removeItem(PW_KEY) } catch {}
    setPw(''); setAuthed(false)
  }
  const setProduct = (i, next) => setCatalog((c) => c.map((p, k) => (k === i ? next : p)))
  const moveProduct = (i, d) => setCatalog((c) => move(c, i, d))
  const removeProduct = (i) => { setCatalog((c) => c.filter((_, k) => k !== i)); setDetailIndex(null) }
  const addProduct = () => { setDetailIndex(catalog.length); setCatalog((c) => [...c, newProduct()]) }

  const bulkAvailable = (val) => {
    setCatalog((c) => c.map((p, i) => (selected.has(rowKey(p, i)) ? { ...p, available: val } : p)))
    setSelected(new Set())
  }
  const bulkDelete = () => {
    if (!window.confirm(`¿Eliminar ${selected.size} producto(s)?`)) return
    setCatalog((c) => c.filter((p, i) => !selected.has(rowKey(p, i))))
    setSelected(new Set())
    setDetailIndex(null)
  }
  const clearFilters = () => { setQuery(''); setFilterCat('all'); setSort('manual') }

  async function save() {
    setStatus(null)
    const pruned = assignProductSlugs(pruneCatalog(catalog), retiredProductSlugs)
    const err = validate(pruned)
    if (err) { setStatus({ ok: false, msg: err }); return }
    setSaving(true)
    try {
      const res = await fetch('/api/save-products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw, products: pruned }),
      })
      if (res.ok) {
        setStatus({ ok: true, msg: 'Guardado. El sitio se actualizará en ~1 minuto.' })
        const savedSlugs = new Map(pruned.map((p) => [p.id, p.slug]))
        setCatalog((rows) => rows.map((p) => p.slug || !savedSlugs.has(p.id.trim()) ? p : { ...p, slug: savedSlugs.get(p.id.trim()) }))
        setSavedJson(JSON.stringify(pruneCatalog(pruned)))
      } else if (res.status === 401) {
        setStatus({ ok: false, msg: 'Contraseña incorrecta.' })
        logout()
      } else {
        let detail = ''
        try { const j = await res.json(); detail = j.detail || j.error || '' } catch {}
        setStatus({ ok: false, msg: 'No se pudo guardar, intenta de nuevo.' + (detail ? ` (${detail})` : '') })
      }
    } catch (e) {
      setStatus({ ok: false, msg: 'Error de red, intenta de nuevo.' })
    } finally {
      setSaving(false)
    }
  }

  if (!authed) return <LoginGate onLogin={login} />

  const q = query.trim().toLowerCase()
  const rows = catalog.map((p, i) => [p, i])
    .filter(([p]) => filterCat === 'all' || p.cat === filterCat)
    .filter(([p]) => !q || `${p.id} ${(p.es && p.es.name) || ''} ${(p.en && p.en.name) || ''}`.toLowerCase().includes(q))
  if (sort === 'name') rows.sort((a, b) => ((a[0].es && a[0].es.name) || a[0].id).localeCompare((b[0].es && b[0].es.name) || b[0].id))
  else if (sort === 'cat') rows.sort((a, b) => a[0].cat.localeCompare(b[0].cat) || ((a[0].es && a[0].es.name) || '').localeCompare((b[0].es && b[0].es.name) || ''))
  const canMove = sort === 'manual' && !q && filterCat === 'all'
  const catOptions = categoryOptions(catalog)

  const navItem = (id, label, count) => (
    <button type="button" onClick={() => { setSection(id); setDetailIndex(null) }} style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', textAlign: 'left',
      border: 'none', borderRadius: '8px', padding: '9px 12px', marginBottom: '2px', cursor: 'pointer', fontSize: '13px',
      fontFamily: ADMIN_FONT, fontWeight: section === id ? 700 : 500,
      background: section === id ? '#e8eaec' : 'transparent', color: '#1a1a1a',
    }}>{label}{count != null && <span style={{ fontSize: '11px', color: '#616a75' }}>{count}</span>}</button>
  )

  return (
    <div style={{ minHeight: '100vh', fontFamily: ADMIN_FONT, color: '#1a1a1a', background: '#f1f2f4' }}>
      <header style={{ position: 'sticky', top: 0, zIndex: 20, display: 'flex', alignItems: 'center', gap: '12px',
        padding: '10px 20px', background: '#fff', borderBottom: '1px solid #e1e3e5' }}>
        <a href="/" title="Ir al sitio"
          onClick={(e) => { if (dirty && !window.confirm('Tienes cambios sin guardar. ¿Salir al sitio de todos modos?')) e.preventDefault() }}
          style={{ display: 'block', lineHeight: 0 }}>
          <img src={window.MC_LOGO_INK} alt="Meat Connection" style={{ height: '26px', display: 'block' }} />
        </a>
        <span style={{ fontSize: '11px', fontWeight: 600, color: '#616a75', background: '#e8eaec', borderRadius: '6px', padding: '2px 8px' }}>Admin</span>
        <div style={{ flex: 1 }} />
        {section === 'products' && dirty && (
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#8a6116' }}>● Cambios sin guardar</span>
        )}
        {section === 'products' && (
          <button type="button" disabled={saving || !dirty} onClick={save}
            style={{ ...btnPrimary, opacity: saving || !dirty ? 0.5 : 1, cursor: saving || !dirty ? 'default' : 'pointer' }}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        )}
        <button type="button" style={btn} onClick={logout}>Salir</button>
      </header>

      {status && (
        <div style={{ position: 'fixed', top: '62px', right: '20px', zIndex: 30, maxWidth: '420px',
          display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px 14px', borderRadius: '10px',
          fontSize: '13px', boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
          background: status.ok ? '#d1f0d9' : '#fdecea', color: status.ok ? '#0a6c2e' : '#9b1c1c',
          border: `1px solid ${status.ok ? '#a3d9b1' : '#f5c2c0'}` }}>
          <span>{status.msg}</span>
          <button type="button" onClick={() => setStatus(null)} aria-label="Cerrar"
            style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit', fontSize: '14px', lineHeight: 1, padding: 0 }}>✕</button>
        </div>
      )}

      <div style={{ display: 'flex' }}>
        <aside style={{ width: '210px', flex: 'none', borderRight: '1px solid #e1e3e5', background: '#fff',
          padding: '14px 10px', position: 'sticky', top: '53px', alignSelf: 'flex-start',
          height: 'calc(100vh - 53px)', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
          {navItem('products', 'Productos', catalog.length)}
          {navItem('categories', 'Categorías', CATEGORY_LIST.length)}
          {navItem('media', 'Medios', IMAGE_FILES.length)}
          <div style={{ flex: 1 }} />
        </aside>

        <main style={{ flex: 1, minWidth: 0, padding: '22px 26px 80px', maxWidth: '1080px' }}>
          {!(section === 'products' && detailIndex != null) && (
            <h1 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 16px' }}>
              {section === 'products' ? 'Productos' : section === 'categories' ? 'Categorías' : 'Medios'}
            </h1>
          )}

          {section === 'products' && detailIndex != null && catalog[detailIndex] && (
            <ProductDetail product={catalog[detailIndex]} catOptions={catOptions}
              onChange={(next) => setProduct(detailIndex, next)}
              onBack={() => setDetailIndex(null)}
              onRemove={() => removeProduct(detailIndex)} />
          )}

          {section === 'products' && (detailIndex == null || !catalog[detailIndex]) && (
            <ProductsTable
              rows={rows} total={catalog.length}
              query={query} onQuery={setQuery}
              filterCat={filterCat} onFilterCat={setFilterCat}
              sort={sort} onSort={setSort}
              canMove={canMove} catOptions={catOptions}
              selected={selected} onSelected={setSelected}
              onOpen={(i) => setDetailIndex(i)}
              onMove={(i, d) => moveProduct(i, d)}
              onBulkAvailable={bulkAvailable} onBulkDelete={bulkDelete}
              onAdd={addProduct} onClearFilters={clearFilters}
              onExport={() => exportProductsXlsx(catalog, (cat) => {
                const o = catOptions.find((x) => x.value === cat)
                return o ? o.label : cat
              })}
            />
          )}

          {section === 'media' && <MediaLibrary catalog={catalog} />}

          {section === 'categories' && <CategoriesEditor catalog={catalog} />}
        </main>
      </div>
    </div>
  )
}
