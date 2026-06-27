import type { DashboardPayload, Vehicle } from '../types'

// The vehicle currently in view — injected into create-style calls so they target the right car.
let vehicleId: number | undefined
export const setVehicle = (id?: number) => { vehicleId = id }
const withV = (body?: Record<string, unknown>) => (vehicleId != null ? { ...(body || {}), vehicle: vehicleId } : body || {})

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`)
  return r.json() as Promise<T>
}
const send = (method: string, url: string, body?: unknown) =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
const post = (url: string, body?: unknown) => send('POST', url, body)

export const api = {
  getState: () => fetch('/api/state' + (vehicleId != null ? `?vehicle=${vehicleId}` : '')).then((r) => json<DashboardPayload>(r)),
  getVehicles: () => fetch('/api/vehicles').then((r) => json<Vehicle[]>(r)),
  createVehicle: (body: Record<string, unknown>) => post('/api/vehicles', body).then(async (r) => {
    if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`)
    return r.json() as Promise<{ id: number; dashboard: DashboardPayload }>
  }),
  setMileage: (miles: number, note?: string) => post('/api/mileage', withV({ miles, note })).then((r) => json<DashboardPayload>(r)),
  logService: (body: Record<string, unknown>) => post('/api/service', withV(body)).then((r) => json<DashboardPayload>(r)),
  snooze: (id: number, days = 14) => post(`/api/alerts/${id}/snooze`, { days }).then((r) => json<DashboardPayload>(r)),
  resolveAlert: (id: number, body?: Record<string, unknown>) => post(`/api/alerts/${id}/resolve`, body).then((r) => json<DashboardPayload>(r)),
  updateVehicle: (id: number, body: Record<string, unknown>) => send('PATCH', `/api/vehicle/${id}`, body).then((r) => json<DashboardPayload>(r)),
  addExpense: (body: Record<string, unknown>) => post('/api/expenses', withV(body)).then((r) => json<DashboardPayload>(r)),
  updateExpense: (id: number, body: Record<string, unknown>) => send('PATCH', `/api/expenses/${id}`, body).then((r) => json<DashboardPayload>(r)),
  deleteExpense: (id: number) => send('DELETE', `/api/expenses/${id}`).then((r) => json<DashboardPayload>(r)),
  updateService: (id: number, body: Record<string, unknown>) => send('PATCH', `/api/service/${id}`, body).then((r) => json<DashboardPayload>(r)),
  deleteService: (id: number) => send('DELETE', `/api/service/${id}`).then((r) => json<DashboardPayload>(r)),
  addOil: (body: Record<string, unknown>) => post('/api/oil', withV(body)).then((r) => json<DashboardPayload>(r)),
  deleteOil: (id: number) => send('DELETE', `/api/oil/${id}`).then((r) => json<DashboardPayload>(r)),
  addFuel: (body: Record<string, unknown>) => post('/api/fuel', withV(body)).then((r) => json<DashboardPayload>(r)),
  deleteFuel: (id: number) => send('DELETE', `/api/fuel/${id}`).then((r) => json<DashboardPayload>(r)),
  addPhoto: (body: Record<string, unknown>) => post('/api/photo', withV(body)).then((r) => json<DashboardPayload>(r)),
  deletePhoto: (id: number) => send('DELETE', `/api/photo/${id}`).then((r) => json<DashboardPayload>(r)),
  analyzePhoto: (id: number) => post(`/api/photo/${id}/analyze`).then((r) => json<DashboardPayload>(r)),
  researchVin: (vin: string) => post('/api/research/vin', withV({ vin })).then(async (r) => {
    if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`)
    return r.json() as Promise<{ decoded: boolean; recalls: number; dashboard: DashboardPayload }>
  }),
  importLog: (filename: string, text: string) => post('/api/import', withV({ filename, text })).then(async (r) => {
    const body = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(body?.error || `HTTP ${r.status}`)
    return body as { ok: boolean; duplicate?: boolean; parsed: { matched: string[]; samples: { name: string; value: number; unit?: string }[]; dtcs: string[]; rows: number; unmatchedHeaders?: string[] }; dashboard: DashboardPayload }
  }),
  // returns the server message (currently a 501 "not wired yet")
  scan: async () => {
    const r = await post('/api/scan')
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) } as { ok: boolean; error?: string; detail?: string }
  },
}
