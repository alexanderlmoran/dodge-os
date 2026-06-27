import { useEffect, useState, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react'
import { api, setVehicle } from './api'
import { fmtMiles, fmtDate, snapValue } from '../util'
import { gradeScan, gradeColor, TONE_COLOR, type ScanGrade } from '../alerts/grade'
import { PLAYBOOKS, playbookFor, type Playbook } from '../playbooks'
import type { DashboardPayload, Alert, ItemStatus, Severity, Expense, ServiceLogEntry, Finances, ScanSummary, LiveSnapshot, DtcEvent, OilStatus, Trip, Photo, Vehicle, FuelStatus, MonthSpend } from '../types'

const SEV_COLOR: Record<Severity, string> = {
  critical: 'var(--critical)', pending: 'var(--pending)', upcoming: 'var(--upcoming)', info: 'var(--muted)',
}
const BAND_COLOR: Record<string, string> = {
  healthy: 'var(--ok)', watch: 'var(--pending)', attention: 'var(--attention)', 'service now': 'var(--critical)',
}
const STATUS_COLOR: Record<ItemStatus['status'], string> = {
  ok: 'var(--ok)', upcoming: 'var(--upcoming)', due: 'var(--pending)', overdue: 'var(--critical)',
}
const CATEGORIES = ['parts', 'fluids', 'tools', 'cosmetic', 'labor', 'tax', 'other']
const KEEP_COLOR: Record<string, string> = {
  hold: 'var(--ok)', watch: 'var(--pending)', reconsider: 'var(--critical)', unknown: 'var(--muted)',
}
const OIL_COLOR: Record<string, string> = {
  good: 'var(--ok)', watch: 'var(--pending)', high: 'var(--critical)', unknown: 'var(--muted)',
}
const money = (n: number | null | undefined) =>
  n == null ? '—' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const trimStyle = (v: number | null) => (v == null ? undefined : { color: Math.abs(v) > 10 ? 'var(--critical)' : 'var(--ok)' })

export default function App() {
  const [data, setData] = useState<DashboardPayload | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [logFor, setLogFor] = useState<ItemStatus | null>(null)
  const [addSvc, setAddSvc] = useState(false)
  const [addOil, setAddOil] = useState(false)
  const [addFuel, setAddFuel] = useState(false)
  const [analyzing, setAnalyzing] = useState<number | null>(null)
  const [scanOpen, setScanOpen] = useState<ScanSummary | null>(null)
  const [editSvc, setEditSvc] = useState<ServiceLogEntry | null>(null)
  const [editExp, setEditExp] = useState<Expense | 'new' | null>(null)
  const [research, setResearch] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [toast, setToast] = useState<{ t: string; d?: string } | null>(null)
  const [tab, setTab] = useState<'dashboard' | 'maintenance' | 'spending' | 'diagnostics'>('dashboard')
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [addVehicle, setAddVehicle] = useState(false)

  useEffect(() => { refresh(); api.getVehicles().then(setVehicles).catch(() => {}) }, [])
  const switchVehicle = (id: number) => { setVehicle(id); refresh() }
  async function refresh() { try { setData(await api.getState()) } catch (e) { setErr(String(e)) } }
  const apply = (p: Promise<DashboardPayload>) => p.then(setData).catch((e) => setToast({ t: 'Error', d: String(e) }))

  if (err) return <div className="err">{err}</div>
  if (!data) return <div className="loading">Loading Dodge OS…</div>
  const { vehicle, mileage, readiness, alerts, items, recentServices, expenses, finances, latestScan, scanHistory, oil, fuel, spendTimeline, photos } = data
  const photosFor = (kind: string, refId: number) => photos.filter((p) => p.kind === kind && p.ref_id === refId)
  const onAddPhoto = (kind: string, refId: number) => (dataUrl: string) => apply(api.addPhoto({ kind, ref_id: refId, dataUrl }))
  const onDeletePhoto = (id: number) => apply(api.deletePhoto(id))
  const ordered = [...items].sort((a, b) => rank(a.status) - rank(b.status))
  // Schedule table: soonest-due first, read top-down for "what to do by when". Overdue/due come
  // first by status (so a date-only overdue item like the battery — which has no nextMiles — is
  // never buried at the bottom), then within a tier by the odometer it's due at, then by date.
  const byMiles = [...items].sort((a, b) => {
    const r = rank(a.status) - rank(b.status)
    if (r) return r
    const am = a.nextMiles ?? Infinity, bm = b.nextMiles ?? Infinity
    if (am !== bm) return am - bm
    const ad = a.projectedDueDate ? new Date(a.projectedDueDate).getTime() : Infinity
    const bd = b.projectedDueDate ? new Date(b.projectedDueDate).getTime() : Infinity
    return ad - bd
  })

  const resolveAlert = (a: Alert) => {
    if (a.source === 'schedule') { const it = items.find((i) => i.item.key === a.ref_key); if (it) return setLogFor(it) }
    apply(api.resolveAlert(a.id))
  }
  const acts = (a: Alert) => ({ onSnooze: () => apply(api.snooze(a.id)), onResolve: () => resolveAlert(a) })
  const urgent = alerts.filter((a) => a.severity === 'critical' || a.severity === 'pending')
  const upcoming = alerts.filter((a) => a.severity === 'upcoming' || a.severity === 'info')
  const repairs = alerts.filter((a) => a.source === 'repair' || a.source === 'recall')
  const next = nextService(ordered)
  // at-a-glance metrics
  const grade = latestScan ? gradeScan(latestScan.snapshots, latestScan.dtcs, !!latestScan.scan.mil_on) : null
  const snaps = latestScan?.snapshots ?? []
  const ltft1 = latestScan ? snapValue(snaps, /long term fuel trim bank 1/i) : null
  const ltft2 = latestScan ? snapValue(snaps, /long term fuel trim bank 2/i) : null
  const trims = [ltft1, ltft2].filter((x): x is number => x != null)
  const worstTrim = trims.length ? trims.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m)) : null
  const trimColor = worstTrim == null ? undefined : Math.abs(worstTrim) <= 6 ? 'var(--ok)' : Math.abs(worstTrim) <= 10 ? 'var(--pending)' : 'var(--critical)'
  const coolant = latestScan ? snapValue(snaps, /coolant/i) : null
  const volt = latestScan ? snapValue(snaps, /module voltage|battery voltage/i) : null
  const overdueItems = items.filter((i) => i.status === 'overdue')
  const dueSoonItems = items.filter((i) => i.status === 'upcoming')
  const itemNames = (arr: ItemStatus[]) => (arr.length === 0 ? 'none' : arr.length === 1 ? arr[0].item.label : `${arr[0].item.label} +${arr.length - 1} more`)
  const ks = finances.keepSignal
  const TABS: [typeof tab, string, number][] = [
    ['dashboard', '🏠 Dashboard', urgent.length], ['maintenance', '🔧 Maintenance', repairs.length],
    ['spending', '💵 Spending', 0], ['diagnostics', '📊 Diagnostics', 0],
  ]

  return (
    <div className="app">
      <header className="header">
        <ReadinessRing score={readiness.score} band={readiness.band} />
        <div className="id">
          <div className="vehrow">
            <h1>{vehicle.name}</h1>
            <select className="vehsel" value={vehicle.id}
              onChange={(e) => { const v = e.target.value; if (v === '__add') setAddVehicle(true); else switchVehicle(Number(v)) }}>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              <option value="__add">＋ Add vehicle…</option>
            </select>
          </div>
          <div className="sub">{[vehicle.engine, vehicle.drivetrain, vehicle.obd_adapter].filter(Boolean).join(' · ')}</div>
          {vehicle.vin && <div className="sub" style={{ fontVariant: 'all-small-caps', letterSpacing: 1 }}>VIN {vehicle.vin}</div>}
        </div>
        <div className="spacer" />
        <Odometer mileage={mileage} onSave={(m, n) => apply(api.setMileage(m, n))} />
      </header>

      <nav className="tabs">
        {TABS.map(([k, label, count]) => (
          <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>
            {label}{count > 0 ? <span className="tabcount">{count}</span> : null}
          </button>
        ))}
      </nav>

      {tab === 'dashboard' && (
        <>
          <div className="toprow">
            <button className="primary" onClick={() => setImportOpen(true)}>⬆ Import OBD log</button>
            <button className="ghost" onClick={() => setResearch(true)}>🔎 Research / VIN</button>
            <button className="ghost" style={{ marginLeft: 'auto' }} title="Download a full backup of your data"
              onClick={() => { const a = document.createElement('a'); a.href = '/api/export.db'; a.download = ''; a.click() }}>⬇ Backup</button>
          </div>
          <MetricRow label="Engine health">
            <StatCard label="Scan grade" value={grade ? grade.letter : '—'} color={grade ? gradeColor(grade.letter) : undefined}
              sub={grade ? grade.headline : 'import a log'} />
            <StatCard label="Oil burn" value={oil.ratePer1k != null ? String(oil.ratePer1k) : '—'} color={OIL_COLOR[oil.band]}
              sub={oil.ratePer1k != null ? 'qt / 1k mi' : 'log a top-off'} />
            <StatCard label="Fuel trim" value={worstTrim != null ? `${worstTrim > 0 ? '+' : ''}${worstTrim}%` : '—'} color={trimColor}
              sub={trims.length ? `B1 ${ltft1 ?? '—'}% · B2 ${ltft2 ?? '—'}%` : 'LTFT, worst bank'} />
            <StatCard label="Coolant" value={coolant != null ? `${coolant}°C` : '—'} sub="operating temp" />
            <StatCard label="Charging" value={volt != null ? `${volt}V` : '—'} sub="alternator" />
            <StatCard label="Last scan" value={latestScan ? fmtDate(latestScan.scan.scanned_at) : 'none'}
              sub={latestScan ? (latestScan.scan.mil_on ? 'MIL on' : `${latestScan.dtcs.length} code${latestScan.dtcs.length === 1 ? '' : 's'}`) : 'import a log'} />
          </MetricRow>
          <MetricRow label="Maintenance">
            <StatCard label="Readiness" value={String(readiness.score)} color={BAND_COLOR[readiness.band]} sub={readiness.band} />
            <StatCard label="Overdue" value={String(overdueItems.length)} tone={overdueItems.length > 0 ? 'bad' : 'good'} sub={itemNames(overdueItems)} />
            <StatCard label="Due soon" value={String(dueSoonItems.length)} color={dueSoonItems.length > 0 ? 'var(--upcoming)' : undefined} sub={itemNames(dueSoonItems)} />
            <StatCard label="Next service" value={next?.label ?? '—'} sub={next?.sub} />
          </MetricRow>
          <MetricRow label="Money — keep or sell">
            <StatCard label="Keep / sell" value={ks.label} color={KEEP_COLOR[ks.band]} sub={ks.detail} />
            <StatCard label="Upkeep / mi" value={finances.costPerMile != null ? `$${finances.costPerMile.toFixed(2)}` : '—'}
              sub={finances.milesTracked != null ? `over ${fmtMiles(finances.milesTracked)}` : 'maintenance cost'} />
            <StatCard label="Equity" tone={finances.equity != null && finances.equity < 0 ? 'bad' : 'good'}
              value={finances.equity == null ? '—' : finances.equity >= 0 ? money(finances.equity) : `(${money(-finances.equity)})`} sub="value − loan" />
            <StatCard label="Gas / week" value={fuel.perWeek != null ? money(fuel.perWeek) : '—'}
              sub={fuel.avgMpg != null ? `${fuel.avgMpg} mpg` : 'log a fill-up'} />
            <StatCard label="Spent (12 mo)" value={money(finances.spendLast12mo)} sub={`${money(finances.totalSpend)} maint.`} />
          </MetricRow>
          <Collapsible title="Needs attention" count={urgent.length} tone="var(--critical)" defaultOpen>
            <div className="panel">
              {urgent.length === 0 && <div className="empty">Nothing urgent. 🟢</div>}
              {urgent.map((a) => <AlertCard key={a.id} a={a} {...acts(a)} />)}
            </div>
          </Collapsible>
          {upcoming.length > 0 && (
            <Collapsible title="Coming up" count={upcoming.length} tone="var(--upcoming)" defaultOpen={false}>
              <div className="panel">{upcoming.map((a) => <AlertCard key={a.id} a={a} {...acts(a)} />)}</div>
            </Collapsible>
          )}
          {readiness.breakdown.length > 0 && (
            <Collapsible title={`Why ${readiness.score}`} defaultOpen={false}>
              <div className="panel" style={{ padding: '10px 16px' }}>
                {readiness.breakdown.map((b, i) => (
                  <span key={i} style={{ marginRight: 16, color: 'var(--muted)' }}><span style={{ color: 'var(--critical)' }}>−{b.penalty}</span> {b.factor}</span>
                ))}
              </div>
            </Collapsible>
          )}
        </>
      )}

      {tab === 'maintenance' && (
        <>
          <section>
            <h2>Repairs &amp; recalls {repairs.length > 0 && `(${repairs.length})`}</h2>
            <div className="panel">
              {repairs.length === 0 && <div className="empty">No open repairs or recalls.</div>}
              {repairs.map((a) => <AlertCard key={a.id} a={a} {...acts(a)} />)}
            </div>
          </section>
          <section>
            <h2>Schedule <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>— by odometer due</span></h2>
            <div className="panel">
              <table className="items">
                <thead><tr><th>Item</th><th>Last done</th><th>Next due</th><th></th></tr></thead>
                <tbody>{byMiles.map((it) => <ItemRow key={it.item.id} it={it} onLog={() => setLogFor(it)} />)}</tbody>
              </table>
            </div>
          </section>
          <section>
            <div className="toprow">
              <h2 style={{ margin: 0 }}>Service log</h2>
              <button className="sm ghost" style={{ marginLeft: 'auto' }} onClick={() => setAddSvc(true)}>+ Add service</button>
            </div>
            <div className="panel">
              {recentServices.length === 0 && <div className="empty">No services logged yet.</div>}
              {recentServices.map((s) => (
                <div className="svc clickable" key={s.id} onClick={() => setEditSvc(s)}>
                  <div className="when">{fmtDate(s.performed_at)}</div>
                  <div className="what">
                    <div>{labelFor(items, s.item_key)}{s.mileage != null && <span className="meta"> · {fmtMiles(s.mileage)}</span>}</div>
                    {(s.vendor || s.notes) && <div className="meta">{[s.vendor, s.notes].filter(Boolean).join(' — ')}</div>}
                  </div>
                  {s.cost != null && <div className="cost">{money(s.cost)}</div>}
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {tab === 'spending' && (
        <>
          <WorthItPanel finances={finances} onSave={(b) => apply(api.updateVehicle(vehicle.id, b))} />
          <SpendChart timeline={spendTimeline} />
          <FuelSection fuel={fuel} onAdd={() => setAddFuel(true)} onDelete={(id) => apply(api.deleteFuel(id))} />
          <SpendingSection expenses={expenses} finances={finances} items={items} onAdd={() => setEditExp('new')} onEdit={(e) => setEditExp(e)} />
        </>
      )}

      {tab === 'diagnostics' && (
        <>
          <div className="toprow">
            <button className="primary" onClick={() => setImportOpen(true)}>⬆ Import OBD log</button>
            <button className="ghost" onClick={() => setResearch(true)}>🔎 Research / VIN</button>
            <button className="ghost" style={{ marginLeft: 'auto' }} title="Download a full backup of your data"
              onClick={() => { const a = document.createElement('a'); a.href = '/api/export.db'; a.download = ''; a.click() }}>⬇ Backup</button>
          </div>
          <OilSection oil={oil} onAdd={() => setAddOil(true)} onDelete={(id) => apply(api.deleteOil(id))}
            photosFor={(id) => photosFor('oil', id)} onAddPhoto={(id, url) => onAddPhoto('oil', id)(url)} onDeletePhoto={onDeletePhoto} />
          <PhotoLab photos={photos.filter((p) => p.kind === 'general')} analyzing={analyzing}
            onAdd={(url) => apply(api.addPhoto({ kind: 'general', dataUrl: url }))}
            onDelete={onDeletePhoto}
            onAnalyze={(id) => { setAnalyzing(id); api.analyzePhoto(id).then(setData).catch((e) => setToast({ t: 'Analysis failed', d: String((e as Error).message || e) })).finally(() => setAnalyzing(null)) }} />
          {latestScan ? (
            <section>
              <h2>Last scan · {fmtDate(latestScan.scan.scanned_at)}{latestScan.scan.protocol === 'import' ? ' · imported' : ''}</h2>
              <div className="panel" style={{ padding: '12px 16px' }}>
                <ScanCard snapshots={latestScan.snapshots} dtcs={latestScan.dtcs} milOn={!!latestScan.scan.mil_on} trip={latestScan.trip} />
              </div>
            </section>
          ) : <section><div className="panel empty">No scans yet — import an OBD log to see codes &amp; fuel trims.</div></section>}
          {scanHistory.length > 1 && (
            <section>
              <h2>Earlier scans <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>— click a row to open &amp; grade</span></h2>
              <div className="panel">
                <table className="items">
                  <thead><tr><th>Date</th><th>Grade</th><th>LTFT B1</th><th>LTFT B2</th><th>Coolant</th><th>Codes</th></tr></thead>
                  <tbody>
                    {scanHistory.slice(1).map((sc) => {
                      const g = gradeScan(sc.snapshots, sc.dtcs, !!sc.mil_on)
                      const ltft1 = snapValue(sc.snapshots, /long term fuel trim bank 1/i)
                      const ltft2 = snapValue(sc.snapshots, /long term fuel trim bank 2/i)
                      const coolant = snapValue(sc.snapshots, /coolant/i)
                      return (
                        <tr key={sc.id} className="clickable" onClick={() => setScanOpen(sc)}>
                          <td>{fmtDate(sc.scanned_at)}</td>
                          <td><span className="gradePill" style={{ color: gradeColor(g.letter), borderColor: gradeColor(g.letter) }}>{g.letter}</span></td>
                          <td style={trimStyle(ltft1)}>{ltft1 == null ? '—' : `${ltft1}%`}</td>
                          <td style={trimStyle(ltft2)}>{ltft2 == null ? '—' : `${ltft2}%`}</td>
                          <td className="meta">{coolant == null ? '—' : `${coolant}°C`}</td>
                          <td className="meta">{sc.mil_on ? 'MIL · ' : ''}{sc.dtcs.length}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <Collapsible title="Battery &amp; tires" tone="var(--muted)" defaultOpen={false}>
            <BatteryTires latestScan={latestScan} scanHistory={scanHistory} items={items} recentServices={recentServices} />
          </Collapsible>
          {latestScan && (
            <Collapsible title="Emissions readiness" tone="var(--muted)" defaultOpen={false}>
              <EmissionsPanel latestScan={latestScan} />
            </Collapsible>
          )}
          {(() => {
            const activeCodes = [...new Set((latestScan?.dtcs ?? []).map((d) => d.code))]
            return (
              <>
                {activeCodes.length > 0 ? (
                  <section>
                    <h2>Active codes <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>— set on your car now</span></h2>
                    <div className="panel" style={{ padding: '4px 16px 12px' }}>
                      {activeCodes.map((c) => <PlaybookCard key={c} pb={playbookFor(c)} defaultOpen />)}
                    </div>
                  </section>
                ) : latestScan && (
                  <section>
                    <div className="panel" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span className="chip" style={{ background: 'var(--ok)22', color: 'var(--ok)' }}>✓ No trouble codes</span>
                      <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>Your car has no active or stored codes — nothing is wrong. The playbooks below are just a reference glossary.</span>
                    </div>
                  </section>
                )}
                <Collapsible title="Diagnostic playbooks (reference)" tone="var(--muted)" defaultOpen={false}>
                  <PlaybooksReference />
                </Collapsible>
              </>
            )
          })()}
        </>
      )}

      {logFor && <ServiceModal items={items} initialKey={logFor.item.key} currentMiles={mileage.miles}
        onClose={() => setLogFor(null)} onSubmit={(b) => { setLogFor(null); apply(api.logService(b)) }} />}
      {addSvc && <ServiceModal items={items} currentMiles={mileage.miles}
        onClose={() => setAddSvc(false)} onSubmit={(b) => { setAddSvc(false); apply(api.logService(b)) }} />}
      {addOil && <LogOilModal currentMiles={mileage.miles}
        onClose={() => setAddOil(false)} onSubmit={(b) => { setAddOil(false); apply(api.addOil(b)) }} />}
      {addFuel && <LogFuelModal currentMiles={mileage.miles}
        onClose={() => setAddFuel(false)} onSubmit={(b) => { setAddFuel(false); apply(api.addFuel(b)) }} />}
      {addVehicle && <AddVehicleModal onClose={() => setAddVehicle(false)}
        onSubmit={(b) => {
          setAddVehicle(false)
          api.createVehicle(b).then((r) => { setVehicle(r.id); setData(r.dashboard); api.getVehicles().then(setVehicles); setToast({ t: 'Vehicle added ✓', d: 'Switched to it — set the odometer to start tracking.' }) })
            .catch((e) => setToast({ t: 'Could not add vehicle', d: String((e as Error).message || e) }))
        }} />}
      {scanOpen && <ScanDetailModal sc={scanOpen} onClose={() => setScanOpen(null)} />}
      {editSvc && <ServiceEditModal s={editSvc} photos={photosFor('service', editSvc.id)}
        onAddPhoto={onAddPhoto('service', editSvc.id)} onDeletePhoto={onDeletePhoto}
        onClose={() => setEditSvc(null)}
        onSave={(b) => { setEditSvc(null); apply(api.updateService(editSvc.id, b)) }}
        onDelete={() => { setEditSvc(null); apply(api.deleteService(editSvc.id)) }} />}
      {editExp && <ExpenseModal exp={editExp} items={items} onClose={() => setEditExp(null)}
        onSave={(b) => { const e = editExp; setEditExp(null); apply(e === 'new' ? api.addExpense(b) : api.updateExpense(e.id, b)) }}
        onDelete={editExp !== 'new' ? () => { const e = editExp; setEditExp(null); apply(api.deleteExpense(e.id)) } : undefined} />}
      {research && <ResearchModal vin={vehicle.vin} onClose={() => setResearch(false)}
        onResult={(r) => { setResearch(false); setData(r.dashboard); setToast({ t: 'Research complete', d: `${r.decoded ? 'VIN decoded · ' : ''}${r.recalls} recall(s) imported` }) }}
        onError={(m) => setToast({ t: 'Lookup failed', d: m })} />}
      {importOpen && <ImportModal onClose={() => setImportOpen(false)}
        onResult={(r) => { setImportOpen(false); setData(r.dashboard); setToast(r.duplicate ? { t: 'Already imported', d: 'This drive is already in your history — skipped.' } : { t: 'Log imported ✓', d: `${r.parsed.samples.length} readings · ${r.parsed.dtcs.length} codes · ${r.parsed.rows} rows${r.parsed.unmatchedHeaders?.length ? ` · ${r.parsed.unmatchedHeaders.length} unmapped` : ''}` }) }}
        onError={(m) => setToast({ t: 'Import failed', d: m })} />}
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

const rank = (s: ItemStatus['status']) => ({ overdue: 0, due: 1, upcoming: 2, ok: 3 }[s])

function nextService(items: ItemStatus[]): { label: string; sub?: string } | null {
  const over = items.filter((i) => i.status === 'overdue')
  if (over.length) return { label: over[0].item.label, sub: 'overdue' }
  const proj = items.filter((i) => i.projectedDueDate).sort((a, b) => new Date(a.projectedDueDate!).getTime() - new Date(b.projectedDueDate!).getTime())
  return proj.length ? { label: proj[0].item.label, sub: `~${fmtDate(proj[0].projectedDueDate!)}` } : null
}

function StatCard({ label, value, sub, tone, color }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad'; color?: string }) {
  const c = color ?? (tone === 'bad' ? 'var(--critical)' : tone === 'good' ? 'var(--ok)' : undefined)
  return (
    <div className="card">
      <div className="k">{label}</div>
      <div className="v" style={c ? { color: c } : undefined}>{value}</div>
      {sub && <div className="cardsub">{sub}</div>}
    </div>
  )
}

// A labeled row of metric tiles (Health / Maintenance / Money groups on the dashboard).
function MetricRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="metric-row">
      <div className="metric-row-label">{label}</div>
      <div className="cards">{children}</div>
    </div>
  )
}

// Collapsible section with a header that toggles open/closed and an optional count badge.
function Collapsible({ title, count, tone, defaultOpen = true, children }:
  { title: string; count?: number; tone?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section>
      <h2 className="collapse-h" onClick={() => setOpen((o) => !o)}>
        <span className={'chev' + (open ? ' open' : '')}>▸</span>
        <span>{title}</span>
        {count != null && count > 0 && <span className="hbadge" style={{ background: tone ?? 'var(--muted)' }}>{count}</span>}
      </h2>
      {open && children}
    </section>
  )
}

function ReadinessRing({ score, band }: { score: number; band: string }) {
  const r = 42, c = 2 * Math.PI * r
  const color = BAND_COLOR[band] || 'var(--muted)'
  return (
    <div className="ring">
      <svg width="96" height="96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="var(--border)" strokeWidth="7" />
        <circle cx="48" cy="48" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
      </svg>
      <div className="val"><div className="num">{score}</div><div className="band">{band}</div></div>
    </div>
  )
}

function Odometer({ mileage, onSave }: { mileage: DashboardPayload['mileage']; onSave: (m: number, note?: string) => void }) {
  const [v, setV] = useState('')
  return (
    <div className="odo">
      <div className="label">Odometer</div>
      <div className="miles">{mileage.miles.toLocaleString()}{mileage.estimated && <span className="est"> est</span>}</div>
      <div className="row">
        <input type="number" placeholder="update" value={v} onChange={(e) => setV(e.target.value)} />
        <button className="sm" onClick={() => { const n = Number(v); if (Number.isFinite(n) && n > 0) { onSave(n); setV('') } }}>Save</button>
      </div>
    </div>
  )
}

function WorthItPanel({ finances, onSave }: { finances: Finances; onSave: (b: Record<string, unknown>) => void }) {
  const [mv, setMv] = useState(finances.marketValue != null ? String(finances.marketValue) : '')
  const [lb, setLb] = useState(finances.loanBalance != null ? String(finances.loanBalance) : '')
  const eq = finances.equity
  const ratio = finances.repairToValueRatio
  const ks = finances.keepSignal
  return (
    <section>
      <h2>Worth it? <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>— numbers only, not financial advice</span></h2>
      <div className="panel" style={{ padding: 16 }}>
        <div className="fin">
          <div className="stat"><div className="k">Market value</div>
            <input type="number" value={mv} placeholder="KBB / Edmunds" onChange={(e) => setMv(e.target.value)} /></div>
          <div className="stat"><div className="k">Loan balance</div>
            <input type="number" value={lb} placeholder="payoff" onChange={(e) => setLb(e.target.value)} /></div>
          <div className="stat"><div className="k">Equity</div>
            <div className="v" style={{ color: eq == null ? 'var(--muted)' : eq >= 0 ? 'var(--ok)' : 'var(--critical)' }}>
              {eq == null ? '—' : (eq >= 0 ? money(eq) : `(${money(-eq)})`)}</div></div>
          <div className="stat"><div className="k">Repairs / value</div>
            <div className="v">{ratio == null ? '—' : `${Math.round(ratio * 100)}%`}</div></div>
        </div>
        <div className="fin" style={{ marginTop: 12 }}>
          <div className="stat"><div className="k">Total spent</div><div className="v">{money(finances.totalSpend)}</div></div>
          <div className="stat"><div className="k">Repairs (sunk)</div><div className="v">{money(finances.repairSpend)}</div></div>
          <div className="stat"><div className="k">Tools (reusable)</div><div className="v">{money(finances.toolSpend)}</div></div>
          <div className="stat"><div className="k">Upkeep / mile</div>
            <div className="v">{finances.costPerMile != null ? `$${finances.costPerMile.toFixed(2)}` : '—'}
              {finances.milesTracked != null && <span className="meta" style={{ fontWeight: 400 }}> · {fmtMiles(finances.milesTracked)}</span>}</div></div>
        </div>
        <div className="finfoot">
          <div className="readout"><b style={{ color: KEEP_COLOR[ks.band] }}>{ks.label}.</b> {ks.why}</div>
          <button className="sm primary" onClick={() => onSave({
            market_value: mv ? Number(mv) : null, loan_balance: lb ? Number(lb) : null,
          })}>Save value / loan</button>
        </div>
      </div>
    </section>
  )
}

function SpendingSection({ expenses, finances, items, onAdd, onEdit }:
  { expenses: Expense[]; finances: Finances; items: ItemStatus[]; onAdd: () => void; onEdit: (e: Expense) => void }) {
  return (
    <section>
      <div className="toprow">
        <h2 style={{ margin: 0 }}>Spending — {money(finances.totalSpend)}</h2>
        <button className="sm ghost" style={{ marginLeft: 'auto' }} onClick={onAdd}>+ Add expense</button>
      </div>
      <div className="panel">
        <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)' }}>
          {finances.byCategory.map((c) => (
            <span key={c.category} className="catchip">{c.category} {money(c.amount)}</span>
          ))}
        </div>
        {expenses.length === 0 && <div className="empty">No expenses logged.</div>}
        {expenses.map((e) => (
          <div className="exp clickable" key={e.id} onClick={() => onEdit(e)}>
            <div className="when">{e.spent_at ? fmtDate(e.spent_at) : 'undated'}{e.date_approx ? '*' : ''}</div>
            <div className="what">
              <div>{e.description}
                {e.installed === 0 && <span className="badge">part on hand</span>}
                {e.item_key && <span className="meta"> · {labelFor(items, e.item_key)}</span>}
              </div>
              <div className="meta">{[e.category, e.vendor, e.part_number].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="cost">{money(e.amount)}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function AlertCard({ a, onSnooze, onResolve }: { a: Alert; onSnooze: () => void; onResolve: () => void }) {
  const RESOLVE: Record<string, string> = { schedule: 'Log done', repair: 'Mark done', recall: 'Resolve', car: 'Dismiss', note: 'Dismiss' }
  return (
    <div className="alert">
      <div className="bar" style={{ background: SEV_COLOR[a.severity] }} />
      <div className="body">
        <div className="title">
          <span className="chip" style={{ background: SEV_COLOR[a.severity] + '22', color: SEV_COLOR[a.severity] }}>{a.severity}</span>
          {(a.source === 'recall' || a.source === 'repair') &&
            <span className="meta" style={{ marginRight: 8, textTransform: 'uppercase', fontSize: 10, letterSpacing: 0.5 }}>{a.source}</span>}
          {a.title}{a.state === 'snoozed' && <span className="meta"> · snoozed</span>}
        </div>
        <div className="why">{a.why}</div>
      </div>
      <div className="actions">
        {a.state !== 'snoozed' && (a.source === 'schedule' || a.source === 'repair') && <button className="sm ghost" onClick={onSnooze}>Snooze</button>}
        <button className="sm primary" onClick={onResolve}>{RESOLVE[a.source] ?? 'Dismiss'}</button>
      </div>
    </div>
  )
}

function ItemRow({ it, onLog }: { it: ItemStatus; onLog: () => void }) {
  const next = it.nextMiles != null ? fmtMiles(it.nextMiles) : it.projectedDueDate ? fmtDate(it.projectedDueDate) : '—'
  const proj = it.projectedDueDate && it.status !== 'overdue' ? `~${fmtDate(it.projectedDueDate)}` : null
  // "by when" in miles: how far until (or past) the odometer it comes due
  const milesSub = it.milesRemaining == null ? null
    : it.milesRemaining >= 0 ? `in ${fmtMiles(it.milesRemaining)}` : `${fmtMiles(-it.milesRemaining)} over`
  const overdue = it.status === 'overdue'
  return (
    <tr>
      <td><span className="dot" style={{ background: STATUS_COLOR[it.status] }} /><span className="lab">{it.item.label}</span></td>
      <td className="meta">{it.lastMileage != null ? fmtMiles(it.lastMileage) : '—'}{it.assumed && <div className="assumed">tracking from setup</div>}</td>
      <td className="next">{next}
        {milesSub && <div className="meta" style={overdue ? { color: 'var(--critical)' } : undefined}>{milesSub}{proj ? ` · ${proj}` : ''}</div>}
        {!milesSub && proj && <div className="meta">{proj}</div>}
      </td>
      <td style={{ textAlign: 'right' }}><button className="sm" onClick={onLog}>Log service</button></td>
    </tr>
  )
}

// ------------------------------------ modals ----------------------------------
function Modal({ title, hint, children, onClose, foot }:
  { title: string; hint?: string; children: ReactNode; onClose: () => void; foot: ReactNode }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>{hint && <div className="hint">{hint}</div>}
        {children}
        <div className="foot">{foot}</div>
      </div>
    </div>
  )
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="field"><label>{label}</label>{children}</div>
}

// One modal for both "Log service" (from a schedule row, item preselected) and "+ Add service"
// (free choice from the dropdown). Logging resets that item's interval.
function ServiceModal({ items, initialKey, currentMiles, onClose, onSubmit }:
  { items: ItemStatus[]; initialKey?: string; currentMiles: number; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const [itemKey, setItemKey] = useState(initialKey ?? items[0]?.item.key ?? '')
  const [mileage, setMileage] = useState(String(currentMiles || ''))
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [cost, setCost] = useState(''); const [notes, setNotes] = useState('')
  const label = items.find((i) => i.item.key === itemKey)?.item.label
  const below = mileage !== '' && Number(mileage) < currentMiles // fat-finger guard (still allowed)
  return (
    <Modal title={initialKey ? `Log: ${label ?? 'service'}` : 'Add service'}
      hint="Records the service and resets that item's interval." onClose={onClose}
      foot={<>
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!itemKey} onClick={() => onSubmit({ item_key: itemKey, mileage: mileage ? Number(mileage) : undefined, performed_at: date, cost: cost ? Number(cost) : undefined, notes: notes || undefined })}>Save</button>
      </>}>
      <Field label="Service">
        <select value={itemKey} onChange={(e) => setItemKey(e.target.value)}>
          {items.map((i) => <option key={i.item.key} value={i.item.key}>{i.item.label}</option>)}
        </select>
      </Field>
      <Field label="Mileage"><input type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} /></Field>
      {below && <div className="hint" style={{ color: 'var(--pending)', marginTop: -6 }}>Below current odometer ({fmtMiles(currentMiles)}) — double-check.</div>}
      <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Cost (optional)"><input type="number" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" /></Field>
      <Field label="Notes (optional)"><input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="parts, shop, observations…" /></Field>
    </Modal>
  )
}

// Drop a photo (PNG/JPEG/HEIC), read it with AI, and log the interpretation.
function PhotoLab({ photos, analyzing, onAdd, onDelete, onAnalyze }:
  { photos: Photo[]; analyzing: number | null; onAdd: (dataUrl: string) => void; onDelete: (id: number) => void; onAnalyze: (id: number) => void }) {
  const pick = (f: File) => { const r = new FileReader(); r.onload = () => onAdd(String(r.result)); r.readAsDataURL(f) }
  return (
    <section>
      <div className="toprow">
        <h2 style={{ margin: 0 }}>Photos &amp; analysis</h2>
        <label className="sm ghost" style={{ marginLeft: 'auto', cursor: 'pointer' }}>+ Add photo
          <input type="file" accept="image/*,.heic,.heif" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = '' }} />
        </label>
      </div>
      <div className="panel" style={{ padding: 16 }}>
        <div className="meta" style={{ textTransform: 'none', letterSpacing: 0, marginBottom: 12 }}>
          Drop a screenshot or photo — OBD readouts, receipts, dipstick (PNG, JPEG, HEIC). Hit Analyze to read it with AI and log the result.
        </div>
        {photos.length === 0 && <div className="empty" style={{ padding: 0 }}>No photos yet.</div>}
        {photos.map((p) => (
          <div className="photolab" key={p.id}>
            <a href={`/photos/${p.filename}`} target="_blank" rel="noreferrer"><img className="photolab-img" src={`/photos/${p.filename}`} alt={p.caption || 'photo'} /></a>
            <div className="photolab-body">
              {p.analysis
                ? <div className="photo-analysis">{p.analysis}</div>
                : <button className="sm primary" disabled={analyzing === p.id} onClick={() => onAnalyze(p.id)}>{analyzing === p.id ? 'Analyzing…' : '✨ Analyze'}</button>}
            </div>
            <button className="sm ghost" title="Remove" onClick={() => onDelete(p.id)}>×</button>
          </div>
        ))}
      </div>
    </section>
  )
}

function PhotoStrip({ photos, onAdd, onDelete }: { photos: Photo[]; onAdd: (dataUrl: string) => void; onDelete: (id: number) => void }) {
  const pick = (f: File) => { const r = new FileReader(); r.onload = () => onAdd(String(r.result)); r.readAsDataURL(f) }
  return (
    <div className="photostrip">
      {photos.map((p) => (
        <div className="photo" key={p.id}>
          <a href={`/photos/${p.filename}`} target="_blank" rel="noreferrer"><img src={`/photos/${p.filename}`} alt={p.caption || 'photo'} /></a>
          <button className="photodel" title="Remove" onClick={() => onDelete(p.id)}>×</button>
        </div>
      ))}
      <label className="photoadd" title="Add photo">＋
        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = '' }} />
      </label>
    </div>
  )
}

// Hover anywhere on the sparkline to read the value at that point (Oura-card style).
function Sparkline({ points, color, unit }: { points: number[]; color: string; unit?: string }) {
  const [hi, setHi] = useState<number | null>(null)
  if (points.length < 2) return null
  const w = 260, h = 34
  const min = Math.min(...points), max = Math.max(...points), span = max - min || 1
  const x = (i: number) => (i / (points.length - 1)) * w
  const y = (v: number) => h - ((v - min) / span) * h
  const d = points.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  const onMove = (e: ReactMouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    setHi(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1)))))
  }
  const cur = hi != null ? points[hi] : null
  return (
    <div className="spark">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: '100%', height: h, display: 'block' }}
        onMouseMove={onMove} onMouseLeave={() => setHi(null)}>
        <polyline points={d} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        {hi != null && <>
          <line x1={x(hi)} y1={0} x2={x(hi)} y2={h} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <circle cx={x(hi)} cy={y(points[hi])} r="2.5" fill={color} stroke="var(--bg)" strokeWidth="1" />
        </>}
      </svg>
      {cur != null && <span className="sparkval" style={{ color }}>{Math.round(cur * 10) / 10}{unit ? ` ${unit}` : ''}</span>}
    </div>
  )
}

// GPS route — markers + distance, and an honest message when the log barely recorded GPS.
function PathMap({ path }: { path: [number, number][] }) {
  if (path.length < 2) return <div className="meta routeempty">No GPS track in this log.</div>
  const lats = path.map((p) => p[0]), lngs = path.map((p) => p[1])
  const minLa = Math.min(...lats), maxLa = Math.max(...lats), minLo = Math.min(...lngs), maxLo = Math.max(...lngs)
  const spanLa = maxLa - minLa, spanLo = maxLo - minLo
  // ~111 km per degree of latitude. Under ~150 m across = GPS basically never moved.
  if (Math.max(spanLa, spanLo) * 111_000 < 150) {
    const distinct = new Set(path.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`)).size
    return <div className="meta routeempty">GPS barely moved in this log ({distinct} distinct point{distinct === 1 ? '' : 's'}) — enable a higher GPS rate in Car Scanner for a real route.</div>
  }
  const w = 260, h = 150, sLa = spanLa || 1, sLo = spanLo || 1
  const X = (lo: number) => ((lo - minLo) / sLo) * w, Y = (la: number) => h - ((la - minLa) / sLa) * h
  const pts = path.map(([la, lo]) => `${X(lo)},${Y(la)}`).join(' ')
  const start = path[0], end = path[path.length - 1]
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: h, display: 'block' }}>
      <polyline points={pts} fill="none" stroke="var(--upcoming)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={X(start[1])} cy={Y(start[0])} r="4" fill="var(--ok)" stroke="var(--bg)" strokeWidth="1.5" />
      <circle cx={X(end[1])} cy={Y(end[0])} r="4" fill="var(--critical)" stroke="var(--bg)" strokeWidth="1.5" />
    </svg>
  )
}

function TripView({ trip }: { trip: Trip }) {
  const stat = (label: string, val: string) => <div className="tripstat"><span className="k">{label}</span><span className="v">{val}</span></div>
  return (
    <div className="trip">
      <div className="metric-row-label">This drive</div>
      <div className="tripstats">
        {trip.durationMin != null && stat('Duration', `${trip.durationMin} min`)}
        {trip.distanceMi != null && stat('Distance', `${trip.distanceMi} mi`)}
        {trip.maxSpeed != null && stat('Top speed', `${Math.round(trip.maxSpeed)} mph`)}
        {trip.maxRpm != null && stat('Peak RPM', trip.maxRpm.toLocaleString())}
        {trip.mpg != null && stat('Avg MPG', String(trip.mpg))}
        {trip.fuelUsedGal != null && stat('Fuel used', `${trip.fuelUsedGal} gal`)}
        {trip.idlePct != null && stat('Idle', `${trip.idlePct}%`)}
      </div>
      <div className="tripcharts">
        {trip.channels.map((c) => (
          <div className="tripchart" key={c.key}>
            <div className="triplabel"><span style={{ color: c.color }}>{c.label}</span>{c.max != null && <span className="meta"> · max {Math.round(c.max).toLocaleString()} {c.unit}</span>}<span className="meta"> · hover</span></div>
            <Sparkline points={c.points} color={c.color} unit={c.unit} />
          </div>
        ))}
        {trip.path.length > 1 && (
          <div className="tripchart">
            <div className="triplabel">Route{trip.distanceMi != null && <span className="meta"> · {trip.distanceMi} mi</span>}<span className="meta"> · <i className="dot" style={{ background: 'var(--ok)' }} /> start <i className="dot" style={{ background: 'var(--critical)' }} /> end</span></div>
            <PathMap path={trip.path} />
          </div>
        )}
      </div>
    </div>
  )
}

function BatteryTires({ latestScan, scanHistory, items, recentServices }:
  { latestScan: DashboardPayload['latestScan']; scanHistory: ScanSummary[]; items: ItemStatus[]; recentServices: ServiceLogEntry[] }) {
  const volt = latestScan ? snapValue(latestScan.snapshots, /module voltage|battery voltage/i) : null
  const soc = latestScan ? snapValue(latestScan.snapshots, /state of charge|battery soc/i) : null
  const voltColor = volt == null ? undefined : volt >= 13.2 && volt <= 15.0 ? 'var(--ok)' : volt >= 12.2 ? 'var(--pending)' : 'var(--critical)'
  const batterySvc = recentServices.find((s) => s.item_key === 'battery')
  const batteryMonths = batterySvc ? Math.max(0, Math.round((Date.now() - new Date(batterySvc.performed_at).getTime()) / (30.44 * 86_400_000))) : null
  const tires = ([['FL', /tire pressure fl/i], ['FR', /tire pressure fr/i], ['RL', /tire pressure rl/i], ['RR', /tire pressure rr/i]] as const)
    .map(([label, re]) => ({ label, psi: latestScan ? snapValue(latestScan.snapshots, re) : null }))
  const hasTpms = tires.some((t) => t.psi != null)
  const rot = items.find((i) => i.item.key === 'tire_rotation')
  const voltSeries = [...scanHistory].reverse().map((sc) => snapValue(sc.snapshots, /module voltage|battery voltage/i)).filter((x): x is number => x != null)
  const batteryNote = volt == null ? 'Import a scan to read charging voltage.'
    : volt < 12.2 ? `${volt}V is weak for a running engine — have the battery + alternator tested.`
    : volt > 15.0 ? `${volt}V is high — possible overcharge (voltage regulator).`
    : batteryMonths != null && batteryMonths >= 48 ? `Charging looks healthy (${volt}V), but the battery is ~${batteryMonths} mo old — past the typical 4-yr life; load-test it.`
    : batteryMonths != null && batteryMonths >= 36 ? `Charging healthy (${volt}V); battery ~${batteryMonths} mo old — test it annually now.`
    : `Charging healthy (${volt}V)${batteryMonths != null ? `, battery ~${batteryMonths} mo old` : ''}.`
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="oilstats">
        <div><span className="k">Charging</span><span className="v" style={{ color: voltColor }}>{volt != null ? `${volt}V` : '—'}</span></div>
        {soc != null && <div><span className="k">Battery SOC</span><span className="v">{soc}%</span></div>}
        <div><span className="k">Battery age</span><span className="v">{batteryMonths != null ? `${batteryMonths} mo` : '—'}</span></div>
      </div>
      {voltSeries.length >= 2 && (
        <div style={{ marginTop: 12 }}>
          <div className="triplabel"><span style={{ color: 'var(--ok)' }}>Charging voltage</span> across scans<span className="meta"> · hover</span></div>
          <Sparkline points={voltSeries} color="var(--ok)" unit="V" />
        </div>
      )}
      <div className="oilnote">{batteryNote}</div>
      <div className="metric-row-label" style={{ marginTop: 14 }}>Tires</div>
      {hasTpms ? (
        <div className="oilstats">{tires.map((t) => <div key={t.label}><span className="k">{t.label}</span><span className="v">{t.psi != null ? `${t.psi} psi` : '—'}</span></div>)}</div>
      ) : (
        <div className="oilnote">No live tire-pressure data in your logs — enable the Chrysler/TPMS enhanced PIDs in Car Scanner to read pressures here.{rot && ` Rotation ${rot.status === 'overdue' ? 'is overdue' : `next at ${rot.nextMiles != null ? fmtMiles(rot.nextMiles) : '—'}`}.`}</div>
      )}
    </div>
  )
}

function EmissionsPanel({ latestScan }: { latestScan: NonNullable<DashboardPayload['latestScan']> }) {
  const warmups = snapValue(latestScan.snapshots, /warm-ups since/i)
  const distClear = snapValue(latestScan.snapshots, /distance since/i)
  const milOn = !!latestScan.scan.mil_on
  // OBD monitors re-set after a few warm-up cycles + some distance once DTCs are cleared.
  const driveCycleOk = warmups != null && warmups >= 3 && distClear != null && distClear >= 30
  const status = milOn ? { text: 'Not ready — MIL on', color: 'var(--critical)' }
    : warmups == null && distClear == null ? { text: 'Not captured in this log', color: 'var(--muted)' }
    : driveCycleOk ? { text: 'Drive cycle complete', color: 'var(--ok)' }
    : { text: 'Drive cycle building', color: 'var(--pending)' }
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span className="chip" style={{ background: status.color + '22', color: status.color }}>{status.text}</span>
        <span className="chip" style={{ background: (milOn ? 'var(--critical)' : 'var(--ok)') + '22', color: milOn ? 'var(--critical)' : 'var(--ok)' }}>{milOn ? 'MIL ON' : 'MIL off'}</span>
      </div>
      <div className="oilstats">
        <div><span className="k">Warm-ups since clear</span><span className="v">{warmups != null ? warmups : '—'}</span></div>
        <div><span className="k">Distance since clear</span><span className="v">{distClear != null ? fmtMiles(distClear) : '—'}</span></div>
      </div>
      <div className="oilnote">Florida doesn’t require an emissions inspection — informational (handy if you ever register/inspect in a state that does). Monitors set after a few drive cycles once codes are cleared; MIL off + a complete drive cycle = would pass.</div>
    </div>
  )
}

// Collapsible per-code card: header + meaning always shown; causes/checks expand on click.
function PlaybookCard({ pb, defaultOpen = false }: { pb: Playbook; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="playbook">
      <div className="pbhead" onClick={() => setOpen((o) => !o)} style={{ cursor: 'pointer' }}>
        <span className={'chev' + (open ? ' open' : '')}>▸</span>
        <span className="pbcode">{pb.code}</span>
        <span className="pbtitle">{pb.title}</span>
        {pb.oilRelated && <span className="chip" style={{ background: 'var(--attention)22', color: 'var(--attention)' }}>oil-related</span>}
      </div>
      <div className="pbmeaning">{pb.meaning}</div>
      {open && (
        <div className="pbcols">
          <div>
            <div className="metric-row-label">Likely causes</div>
            <ul className="pblist">{pb.causes.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
          <div>
            <div className="metric-row-label">What to check</div>
            <ul className="pblist">{pb.checks.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
        </div>
      )}
    </div>
  )
}

// Searchable reference: type a code (P0420) or symptom (misfire) to filter; unknown codes
// still resolve via playbookFor's family/generic fallback.
function PlaybooksReference() {
  const [q, setQ] = useState('')
  const query = q.trim().toUpperCase()
  let list: Playbook[] = PLAYBOOKS
  if (query) {
    list = PLAYBOOKS.filter((p) => p.code.includes(query) || p.title.toUpperCase().includes(query) || p.meaning.toUpperCase().includes(query) || p.causes.concat(p.checks).some((s) => s.toUpperCase().includes(query)))
    if (/^[PCBU][0-9]/.test(query) && !list.some((p) => p.code === query)) list = [playbookFor(query), ...list]
  }
  return (
    <div className="panel" style={{ padding: '4px 16px 12px' }}>
      <div className="meta" style={{ margin: '8px 0 4px', textTransform: 'none', letterSpacing: 0 }}>
        A glossary of common Pentastar codes and what they’d mean <b>if</b> one ever appeared — <b>not</b> a list of your car’s codes.
      </div>
      <input className="codesearch" type="text" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder="Look up a code or symptom — e.g. P0420, misfire, PCV…" />
      {list.length === 0 && <div className="meta" style={{ padding: '8px 0' }}>No match. Type a full code (e.g. P0301) to look it up.</div>}
      {list.map((pb) => <PlaybookCard key={pb.code} pb={pb} defaultOpen={!!query && list.length <= 3} />)}
    </div>
  )
}

function FuelSection({ fuel, onAdd, onDelete }: { fuel: FuelStatus; onAdd: () => void; onDelete: (id: number) => void }) {
  return (
    <section>
      <div className="toprow">
        <h2 style={{ margin: 0 }}>Fuel</h2>
        {fuel.tankPct != null && <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>tank ~{Math.round(fuel.tankPct)}% (last scan)</span>}
        <button className="sm ghost" style={{ marginLeft: 'auto' }} onClick={onAdd}>+ Log fill-up</button>
      </div>
      <div className="panel" style={{ padding: 16 }}>
        <div className="cards" style={{ marginBottom: 14 }}>
          <StatCard label="Gas / week" value={fuel.perWeek != null ? money(fuel.perWeek) : '—'} sub="average spend" />
          <StatCard label="Fuel / mi" value={fuel.perMile != null ? `$${fuel.perMile.toFixed(2)}` : '—'} sub="cost per mile" />
          <StatCard label="MPG" value={fuel.avgMpg != null ? String(fuel.avgMpg) : '—'} sub="tank-to-tank" />
          <StatCard label="Total gas" value={money(fuel.totalSpend)} sub={`${fuel.fills} fill-up${fuel.fills === 1 ? '' : 's'}`} />
        </div>
        <div className="oilnote">{fuel.note}</div>
        {fuel.events.map((e) => (
          <div className="svc" key={e.id}>
            <div className="when">{fmtDate(e.occurred_at)}</div>
            <div className="what"><div>{money(e.cost)}{e.gallons != null && <span className="meta"> · {e.gallons} gal</span>}{e.mileage != null && <span className="meta"> · {fmtMiles(e.mileage)}</span>}{e.note && <span className="meta"> · {e.note}</span>}</div></div>
            <button className="sm ghost" title="Remove" onClick={() => onDelete(e.id)}>×</button>
          </div>
        ))}
      </div>
    </section>
  )
}

function SpendChart({ timeline }: { timeline: MonthSpend[] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (timeline.length < 2) return null
  const max = Math.max(...timeline.map((m) => m.total), 1)
  const last = timeline[timeline.length - 1]
  const h = hover != null ? timeline[hover] : null
  const fmtMonth = (m: string) => { const [y, mo] = m.split('-'); return new Date(Number(y), Number(mo) - 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }) }
  return (
    <section>
      <h2>Spending over time <span className="meta" style={{ textTransform: 'none', letterSpacing: 0 }}>— maintenance + gas · {money(last.cumulative)} all-in</span></h2>
      <div className="panel" style={{ padding: 16 }}>
        <div className="spendchart" onMouseLeave={() => setHover(null)}>
          {timeline.map((m, i) => (
            <div className="spendcol" key={m.month} onMouseEnter={() => setHover(i)} title={`${fmtMonth(m.month)}: ${money(m.total)}`}>
              <div className="spendbar" style={{ height: `${Math.max((m.total / max) * 100, m.total > 0 ? 2 : 0)}%` }}>
                <div className="seg fuel" style={{ height: `${m.total ? (m.fuel / m.total) * 100 : 0}%` }} />
                <div className="seg maint" style={{ height: `${m.total ? (m.maintenance / m.total) * 100 : 0}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="spendlegend">
          <span><i className="dot" style={{ background: 'var(--upcoming)' }} /> Maintenance</span>
          <span><i className="dot" style={{ background: 'var(--attention)' }} /> Gas</span>
          <span className="meta" style={{ marginLeft: 'auto' }}>
            {h ? `${fmtMonth(h.month)}: ${money(h.total)} (${money(h.maintenance)} maint · ${money(h.fuel)} gas) · ${money(h.cumulative)} cumulative`
              : 'hover a month for the breakdown'}
          </span>
        </div>
      </div>
    </section>
  )
}

function LogFuelModal({ currentMiles, onClose, onSubmit }:
  { currentMiles: number; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const [cost, setCost] = useState(''); const [gallons, setGallons] = useState('')
  const [mileage, setMileage] = useState(String(currentMiles || ''))
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [note, setNote] = useState('')
  const c = Number(cost)
  return (
    <Modal title="Log fill-up" hint="What you paid at the pump — builds your weekly gas spend, $/mi and MPG." onClose={onClose}
      foot={<>
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!(c > 0)} onClick={() => onSubmit({ cost: c, gallons: gallons ? Number(gallons) : undefined, mileage: mileage ? Number(mileage) : undefined, occurred_at: date, note: note || undefined })}>Save</button>
      </>}>
      <Field label="Cost ($)"><input type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="50.00" /></Field>
      <Field label="Gallons (optional — enables MPG)"><input type="number" step="0.001" value={gallons} onChange={(e) => setGallons(e.target.value)} placeholder="13.5" /></Field>
      <Field label="Mileage"><input type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} /></Field>
      <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Note (optional)"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="station, octane…" /></Field>
    </Modal>
  )
}

function OilSection({ oil, onAdd, onDelete, photosFor, onAddPhoto, onDeletePhoto }:
  { oil: OilStatus; onAdd: () => void; onDelete: (id: number) => void
    photosFor: (id: number) => Photo[]; onAddPhoto: (id: number, dataUrl: string) => void; onDeletePhoto: (id: number) => void }) {
  const rateColor = (r: number | null) => (r == null ? 'var(--muted)' : r <= 0.5 ? 'var(--ok)' : r <= 1 ? 'var(--pending)' : 'var(--critical)')
  return (
    <section>
      <div className="toprow">
        <h2 style={{ margin: 0 }}>Oil consumption</h2>
        <button className="sm ghost" style={{ marginLeft: 'auto' }} onClick={onAdd}>+ Log oil added</button>
      </div>
      <div className="panel" style={{ padding: 16 }}>
        <div className="oilhead">
          <div className="oilrate" style={{ color: OIL_COLOR[oil.band] }}>
            {oil.ratePer1k != null ? oil.ratePer1k : '—'}<span className="oilunit"> qt / 1k mi</span>
          </div>
          <div className="oilstats">
            <div><span className="k">Since last change</span><span className="v">{oil.quartsSinceChange} qt · {oil.milesSinceChange != null ? fmtMiles(oil.milesSinceChange) : '—'}</span></div>
            <div><span className="k">Last change</span><span className="v">{oil.lastChangeMileage != null ? fmtMiles(oil.lastChangeMileage) : '—'}{oil.lastChangeDate ? ` · ${fmtDate(oil.lastChangeDate)}` : ''}</span></div>
          </div>
        </div>
        <div className="oilnote">{oil.note}</div>
        {oil.windows.length > 0 && (
          <table className="items" style={{ marginTop: 14 }}>
            <thead><tr><th>Change window</th><th>Miles</th><th>Qts added</th><th>qt / 1k</th></tr></thead>
            <tbody>
              {oil.windows.map((w, i) => (
                <tr key={i}>
                  <td>{w.fromMileage != null ? fmtMiles(w.fromMileage) : '—'} → {w.open ? 'now' : w.toMileage != null ? fmtMiles(w.toMileage) : '—'}{w.open && <span className="meta"> · open</span>}</td>
                  <td className="meta">{w.miles != null ? fmtMiles(w.miles) : '—'}</td>
                  <td className="meta">{w.quarts} qt</td>
                  <td style={{ color: rateColor(w.ratePer1k) }}>{w.ratePer1k == null ? '—' : w.ratePer1k}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {oil.events.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div className="metric-row-label">Top-offs</div>
            {oil.events.map((e) => (
              <div className="svc" key={e.id}>
                <div className="when">{fmtDate(e.occurred_at)}</div>
                <div className="what">
                  <div>{e.quarts} qt{e.mileage != null && <span className="meta"> · {fmtMiles(e.mileage)}</span>}{e.note && <span className="meta"> · {e.note}</span>}</div>
                  <PhotoStrip photos={photosFor(e.id)} onAdd={(url) => onAddPhoto(e.id, url)} onDelete={onDeletePhoto} />
                </div>
                <button className="sm ghost" title="Remove" onClick={() => onDelete(e.id)}>×</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function AddVehicleModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const [name, setName] = useState('')
  const [year, setYear] = useState(''); const [make, setMake] = useState(''); const [model, setModel] = useState('')
  const [engine, setEngine] = useState(''); const [vin, setVin] = useState('')
  return (
    <Modal title="Add vehicle" hint="Starts with the default maintenance-interval template (editable). Set its odometer after." onClose={onClose}
      foot={<>
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!name.trim()} onClick={() => onSubmit({ name: name.trim(), year: year ? Number(year) : null, make: make || null, model: model || null, engine: engine || null, vin: vin.trim().toUpperCase() || null })}>Add</button>
      </>}>
      <Field label="Name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wife's CR-V" /></Field>
      <Field label="Year"><input type="number" value={year} onChange={(e) => setYear(e.target.value)} placeholder="2021" /></Field>
      <Field label="Make"><input type="text" value={make} onChange={(e) => setMake(e.target.value)} /></Field>
      <Field label="Model"><input type="text" value={model} onChange={(e) => setModel(e.target.value)} /></Field>
      <Field label="Engine"><input type="text" value={engine} onChange={(e) => setEngine(e.target.value)} placeholder="2.0L I4" /></Field>
      <Field label="VIN (optional)"><input type="text" value={vin} maxLength={17} onChange={(e) => setVin(e.target.value)} /></Field>
    </Modal>
  )
}

function LogOilModal({ currentMiles, onClose, onSubmit }:
  { currentMiles: number; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const [quarts, setQuarts] = useState('')
  const [mileage, setMileage] = useState(String(currentMiles || ''))
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [note, setNote] = useState('')
  const q = Number(quarts)
  return (
    <Modal title="Log oil added" hint="How much you topped off — builds the burn-rate trend since your last change." onClose={onClose}
      foot={<>
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!(q > 0)} onClick={() => onSubmit({ quarts: q, mileage: mileage ? Number(mileage) : undefined, occurred_at: date, note: note || undefined })}>Save</button>
      </>}>
      <Field label="Quarts added"><input type="number" step="0.25" value={quarts} onChange={(e) => setQuarts(e.target.value)} placeholder="0.5" /></Field>
      <Field label="Mileage"><input type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} /></Field>
      <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Note (optional)"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="brand, dipstick reading…" /></Field>
    </Modal>
  )
}

function GradeBlock({ grade }: { grade: ScanGrade }) {
  return (
    <div className="grade">
      <div className="gradeLetter" style={{ color: gradeColor(grade.letter), borderColor: gradeColor(grade.letter) }}>{grade.letter}</div>
      <div className="gradeBody">
        <div className="gradeHead">{grade.headline} <span className="meta">· {grade.score}/100</span></div>
        <ul className="gradeReasons">
          {grade.reasons.map((r, i) => (
            <li key={i} style={{ color: TONE_COLOR[r.tone] }}><span className="reasonText">{r.text}</span></li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// Grade + MIL/codes summary + raw readings — shared by the Last-scan panel and the scan modal.
function ScanCard({ snapshots, dtcs, milOn, trip }: { snapshots: LiveSnapshot[]; dtcs: DtcEvent[]; milOn: boolean; trip?: Trip | null }) {
  return (
    <>
      <GradeBlock grade={gradeScan(snapshots, dtcs, milOn)} />
      {trip && <TripView trip={trip} />}
      <div style={{ margin: '12px 0 10px' }}>
        <span className="chip" style={{ background: (milOn ? 'var(--critical)' : 'var(--ok)') + '22', color: milOn ? 'var(--critical)' : 'var(--ok)' }}>
          {milOn ? 'MIL ON' : 'MIL off'}
        </span>
        {dtcs.length} trouble code{dtcs.length === 1 ? '' : 's'}
        {dtcs.length > 0 && <span className="meta"> · {dtcs.map((d) => d.code).join(', ')}</span>}
      </div>
      <div className="snaps">
        {snapshots.length === 0 && <div className="meta">No live readings in this log.</div>}
        {snapshots.map((s) => {
          const nm = s.name ?? ''
          const trim = /fuel trim/i.test(nm)
          const bad = trim && s.value != null && Math.abs(s.value) > 10
          const label = nm.replace('Long term fuel trim', 'LTFT').replace('Short term fuel trim', 'STFT').replace(' bank ', ' B')
          return <span key={s.id} className="snap" style={trim ? { color: bad ? 'var(--critical)' : 'var(--ok)' } : undefined}>{label} <b>{s.value}{s.unit || ''}</b></span>
        })}
      </div>
    </>
  )
}

function ScanDetailModal({ sc, onClose }: { sc: ScanSummary; onClose: () => void }) {
  return (
    <Modal title={`Scan · ${fmtDate(sc.scanned_at)}`}
      hint={`${sc.mileage != null ? fmtMiles(sc.mileage) + ' · ' : ''}${sc.protocol === 'import' ? 'imported log' : sc.protocol ?? 'scan'}`}
      onClose={onClose} foot={<button className="ghost" onClick={onClose}>Close</button>}>
      <ScanCard snapshots={sc.snapshots} dtcs={sc.dtcs} milOn={!!sc.mil_on} trip={sc.trip} />
    </Modal>
  )
}

function ServiceEditModal({ s, photos, onAddPhoto, onDeletePhoto, onClose, onSave, onDelete }:
  { s: ServiceLogEntry; photos: Photo[]; onAddPhoto: (dataUrl: string) => void; onDeletePhoto: (id: number) => void
    onClose: () => void; onSave: (b: Record<string, unknown>) => void; onDelete: () => void }) {
  const [date, setDate] = useState((s.performed_at || '').slice(0, 10))
  const [mileage, setMileage] = useState(s.mileage != null ? String(s.mileage) : '')
  const [cost, setCost] = useState(s.cost != null ? String(s.cost) : '')
  const [notes, setNotes] = useState(s.notes || '')
  return (
    <Modal title="Edit service" hint="Fix a mistake or fill in details." onClose={onClose}
      foot={<>
        <button className="ghost danger" onClick={onDelete}>Delete</button>
        <div style={{ flex: 1 }} />
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" onClick={() => onSave({ performed_at: date, mileage: mileage ? Number(mileage) : null, cost: cost ? Number(cost) : null, notes: notes || null })}>Save</button>
      </>}>
      <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Mileage"><input type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} /></Field>
      <Field label="Cost"><input type="number" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
      <Field label="Notes"><input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Field label="Photos"><PhotoStrip photos={photos} onAdd={onAddPhoto} onDelete={onDeletePhoto} /></Field>
    </Modal>
  )
}

function ExpenseModal({ exp, items, onClose, onSave, onDelete }:
  { exp: Expense | 'new'; items: ItemStatus[]; onClose: () => void; onSave: (b: Record<string, unknown>) => void; onDelete?: () => void }) {
  const e = exp === 'new' ? null : exp
  const [amount, setAmount] = useState(e ? String(e.amount) : '')
  const [description, setDescription] = useState(e?.description || '')
  const [category, setCategory] = useState<string>(e?.category || 'parts')
  const [date, setDate] = useState((e?.spent_at || '').slice(0, 10))
  const [vendor, setVendor] = useState(e?.vendor || '')
  const [part, setPart] = useState(e?.part_number || '')
  const [itemKey, setItemKey] = useState(e?.item_key || '')
  const [installed, setInstalled] = useState(e ? e.installed === 1 : true)
  return (
    <Modal title={e ? 'Edit expense' : 'Add expense'} onClose={onClose}
      foot={<>
        {onDelete && <button className="ghost danger" onClick={onDelete}>Delete</button>}
        <div style={{ flex: 1 }} />
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" onClick={() => onSave({
          amount: amount ? Number(amount) : 0, description, category, spent_at: date || null,
          vendor: vendor || null, part_number: part || null, item_key: itemKey || null, installed: installed ? 1 : 0,
        })}>Save</button>
      </>}>
      <Field label="Amount"><input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></Field>
      <Field label="Description"><input type="text" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="Category">
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Vendor"><input type="text" value={vendor} onChange={(e) => setVendor(e.target.value)} /></Field>
      <Field label="Part number"><input type="text" value={part} onChange={(e) => setPart(e.target.value)} /></Field>
      <Field label="Linked item (optional)">
        <select value={itemKey} onChange={(e) => setItemKey(e.target.value)}>
          <option value="">— none —</option>
          {items.map((i) => <option key={i.item.key} value={i.item.key}>{i.item.label}</option>)}
        </select>
      </Field>
      <label className="check"><input type="checkbox" checked={installed} onChange={(e) => setInstalled(e.target.checked)} /> Installed (uncheck = bought, not yet fitted)</label>
    </Modal>
  )
}

function ResearchModal({ vin, onClose, onResult, onError }:
  { vin: string | null; onClose: () => void; onResult: (r: { decoded: boolean; recalls: number; dashboard: DashboardPayload }) => void; onError: (m: string) => void }) {
  const [v, setV] = useState(vin || '')
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    try { onResult(await api.researchVin(v.trim().toUpperCase())) }
    catch (e) { onError(String((e as Error).message || e)) }
    finally { setBusy(false) }
  }
  return (
    <Modal title="Research / VIN" hint="Decode specs + import open recalls from NHTSA (free, authoritative)." onClose={onClose}
      foot={<>
        <button className="ghost" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={busy || v.trim().length !== 17} onClick={go}>{busy ? 'Looking up…' : 'Look up'}</button>
      </>}>
      <Field label="VIN (17 characters)"><input type="text" value={v} maxLength={17} onChange={(e) => setV(e.target.value)} placeholder="1C3..." /></Field>
    </Modal>
  )
}

function ImportModal({ onClose, onResult, onError }: {
  onClose: () => void
  onResult: (r: Awaited<ReturnType<typeof api.importLog>>) => void
  onError: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  async function handle(file: File) {
    setBusy(true)
    try { onResult(await api.importLog(file.name, await file.text())) }
    catch (e) { onError(String((e as Error).message || e)) }
    finally { setBusy(false) }
  }
  return (
    <Modal title="Import OBD log" hint="Record a trip in an iOS OBD app, export the log, and drop the file here." onClose={onClose}
      foot={<button className="ghost" onClick={onClose}>Close</button>}>
      <div className={'dropzone' + (drag ? ' over' : '')}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) handle(f) }}>
        <div style={{ fontWeight: 600 }}>{busy ? 'Parsing…' : 'Drag a .csv / .json log here'}</div>
        <label className="filepick">choose a file…
          <input type="file" accept=".csv,.json,.txt,text/csv,application/json" style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handle(f) }} />
        </label>
      </div>
      <div className="hint" style={{ marginTop: 12 }}>Pulls fuel trims, coolant/oil temp, RPM, voltage, DTCs &amp; VIN. Works with Car Scanner, OBD Fusion, or Torque CSV exports.</div>
    </Modal>
  )
}

function Toast({ toast, onClose }: { toast: { t: string; d?: string }; onClose: () => void }) {
  useEffect(() => { const id = setTimeout(onClose, 6000); return () => clearTimeout(id) }, [onClose])
  return <div className="toast" onClick={onClose}><div className="t">{toast.t}</div>{toast.d && <div className="d">{toast.d}</div>}</div>
}

function labelFor(items: ItemStatus[], key: string): string {
  const found = items.find((i) => i.item.key === key)?.item.label
  if (found) return found
  return key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
