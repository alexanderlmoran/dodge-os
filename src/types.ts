// Shared types — mirror the SQLite schema (see docs/DATA_MODEL.md).
import type { Trip } from './trip'
export type { Trip }

export type Severity = 'critical' | 'pending' | 'upcoming' | 'info'
export type AlertSource = 'schedule' | 'car' | 'recall' | 'repair' | 'note'
export type AlertState = 'open' | 'snoozed' | 'resolved'

export interface Vehicle {
  id: number
  name: string
  vin: string | null
  year: number | null
  make: string | null
  model: string | null
  trim: string | null
  engine: string | null
  drivetrain: string | null
  obd_adapter: string | null
  odometer: number | null
  odometer_at: string | null
  daily_miles_est: number | null
  in_service_date: string | null
  market_value: number | null
  loan_balance: number | null
  monthly_payment: number | null
  created_at: string
}

export type ExpenseCategory = 'parts' | 'fluids' | 'tools' | 'cosmetic' | 'labor' | 'tax' | 'other'

export interface Expense {
  id: number
  vehicle_id: number
  spent_at: string | null
  amount: number
  category: ExpenseCategory
  description: string
  vendor: string | null
  part_number: string | null
  item_key: string | null
  installed: number
  date_approx: number
  source_ref: string | null
  created_at: string
}

// Numbers-based keep-vs-sell read (NOT financial advice). Run cost vs value drives it; the
// loan is sunk, so negative equity nudges toward "drive it out", not "stop spending".
export interface KeepSignal {
  band: 'hold' | 'watch' | 'reconsider' | 'unknown'
  label: string // tile headline, e.g. "Drive it out"
  detail: string // short sub for the tile
  why: string // full sentence for the Worth-it panel
}

export interface Finances {
  marketValue: number | null
  loanBalance: number | null
  equity: number | null
  totalSpend: number
  repairSpend: number // parts + fluids + labor + tax (sunk into the car)
  toolSpend: number // reusable, not sunk
  spendLast12mo: number
  byCategory: { category: string; amount: number }[]
  repairToValueRatio: number | null // repairSpend / marketValue
  milesTracked: number | null // miles between the earliest recorded odometer and now
  costPerMile: number | null // totalSpend / milesTracked — upkeep cost of each mile
  keepSignal: KeepSignal
}

export interface MileageReading {
  id: number
  vehicle_id: number
  miles: number
  source: 'user' | 'obd'
  reading_at: string
  note: string | null
}

export interface MaintenanceItem {
  id: number
  vehicle_id: number
  key: string
  label: string
  category: string | null
  interval_miles: number | null
  interval_months: number | null
  severity_weight: number
  source_note: string | null
  enabled: number
  custom: number
}

export interface ServiceLogEntry {
  id: number
  vehicle_id: number
  item_key: string
  performed_at: string
  mileage: number | null
  parts: unknown
  cost: number | null
  vendor: string | null
  notes: string | null
}

export interface Photo {
  id: number
  vehicle_id: number
  kind: 'service' | 'oil' | 'general'
  ref_id: number | null
  filename: string
  caption: string | null
  analysis: string | null
  created_at: string
}

export interface FuelEvent {
  id: number
  vehicle_id: number
  occurred_at: string
  mileage: number | null
  gallons: number | null
  cost: number
  note: string | null
  created_at: string
}

export interface FuelStatus {
  totalSpend: number
  fills: number
  perWeek: number | null // average gas spend per week over the logged span
  perMile: number | null // fuel cost per mile
  avgMpg: number | null // miles between fills / gallons
  avgFill: number | null // average $ per fill-up
  daysBetween: number | null // average days between fills
  nextFillDate: string | null // projected, from the cadence
  lastFill: { occurred_at: string; cost: number; mileage: number | null } | null
  tankPct: number | null // current fuel level from the latest scan, if present
  note: string
  events: FuelEvent[]
}

// One month of spending, maintenance + fuel, for the lifecycle chart.
export interface MonthSpend { month: string; maintenance: number; fuel: number; total: number; cumulative: number }

