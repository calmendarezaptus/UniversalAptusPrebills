import { API_BASE } from './api'

// Generación masiva de Prebills (prebill_services → ReportesSandbox). Cada proyecto dice si va con su
// cliente (una Prebill por cliente y moneda, dividida por proyecto) o en una Prebill propia. La vista previa
// no crea nada; generar exige confirmar y un solicitud_id: repetirlo no crea otras (devuelve lo mismo).
export interface ProyectoGrupo {
  proyecto_id: number; proyecto_nombre: string; tiempos: number; horas: number; gastos: number; cargos_fijos: number
  honorarios: number; gastos_monto: number; fijos: number; total: number
}
export interface Grupo {
  clave: string; agrupacion: 'cliente' | 'proyecto'; cliente_id: string; cliente_nombre: string; moneda: string
  proyecto_id: number | null; proyecto_nombre: string | null; proyectos: ProyectoGrupo[]
  lineas: { tiempos: number; gastos: number; cargos_fijos: number }; totales: { honorarios: number; gastos: number; fijos: number; total: number }
  fechas: { desde: string | null; hasta: string | null }; responsable_facturacion: string | null; avisos: string[]; bloqueantes: string[]
}
export interface VistaPrevia {
  filtros: Filtros; grupos: Grupo[]
  totales_por_moneda: { moneda: string; grupos: number; total: number; grupos_generables?: number; total_generable?: number }[]
  excluido: { tiempos: number; gastos: number; cargos_fijos: number; motivos: string[] }
}
export interface Resultado {
  solicitud_id: string; repetido?: boolean
  creadas: { prebill_id: number; clave: string; cliente_nombre: string; proyecto_nombre: string | null; moneda: string; total: number; lineas: { tiempos: number; gastos: number; cargos_fijos: number } }[]
  omitidos: { clave: string; motivo: string }[]
  totales_por_moneda: { moneda: string; grupos: number; total: number }[]
}
export interface Filtros { desde?: string | null; hasta?: string | null; cliente_id?: string | null; moneda?: string | null }

// ── Periodo ──
export type Periodo = 'todo' | 'mes_actual' | 'mes_pasado' | 'rango'
const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const ultimo = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
export function rangoPeriodo(p: Periodo, hoy = new Date()): { desde: string; hasta: string } | null {
  const y = hoy.getFullYear(), m = hoy.getMonth() + 1
  if (p === 'mes_actual') return { desde: iso(y, m, 1), hasta: iso(y, m, ultimo(y, m)) }
  if (p === 'mes_pasado') { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return { desde: iso(py, pm, 1), hasta: iso(py, pm, ultimo(py, pm)) } }
  return null
}
export function validarRango(desde: string, hasta: string): string | null {
  if (!desde || !hasta) return 'Elige las dos fechas.'
  if (desde > hasta) return 'La fecha inicial es posterior a la final.'
  return null
}
// Filtros de la pantalla → filtros de la API. null = rango incompleto o al revés: no hay vista previa
// válida y no se puede generar (antes se mandaba sin fechas, o sea, todo lo pendiente).
export function filtrosDe(periodo: Periodo, rango: { desde: string; hasta: string }, moneda: string, hoy = new Date()): Filtros | null {
  if (periodo === 'rango' && validarRango(rango.desde, rango.hasta)) return null
  const r = periodo === 'rango' ? { desde: rango.desde, hasta: rango.hasta } : rangoPeriodo(periodo, hoy)
  return { ...(r ?? {}), moneda: moneda || null }
}
export function filtrosQuery(f: Filtros): string {
  const q = new URLSearchParams()
  if (f.desde && f.hasta) { q.set('desde', f.desde); q.set('hasta', f.hasta) }
  if (f.cliente_id) q.set('cliente_id', f.cliente_id)
  if (f.moneda) q.set('moneda', f.moneda)
  const s = q.toString()
  return s ? '?' + s : ''
}

export const generable = (g: Grupo) => !g.bloqueantes.length && (g.lineas.tiempos + g.lineas.gastos + g.lineas.cargos_fijos) > 0
export function totalesSeleccion(grupos: Grupo[], sel: Set<string>) {
  const m = new Map<string, { moneda: string; grupos: number; total: number }>()
  for (const g of grupos) {
    if (!sel.has(g.clave)) continue
    const t = m.get(g.moneda) ?? { moneda: g.moneda, grupos: 0, total: 0 }
    t.grupos += 1; t.total = Math.round((t.total + g.totales.total) * 100) / 100
    m.set(g.moneda, t)
  }
  return [...m.values()]
}
export const nuevaSolicitud = () => 'gen-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)

// ── API ──
type Fail = Error & { uncertain?: boolean }
const url = (org: string, path: string) => `${API_BASE}/${encodeURIComponent(org)}/${path}`
export async function getVistaPrevia(org: string, f: Filtros): Promise<VistaPrevia> {
  let r: Response
  try { r = await fetch(url(org, 'prebills/generar/vista-previa' + filtrosQuery(f))) } catch { throw new Error('No hay conexión con el servicio de Prebills.') }
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(data?.error || 'No se pudo armar la vista previa.')
  if (!data || !Array.isArray(data.grupos)) throw new Error('Respuesta inesperada del servicio de Prebills.')
  return data
}
// Red caída o respuesta rara = incierto: se reintenta con el MISMO solicitud_id (no duplica).
export async function generar(org: string, solicitudId: string, f: Filtros, grupos: string[]): Promise<Resultado> {
  const body = { confirmar: true, solicitud_id: solicitudId, ...(f.desde && f.hasta ? { desde: f.desde, hasta: f.hasta } : {}), ...(f.cliente_id ? { cliente_id: f.cliente_id } : {}), ...(f.moneda ? { moneda: f.moneda } : {}), grupos }
  let r: Response
  try { r = await fetch(url(org, 'prebills/generar'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) }) }
  catch { throw Object.assign(new Error('Se perdió la respuesta. Vuelve a pulsar "Generar": se reintenta la misma solicitud y no se duplica nada.'), { uncertain: true }) as Fail }
  const data = await r.json().catch(() => null)
  if (!r.ok) {
    const uncertain = data?.outcome_unknown === true || (!data?.stage && r.status >= 500)
    throw Object.assign(new Error(`${data?.error || `No se pudieron generar (HTTP ${r.status}).`}${uncertain ? ' Vuelve a pulsar "Generar" para reintentar la misma solicitud.' : ''}`), { uncertain }) as Fail
  }
  if (!data || !Array.isArray(data.creadas)) throw Object.assign(new Error('No se pudo confirmar. Vuelve a pulsar "Generar" para reintentar la misma solicitud.'), { uncertain: true }) as Fail
  return data
}
