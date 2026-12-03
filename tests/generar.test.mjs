import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const toModule = source => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText).toString('base64')
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const api = read('../src/lib/api.ts').replace(/import\.meta\.env\.DEV/g, 'true').replace(/import\.meta\.env\.\w+/g, 'undefined')
const lib = await import(toModule(read('../src/lib/generar.ts').replace("from './api'", `from '${toModule(api)}'`)))

const g = (clave, moneda, total, o = {}) => ({ clave, moneda, totales: { total, honorarios: total, gastos: 0, fijos: 0 }, lineas: { tiempos: 1, gastos: 0, cargos_fijos: 0 }, bloqueantes: [], ...o })

test('periodos: este mes y mes pasado (enero → diciembre)', () => {
  assert.deepEqual(lib.rangoPeriodo('mes_actual', new Date(2026, 10, 25)), { desde: '2026-11-01', hasta: '2026-11-30' })
  assert.deepEqual(lib.rangoPeriodo('mes_pasado', new Date(2026, 0, 5)), { desde: '2025-12-01', hasta: '2025-12-31' })
  assert.deepEqual(lib.rangoPeriodo('mes_pasado', new Date(2024, 2, 1)), { desde: '2024-02-01', hasta: '2024-02-29' })
  assert.equal(lib.rangoPeriodo('todo'), null)
  assert.equal(lib.validarRango('2026-11-02', '2026-11-01'), 'La fecha inicial es posterior a la final.')
})

test('query solo con lo elegido', () => {
  assert.equal(lib.filtrosQuery({}), '')
  assert.equal(lib.filtrosQuery({ desde: '2026-10-01', hasta: '2026-10-31', moneda: 'MXN', cliente_id: null }), '?desde=2026-10-01&hasta=2026-10-31&moneda=MXN')
  assert.equal(lib.filtrosQuery({ desde: '2026-10-01' }), '')
})

test('generable y totales de la selección por moneda', () => {
  const grupos = [g('c:1:MXN', 'MXN', 100), g('p:2:MXN', 'MXN', 50.25), g('c:3:USD', 'USD', 10), g('c:4:MXN', 'MXN', 9, { bloqueantes: ['x'] })]
  assert.equal(lib.generable(grupos[3]), false)
  assert.deepEqual(lib.totalesSeleccion(grupos, new Set(['c:1:MXN', 'p:2:MXN', 'c:3:USD'])), [{ moneda: 'MXN', grupos: 2, total: 150.25 }, { moneda: 'USD', grupos: 1, total: 10 }])
  assert.match(lib.nuevaSolicitud(), /^gen-[\w-]{8,}$/)
})

test('generar: cuerpo con confirmar y la misma solicitud; red caída = incierto', async () => {
  const original = globalThis.fetch
  try {
    let body
    globalThis.fetch = async (u, o) => { body = JSON.parse(o.body); return new Response(JSON.stringify({ creadas: [], omitidos: [] }), { status: 200 }) }
    await lib.generar('1', 'gen-abcdefgh', { desde: '2026-10-01', hasta: '2026-10-31', moneda: null }, ['c:1:MXN'])
    assert.deepEqual(body, { confirmar: true, solicitud_id: 'gen-abcdefgh', desde: '2026-10-01', hasta: '2026-10-31', grupos: ['c:1:MXN'] })
    globalThis.fetch = async () => { throw new TypeError('x') }
    await assert.rejects(lib.generar('1', 'gen-abcdefgh', {}, []), e => e.uncertain === true)
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'solicitud_id repetido con otros filtros', stage: 'validation', outcome_unknown: false }), { status: 409 })
    await assert.rejects(lib.generar('1', 'gen-abcdefgh', {}, []), e => e.uncertain === false && /repetido/.test(e.message))
  } finally { globalThis.fetch = original }
})

test('filtrosDe: rango incompleto o al revés = null (no se genera "todo lo pendiente" por error)', () => {
  const hoy = new Date(2026, 10, 25)
  assert.equal(lib.filtrosDe('rango', { desde: '', hasta: '' }, '', hoy), null)
  assert.equal(lib.filtrosDe('rango', { desde: '2026-11-01', hasta: '' }, 'MXN', hoy), null)
  assert.equal(lib.filtrosDe('rango', { desde: '2026-11-30', hasta: '2026-11-01' }, '', hoy), null)
  assert.deepEqual(lib.filtrosDe('rango', { desde: '2026-11-01', hasta: '2026-11-15' }, 'USD', hoy), { desde: '2026-11-01', hasta: '2026-11-15', moneda: 'USD' })
  assert.deepEqual(lib.filtrosDe('mes_actual', { desde: '', hasta: '' }, '', hoy), { desde: '2026-11-01', hasta: '2026-11-30', moneda: null })
  assert.deepEqual(lib.filtrosDe('todo', { desde: '2026-11-01', hasta: '' }, '', hoy), { moneda: null })
})