export interface OilEvent {
  id: number
  vehicle_id: number
  occurred_at: string
  mileage: number | null
  quarts: number
  note: string | null
  created_at: string
}

export interface OilWindow {
  fromMileage: number | null
  toMileage: number | null // null = current open window (since last change → now)
  fromDate: string | null
  miles: number | null
  quarts: number
  ratePer1k: number | null // quarts per 1,000 mi
  open: boolean
}

export interface OilStatus {
  ratePer1k: number | null // current window burn rate
  band: 'good' | 'watch' | 'high' | 'unknown'
  quartsSinceChange: number
  milesSinceChange: number | null
  lastChangeMileage: number | null
  lastChangeDate: string | null
  note: string // plain-English read
  windows: OilWindow[] // historical windows, newest first
  events: OilEvent[] // recent add events, newest first
}

export interface Scan {
  id: number
  vehicle_id: number
  scanned_at: string
  mileage: number | null
  protocol: string | null
  mil_on: number
  monitors: unknown
  raw_meta: unknown
}

export interface DtcEvent {
  id: number
  scan_id: number
  vehicle_id: number
  code: string
  kind: 'stored' | 'pending' | 'permanent'
  description: string | null
  freeze_frame: unknown
  first_seen_at: string
  mileage: number | null
}

export interface LiveSnapshot {
  id: number
  scan_id: number | null
  session_id: number | null
  vehicle_id: number
  captured_at: string
  pid: string | null
  name: string | null
  value: number | null
  unit: string | null
}

export interface Flag {
  id: number
  vehicle_id: number
  kind: 'recall' | 'repair' | 'note'
  ref_key: string
  severity: Severity
  title: string
  why: string | null
  source_url: string | null
  state: 'open' | 'resolved'
  created_at: string
}

export interface Alert {
  id: number
  vehicle_id: number
  source: AlertSource
  ref_key: string
  severity: Severity
  title: string
  why: string
  due_miles: number | null
  due_at: string | null
  state: AlertState
  snooze_until: string | null
  created_at: string
  updated_at: string
}

// Computed (pre-persist) alert produced by an engine.
export interface DesiredAlert {
  source: AlertSource
  ref_key: string
  severity: Severity
  title: string
  why: string
  due_miles: number | null
  due_at: string | null
  weight: number
}

export interface ReadinessBreakdownItem {
  factor: string
  penalty: number
}

export interface Readiness {
  score: number
  band: string
  breakdown: ReadinessBreakdownItem[]
  scored_at?: string
}

export interface MileageEstimate {
  miles: number
  estimated: boolean
  dailyRate: number
  asOfMiles: number | null
  asOfDate: string | null
  confident: boolean
}

// What an item looks like once the schedule engine evaluates it (for the UI table).
export interface ItemStatus {
  item: MaintenanceItem
  lastMileage: number | null
  lastDate: string | null
  nextMiles: number | null
  nextDate: string | null
  milesRemaining: number | null
  daysRemaining: number | null
  status: 'ok' | 'upcoming' | 'due' | 'overdue'
  assumed: boolean
  projectedDueDate: string | null
}

export interface ScanSummary {
  id: number
  scanned_at: string
  mileage: number | null
  protocol: string | null
  mil_on: number
  snapshots: LiveSnapshot[]
  dtcs: DtcEvent[]
  trip: Trip | null
  // ltft / coolant / code-count are derived from snapshots+dtcs in the UI (via snapValue) — not stored.
}

export interface DashboardPayload {
  vehicle: Vehicle
  mileage: MileageEstimate
  readiness: Readiness
  alerts: Alert[]
  items: ItemStatus[]
  recentServices: ServiceLogEntry[]
  expenses: Expense[]
  finances: Finances
  latestScan: { scan: Scan; dtcs: DtcEvent[]; snapshots: LiveSnapshot[]; trip: Trip | null } | null
  scanHistory: ScanSummary[]
  oil: OilStatus
  fuel: FuelStatus
  spendTimeline: MonthSpend[]
  photos: Photo[]
  generatedAt: string
}
