import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, ChevronRight, FilePlus2, Info, Layers, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import { cardCls, gradientBtnCls, inputCls, labelCls } from '@/lib/ui'
import { formatFecha, formatMoney } from '@/lib/prebills'
import {
  filtrosDe, generable, generar, getVistaPrevia, nuevaSolicitud, totalesSeleccion, validarRango,
  type Filtros, type Grupo, type Periodo, type Resultado, type VistaPrevia,
} from '@/lib/generar'

const PERIODOS: { id: Periodo; label: string }[] = [
  { id: 'todo', label: 'Todo lo pendiente' }, { id: 'mes_actual', label: 'Este mes' }, { id: 'mes_pasado', label: 'Mes pasado' }, { id: 'rango', label: 'Otro rango' },
]
const seg = (on: boolean) => cn('px-3 h-8 text-xs font-semibold rounded-md border whitespace-nowrap', on ? 'bg-white text-theme-text shadow-sm border-slate-200' : 'text-slate-500 border-transparent hover:bg-theme-light')

export function GenerarPrebills({ org, onAbrir, onError, onCreadas }: {
  org: string; onAbrir: (id: number) => void; onError: (title: string, e: unknown) => void; onCreadas: () => void
}) {
  // ── Filtros ──
  const [periodo, setPeriodo] = useState<Periodo>('todo')
  const [rango, setRango] = useState({ desde: '', hasta: '' })
  const [moneda, setMoneda] = useState('')
  // null = rango incompleto o al revés: sin vista previa y sin poder generar.
  const filtros: Filtros | null = useMemo(() => filtrosDe(periodo, rango, moneda), [periodo, rango, moneda])
  const errRango = periodo === 'rango' && (rango.desde || rango.hasta) ? validarRango(rango.desde, rango.hasta) : null

  // ── Vista previa ──
  // `filtros` de la vista = con los que se armó lo que se ve; se genera con esos mismos, no con lo que haya en los campos.
  const [vista, setVista] = useState<{ data: VistaPrevia | null; filtros: Filtros | null; loading: boolean; error: string }>({ data: null, filtros: null, loading: false, error: '' })
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const solicitud = useRef(nuevaSolicitud())
  const pedido = useRef(0) // solo la última vista previa pedida se muestra
  const cargar = async () => {
    const n = ++pedido.current
    if (!filtros) { setVista({ data: null, filtros: null, loading: false, error: '' }); setSel(new Set()); return }
    setVista(v => ({ ...v, loading: true, error: '' }))
    try {
      const data = await getVistaPrevia(org, filtros)
      if (n !== pedido.current) return
      setVista({ data, filtros, loading: false, error: '' })
      setSel(new Set(data.grupos.filter(generable).map(g => g.clave)))
      solicitud.current = nuevaSolicitud() // filtros nuevos = solicitud nueva
    } catch (e) {
      if (n !== pedido.current) return
      setVista({ data: null, filtros: null, loading: false, error: e instanceof Error ? e.message : 'No se pudo armar la vista previa.' }); setSel(new Set())
    }
  }
  useEffect(() => { void cargar() }, [filtros?.desde, filtros?.hasta, filtros?.moneda, filtros === null]) // eslint-disable-line react-hooks/exhaustive-deps

  const grupos = vista.data?.grupos ?? []
  const elegibles = grupos.filter(generable)
  const totSel = useMemo(() => totalesSeleccion(grupos, sel), [grupos, sel])
  const toggle = (k: string) => setSel(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const toggleTodos = () => setSel(s => s.size === elegibles.length ? new Set() : new Set(elegibles.map(g => g.clave)))
  const abrir = (k: string) => setAbiertos(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  // ── Generar ──
  const [generando, setGenerando] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const busy = useRef(false)
  const lanzar = async () => {
    const usados = vista.filtros
    if (busy.current || !sel.size || !usados || vista.loading) return
    const resumen = totSel.map(t => `${t.grupos} Prebill(s) en ${t.moneda}: ${formatMoney(t.total, t.moneda)}`).join('\n')
    if (!window.confirm(`¿Generar ${sel.size} Prebill(s) en borrador?\n\n${resumen}\n\nSe crean todas o ninguna. No se escribe en Books.`)) return
    busy.current = true; setGenerando(true)
    try {
      const r = await generar(org, solicitud.current, usados, [...sel])
      setResultado(r)
      toast.success(`${r.creadas.length} Prebill(s) generada(s)${r.repetido ? ' (ya estaban creadas)' : ''}.`)
      solicitud.current = nuevaSolicitud()
      onCreadas()
      void cargar()
    } catch (e) { onError('No se generaron las Prebills', e) }
    finally { busy.current = false; setGenerando(false) }
  }

  return (
    <div className="space-y-4">
      <div className={cardCls}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1"><span className={cn(labelCls, 'block')}>Periodo del trabajo</span>
            <div role="radiogroup" aria-label="Periodo" className="flex flex-wrap gap-1 bg-slate-50 p-1 rounded-lg border border-slate-200">
              {PERIODOS.map(p => <button key={p.id} type="button" role="radio" aria-checked={periodo === p.id} className={seg(periodo === p.id)} onClick={() => setPeriodo(p.id)}>{p.label}</button>)}
            </div>
          </div>
          {periodo === 'rango' && (
            <>
              <label className="space-y-1"><span className={cn(labelCls, 'block')}>Desde</span><Input type="date" className={cn(inputCls, 'w-40')} value={rango.desde} onChange={e => setRango(r => ({ ...r, desde: e.target.value }))} /></label>
              <label className="space-y-1"><span className={cn(labelCls, 'block')}>Hasta</span><Input type="date" className={cn(inputCls, 'w-40')} value={rango.hasta} onChange={e => setRango(r => ({ ...r, hasta: e.target.value }))} /></label>
            </>
          )}
          <label className="space-y-1"><span className={cn(labelCls, 'block')}>Moneda</span>
            <select className={cn(inputCls, 'w-32 px-2 border')} value={moneda} onChange={e => setMoneda(e.target.value)}><option value="">Todas</option><option>MXN</option><option>USD</option><option>EUR</option></select></label>
          <Button variant="outline" className="h-9 gap-1.5 border-slate-200" disabled={vista.loading} onClick={() => void cargar()}><RefreshCw className={cn('w-3.5 h-3.5', vista.loading && 'animate-spin')} />Actualizar</Button>
        </div>
        {errRango && <p role="alert" className="mt-2 text-xs text-red-700">{errRango}</p>}
        <p className="mt-2 text-[11px] text-slate-500">
          {vista.filtros?.desde ? `Trabajo del ${formatFecha(vista.filtros.desde)} al ${formatFecha(vista.filtros.hasta!)}.` : 'Todo lo liberado que todavía no está en una Prebill.'} Cada proyecto dice si va con su cliente (una Prebill por cliente, dividida por proyecto) o en una Prebill propia; se cambia en Configuración del proyecto.
        </p>
      </div>

      {resultado && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
          <p className="text-sm font-semibold text-emerald-800 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />{resultado.creadas.length} Prebill(s) creada(s) en borrador{resultado.repetido ? ' (esta solicitud ya se había hecho)' : ''}</p>
          <ul className="text-xs divide-y divide-emerald-100">
            {resultado.creadas.map(c => (
              <li key={c.prebill_id} className="py-1 flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="font-semibold text-emerald-900 hover:underline" onClick={() => onAbrir(c.prebill_id)}>Prebill #{c.prebill_id}</button>
                <span className="text-emerald-900">{c.cliente_nombre}{c.proyecto_nombre ? ` · ${c.proyecto_nombre}` : ''}</span>
                <span className="tabular-nums font-semibold">{formatMoney(c.total, c.moneda)}</span>
              </li>
            ))}
          </ul>
          {!!resultado.omitidos.length && <ul className="text-xs text-amber-800 list-disc pl-5">{resultado.omitidos.map(o => <li key={o.clave}>{o.clave}: {o.motivo}</li>)}</ul>}
        </div>
      )}

      <div className={cardCls}>
        {vista.error && <p role="alert" className="text-sm text-red-700">{vista.error}</p>}
        {!filtros && !errRango && <p role="status" className="text-sm text-slate-600">Elige las dos fechas del rango para ver lo pendiente.</p>}
        {vista.loading && !vista.data && <p role="status" className="text-sm text-slate-600 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-theme-text" />Calculando lo pendiente…</p>}
        {vista.data && (
          !grupos.length ? (
            <p className="text-sm text-emerald-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />No hay nada pendiente de generar{vista.filtros?.desde ? ' en este periodo' : ''}.</p>
          ) : (
            <div className={cn('space-y-3', vista.loading && 'opacity-50')}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
                  <Checkbox checked={!!elegibles.length && sel.size === elegibles.length} onCheckedChange={toggleTodos} disabled={!elegibles.length} />
                  {grupos.length} Prebill(s) por generar
                </label>
                <span className="text-xs text-slate-500">{vista.data.totales_por_moneda.map(t => `${formatMoney(t.total_generable ?? t.total, t.moneda)}`).join(' · ')}</span>
              </div>
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {grupos.map(g => <FilaGrupo key={g.clave} g={g} marcado={sel.has(g.clave)} onMarcar={() => toggle(g.clave)} abierto={abiertos.has(g.clave)} onAbrir={() => abrir(g.clave)} />)}
              </ul>
              {(vista.data.excluido.tiempos + vista.data.excluido.gastos + vista.data.excluido.cargos_fijos > 0) && (
                <p className="text-[11px] text-slate-500 flex items-start gap-1"><Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />No entran: {vista.data.excluido.motivos.join(' · ')}</p>
              )}
            </div>
          )
        )}
      </div>

      {!!grupos.length && (
        <div className="sticky bottom-2 border border-theme-border rounded-xl bg-white/95 backdrop-blur p-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700">{sel.size ? <>Seleccionadas: <b>{totSel.map(t => `${t.grupos} · ${formatMoney(t.total, t.moneda)}`).join(' + ')}</b></> : 'Marca las Prebills que quieres generar.'}</p>
          <Button className={cn('h-10 gap-1.5 border-0', gradientBtnCls)} disabled={!sel.size || !vista.filtros || generando || vista.loading} onClick={() => void lanzar()}>
            {generando ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus2 className="w-4 h-4" />}Generar {sel.size || ''} Prebill(s)
          </Button>
        </div>
      )}
    </div>
  )
}

function FilaGrupo({ g, marcado, onMarcar, abierto, onAbrir }: { g: Grupo; marcado: boolean; onMarcar: () => void; abierto: boolean; onAbrir: () => void }) {
  const puede = generable(g)
  return (
    <li className={cn('p-3', marcado && 'bg-theme-light/40')}>
      <div className="flex items-start gap-3">
        <Checkbox className="mt-1" checked={marcado} onCheckedChange={onMarcar} disabled={!puede} aria-label={`Generar ${g.cliente_nombre}`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-800">{g.cliente_nombre}</span>
            <span className={cn('text-[10px] font-semibold rounded px-1.5 py-0.5 border', g.agrupacion === 'proyecto' ? 'bg-violet-50 text-violet-800 border-violet-200' : 'bg-slate-50 text-slate-600 border-slate-200')}>
              {g.agrupacion === 'proyecto' ? `Prebill propia: ${g.proyecto_nombre}` : `Por cliente · ${g.proyectos.length} proyecto(s)`}
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            {g.lineas.tiempos} tiempo(s) · {g.lineas.gastos} gasto(s) · {g.lineas.cargos_fijos} fijo(s)
            {g.fechas.desde ? ` · ${formatFecha(g.fechas.desde)}${g.fechas.hasta && g.fechas.hasta !== g.fechas.desde ? ` – ${formatFecha(g.fechas.hasta)}` : ''}` : ''}
            {g.responsable_facturacion ? ` · responsable ${g.responsable_facturacion}` : ' · sin responsable'}
          </p>
          {!!g.bloqueantes.length && <ul role="alert" className="mt-1 text-[11px] text-red-700 list-disc pl-4">{g.bloqueantes.map(b => <li key={b}>{b}</li>)}</ul>}
          {!!g.avisos.length && <ul className="mt-1 text-[11px] text-amber-800 list-disc pl-4">{g.avisos.map(a => <li key={a}>{a}</li>)}</ul>}
          {g.proyectos.length > 0 && (
            <button type="button" onClick={onAbrir} aria-expanded={abierto} className="mt-1 text-[11px] text-theme-text inline-flex items-center gap-0.5">
              <ChevronRight className={cn('w-3 h-3 transition-transform', abierto && 'rotate-90')} /><Layers className="w-3 h-3" />Ver por proyecto
            </button>
          )}
          {abierto && (
            <table className="mt-1 w-full text-[11px]">
              <tbody className="divide-y divide-slate-100">
                {g.proyectos.map(p => (
                  <tr key={p.proyecto_id}><td className="py-1 pr-2">{p.proyecto_nombre}</td><td className="py-1 pr-2 text-slate-500 whitespace-nowrap">{p.tiempos} t · {p.horas} h · {p.gastos} g · {p.cargos_fijos} f</td><td className="py-1 text-right tabular-nums whitespace-nowrap">{formatMoney(p.total, g.moneda)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="text-right shrink-0">
          <p className="font-bold tabular-nums">{formatMoney(g.totales.total, g.moneda)}</p>
          <p className="text-[10px] text-slate-500 tabular-nums">hon. {formatMoney(g.totales.honorarios)}{g.totales.gastos ? ` · gastos ${formatMoney(g.totales.gastos)}` : ''}{g.totales.fijos ? ` · fijos ${formatMoney(g.totales.fijos)}` : ''}</p>
          {!puede && !g.bloqueantes.length && <p className="text-[10px] text-slate-400 flex items-center gap-1 justify-end"><AlertTriangle className="w-3 h-3" />sin líneas</p>}
        </div>
      </div>
    </li>
  )
}
