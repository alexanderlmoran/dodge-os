// SQLite schema — idempotent (CREATE ... IF NOT EXISTS). Applied on every boot.
// The log IS the database: scans / dtc_events / service_log are append-only history.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  vin TEXT,
  year INTEGER, make TEXT, model TEXT, trim TEXT,
  engine TEXT, drivetrain TEXT, obd_adapter TEXT,
  odometer INTEGER, odometer_at TEXT,
  daily_miles_est REAL,
  in_service_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mileage_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  miles INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'user',
  reading_at TEXT NOT NULL DEFAULT (datetime('now')),
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_mileage_vehicle ON mileage_readings(vehicle_id, reading_at);

CREATE TABLE IF NOT EXISTS maintenance_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT,
  interval_miles INTEGER,
  interval_months INTEGER,
  severity_weight INTEGER NOT NULL DEFAULT 5,
  source_note TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  custom INTEGER NOT NULL DEFAULT 0,
  UNIQUE(vehicle_id, key)
);

CREATE TABLE IF NOT EXISTS service_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  item_key TEXT NOT NULL,
  performed_at TEXT NOT NULL DEFAULT (datetime('now')),
  mileage INTEGER,
  parts TEXT,
  cost REAL,
  vendor TEXT,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_service_vehicle_key ON service_log(vehicle_id, item_key, performed_at);

CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
  mileage INTEGER,
  protocol TEXT,
  mil_on INTEGER NOT NULL DEFAULT 0,
  monitors TEXT,
  raw_meta TEXT
);
CREATE INDEX IF NOT EXISTS idx_scans_vehicle ON scans(vehicle_id, scanned_at);

CREATE TABLE IF NOT EXISTS dtc_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER NOT NULL REFERENCES scans(id),
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  code TEXT NOT NULL,
  kind TEXT NOT NULL,
  description TEXT,
  freeze_frame TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  mileage INTEGER
);
CREATE INDEX IF NOT EXISTS idx_dtc_scan ON dtc_events(scan_id);

CREATE TABLE IF NOT EXISTS live_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER REFERENCES scans(id),
  session_id INTEGER,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  captured_at TEXT NOT NULL DEFAULT (datetime('now')),
  pid TEXT, name TEXT, value REAL, unit TEXT
);
CREATE INDEX IF NOT EXISTS idx_snap_scan ON live_snapshots(scan_id);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  source TEXT NOT NULL,
  ref_key TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  why TEXT,
  due_miles INTEGER,
  due_at TEXT,
  state TEXT NOT NULL DEFAULT 'open',
  snooze_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_alerts_active ON alerts(vehicle_id, source, ref_key, state);

CREATE TABLE IF NOT EXISTS readiness_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  scored_at TEXT NOT NULL DEFAULT (datetime('now')),
  score INTEGER NOT NULL,
  breakdown TEXT
);

-- Money spent on the car: parts, fluids, tools, cosmetic, labor, tax. Feeds the spend
-- tracker and the "worth it to keep fixing?" math. installed=0 means bought-not-yet-fitted.
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  spent_at TEXT,
  amount REAL NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  vendor TEXT,
  part_number TEXT,
  item_key TEXT,
  installed INTEGER NOT NULL DEFAULT 1,
  date_approx INTEGER NOT NULL DEFAULT 0,
  source_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle ON expenses(vehicle_id, spent_at);

-- Oil added between changes (top-offs). Burn rate = quarts added / miles since the last
-- engine_oil service. The whole point of the app: is the oil consumption getting better/worse?
CREATE TABLE IF NOT EXISTS oil_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  mileage INTEGER,
  quarts REAL NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_oil_vehicle ON oil_events(vehicle_id, occurred_at);

-- Gas fill-ups. What you actually pay at the pump (~weekly) → spend rate, $/mi, MPG, lifecycle.
CREATE TABLE IF NOT EXISTS fuel_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  mileage INTEGER,
  gallons REAL,
  cost REAL NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_fuel_vehicle ON fuel_events(vehicle_id, occurred_at);

-- Photos attached to a service entry or oil top-off (dipstick shots, receipts, parts).
-- Files live under data/photos/ (gitignored); this table just references them.
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  kind TEXT NOT NULL,      -- 'service' | 'oil' | 'general'
  ref_id INTEGER,          -- service_log.id or oil_events.id (null for general)
  filename TEXT NOT NULL,
  caption TEXT,
  analysis TEXT,           -- AI interpretation of the image (on demand)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_photos_ref ON photos(vehicle_id, kind, ref_id);

-- Manual / external alerts that aren't interval-maintenance or live DTCs:
--   recall (from NHTSA), repair (diagnosed-but-not-done work), note (anything else).
CREATE TABLE IF NOT EXISTS flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  kind TEXT NOT NULL,
  ref_key TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'pending',
  title TEXT NOT NULL,
  why TEXT,
  source_url TEXT,
  state TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(vehicle_id, kind, ref_key)
);
`
