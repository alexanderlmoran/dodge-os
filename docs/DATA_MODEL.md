# Dodge OS — Data Model

SQLite (`better-sqlite3`). Append-only where it matters: scans, dtc_events, and
service_log are history and never updated in place — corrections are new rows.
Everything carries `mileage` and a timestamp so the log is queryable by both.

## Entities

### vehicles
The car(s). Multi-vehicle from day one; Charger seeded as row 1.
| col | type | notes |
|-----|------|-------|
| id | INTEGER PK | |
| name | TEXT | "2021 Charger SXT" |
| vin | TEXT | from mode 09 or entered |
| year, make, model, trim | TEXT/INT | |
| engine | TEXT | "3.6L Pentastar" |
| obd_adapter | TEXT | "OBDLink MX+" |
| odometer | INTEGER | last *known* miles (see mileage_readings) |
| odometer_at | TEXT (ISO) | when that reading was true |
| daily_miles_est | REAL | rolling estimate for projections |
| created_at | TEXT | |

### mileage_readings
Every time we learn the true odometer (user entry or car). Drives the daily-rate model.
| id | vehicle_id | miles | source (`user`/`obd`) | reading_at | note |

### maintenance_items
The *definitions* — what to track and how often. Seeded, fully editable.
| col | type | notes |
|-----|------|-------|
| id | INTEGER PK | |
| vehicle_id | FK | |
| key | TEXT | "engine_oil", "tire_rotation", "trans_fluid"… |
| label | TEXT | "Engine oil & filter" |
| category | TEXT | `fluids`/`tires`/`brakes`/`engine`/`electrical`/`inspection` |
| interval_miles | INTEGER NULL | e.g. 6000 |
| interval_months | INTEGER NULL | e.g. 12 (use whichever comes first) |
| severity_weight | INTEGER | category importance for ranking/score |
| source_note | TEXT | where the interval came from / "verify w/ manual" |
| enabled | INTEGER | |
| custom | INTEGER | user-added vs seeded |

> "whichever comes first" is the default rule: due when **either** miles **or** months
> since last-done is exceeded.

### service_log
What was actually done (append-only). Closing a maintenance alert writes one of these.
| id | vehicle_id | item_key | performed_at | mileage | parts (JSON) | cost | vendor (`diy`/shop name) | notes |

`next_due` for an item = last matching service_log row + interval. No `next_due` column
is stored; it's derived so it can't drift.

### scans
One row per Scan-now session.
| id | vehicle_id | scanned_at | mileage | protocol | mil_on (0/1) | monitors (JSON) | raw_meta (JSON) |

### dtc_events
Each code seen in a scan (append-only — recurrence is visible over time).
| id | scan_id | vehicle_id | code | kind (`stored`/`pending`/`permanent`) | description | freeze_frame (JSON) | first_seen_at | mileage |

> A code is never "deleted"; when it clears, the next scan simply doesn't re-add it, and
> the alert derived from it resolves. The history of P0128 setting 3× stays in the log.

### live_snapshots
Sensor values captured during a scan (and, later, time-series during a session).
| id | scan_id | vehicle_id | captured_at | pid | name | value | unit |

(For the future session-recording feature this same table holds the time series; a
nullable `session_id` groups them.)

### alerts
The **derived** inbox. Recomputed by the engines; user state (snooze/ack/resolve) persists.
| col | type | notes |
|-----|------|-------|
| id | INTEGER PK | |
| vehicle_id | FK | |
| source | TEXT | `schedule` / `car` |
| ref_key | TEXT | item_key (schedule) or DTC code (car) — identity for dedupe |
| severity | TEXT | `critical`/`pending`/`upcoming`/`info` |
| title | TEXT | "Oil change overdue" |
| why | TEXT | "Due at 64,000 mi / Jan 2026 — now 65,200 mi" |
| due_miles | INTEGER NULL | |
| due_at | TEXT NULL | |
| state | TEXT | `open`/`snoozed`/`resolved` |
| snooze_until | TEXT NULL | |
| created_at, updated_at | TEXT | |

Identity rule: one open alert per `(vehicle_id, source, ref_key)`. Re-running the engines
**upserts** by that key — so it updates the "why"/severity in place instead of spamming
duplicates, and respects an existing snooze/resolve.

### readiness_scores (optional cache)
| id | vehicle_id | scored_at | score (0–100) | breakdown (JSON) |
Cached so the dashboard is instant; recomputed on any scan / service / mileage change.

## Derivation rules (no stored duplication)
- **next-due** = latest `service_log` for the item + its interval (miles & months).
- **projected due date** = `due_miles` minus current estimated mileage, divided by
  `daily_miles_est`.
- **current mileage** = last `mileage_readings` + `daily_miles_est × days since`.
- **alerts** and **readiness** are always recomputed from the above; never hand-edited
  except for user state (snooze/resolve).

## Migrations
Plain numbered SQL in `src/server/migrations/` applied by `db.ts` on boot (idempotent),
same shape as a lab-tracker migration. Seeds (`seed/*.json`) loaded after migrations if
the vehicle/items tables are empty.
