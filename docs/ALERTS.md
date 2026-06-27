# Dodge OS — Alert Engine

Two engines, one ranked inbox. Both produce `alerts` rows keyed by
`(vehicle_id, source, ref_key)` and upsert on recompute (see DATA_MODEL).

## Severities (your ask: pending / critical / milestone)
| severity | meaning | examples |
|----------|---------|----------|
| `critical` | act now; safety or active damage | MIL on + misfire DTC, coolant over-temp, overdue brake fluid, oil **overdue** on a known-consumer engine |
| `pending` | will be critical soon; the car is warning | pending DTC (mode 07), maintenance **due** now, monitor not ready |
| `upcoming` | milestone approaching | service within 500 mi / 30 days; battery age nearing |
| `info` | logged, no action | new VIN read, readiness all-pass, scan completed |

Ordering in the inbox: `critical` → `pending` → `upcoming` → `info`; within a tier, by
`severity_weight` (category) then soonest `due_miles`/`due_at`.

## Engine 1 — schedule (maintenance)
For each enabled `maintenance_item`:
1. `last_done` = latest `service_log` row for `item_key` (miles + date). If none, use the
   vehicle's in-service baseline (purchase mileage/date) or 0.
2. `next_miles` = `last_done.mileage + interval_miles` (if set).
   `next_date`  = `last_done.date + interval_months` (if set).
3. `current_miles` = estimated current mileage (mileage model).
4. **Due rule (whichever first):** due when `current_miles ≥ next_miles` **OR** `today ≥
   next_date`.
5. Map to severity by *how far past / how close*:
   - past due → `pending`, escalating to `critical` if it's a high-weight category
     (brakes, oil-on-consumer, coolant) or > 20% past interval.
   - within 500 mi or 30 days of due → `upcoming`.
   - else no alert.
6. `why` is always concrete: `"Due at 64,000 mi / Jan 2026 — now ~65,200 mi (est)"`.

### Projection
Even when not yet due, compute a projected due date from `daily_miles_est` so the UI can
say "in ~3 weeks." Projections never create alerts on their own until inside the
`upcoming` window — they're informational.

## Engine 2 — faults (car-reported)
From the latest scan:
- **stored DTC (mode 03) / MIL on** → `critical` if powertrain/safety class (misfire
  P030x, fuel/air, cooling), else `pending`.
- **pending DTC (mode 07)** → `pending` (the car's own early warning).
- **permanent DTC (mode 0A)** → `pending` + note "won't clear until the car re-runs the
  monitor and passes" (can't be cleared with a scan tool).
- **readiness monitors not complete** → `info`/`upcoming` (matters before emissions/insp).
- **live-snapshot red flags** → `pending`/`critical`: coolant over threshold, long-term
  fuel trim out of ±10%, oil temp high. (Fuel-trim watch is the direct tie to the
  oil-consumption diagnosis.)

Each fault alert links (when known) to a **playbook** (`seed/playbooks/<code>.md`) so the
alert can answer "what does this usually mean / what do I check."

## Car Readiness score (0–100)
Single glanceable number, Oura-style. Start at 100, subtract weighted penalties, floor 0:

| factor | penalty |
|--------|---------|
| MIL on | −40 |
| each confirmed powertrain/safety DTC | −15 |
| each pending DTC | −8 |
| each overdue maintenance item | −6 (×2 for high-weight: brakes/oil/coolant) |
| each item in `upcoming` window | −2 |
| LTFT outside ±10% | −10 |
| coolant/oil over-temp in last scan | −15 |
| readiness monitors incomplete | −3 |
| stale data (no scan in 90 days) | −5 (confidence, not health) |

Bands: **90–100 healthy · 70–89 watch · 50–69 attention · <50 service now.** The
`breakdown` JSON lists every applied penalty so the score is explainable, never a black
box. Mirrors how Oura readiness shows its contributors.

## Alert lifecycle + user actions
```
 open ──snooze──► snoozed ──(snooze_until passes)──► open
 open ──resolve─► resolved        (schedule: writes a service_log row + resets interval)
                                  (car: only truly resolves when the code stops appearing)
```
- Snoozing a `critical` car-fault is allowed but stays visibly flagged (you can't hide a
  MIL into silence; it returns at the next scan if still present).
- Resolving a *schedule* alert is the natural "I did the oil change" action → opens the
  service-log entry form → interval resets → score recovers.

## Recompute triggers
The engines run (cheap, all-SQLite) on: app boot, any new scan, any service-log write,
any mileage reading, and a manual "refresh." No background daemon needed in v1.
