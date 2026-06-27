# Dodge OS — Concept

> A local-first "operating system" for a car: it watches the vehicle (live, over the
> OBDLink MX+), remembers everything it has ever seen, and tells you what needs
> attention — *before* it becomes a breakdown — with a single, glanceable health score.

## The one-sentence pitch
Every scan, every fault, every oil change, every note — timestamped **and**
mileage-stamped in one local log — turned into ranked alerts (critical / pending /
upcoming) and one **Car Readiness** score you can trust.

## Why this exists (the origin)
The 2021 Charger SXT (3.6 Pentastar) oil-consumption hunt was this app, done by hand:
pull scanner data → notice fuel trims / conditions → diagnose root cause → buy parts →
fix → and *nothing remembered the trail for next time*. Dodge OS makes that trail
automatic and queryable, so the next problem starts with history instead of a blank page.

## Design principles
1. **The log is the product.** Alerts and gauges are views over an append-only history.
   If it happened to the car, it's a row you can find later. Future-diagnosis is the
   whole point.
2. **Local-first, zero-cloud.** Runs on the Mac, data in a local SQLite file. No
   account, no server, no leak. (Same ethos as the Oura HUD.)
3. **One number, then the details.** Like Oura readiness: a single **Car Readiness**
   score up top, drill down to why.
4. **Two alert engines, one inbox.** The car reports some problems (DTCs, MIL,
   over-temp); the calendar/odometer implies others (oil, tires, fluids). Both land in
   the same ranked alert list with the same severities.
5. **Project, don't just react.** Don't only say "oil change overdue." Say "oil change
   due in ~3 weeks at your ~40 mi/day" — because the Mac isn't always plugged into the
   car, we *estimate* mileage between connections.
6. **Confirmable seeds, not gospel.** Factory intervals and DTC meanings ship as an
   editable starting point with sources to verify — never asserted as authoritative.
7. **Vehicle-agnostic core, Charger-seeded.** Multi-vehicle schema from day one; the
   Charger is just the first row, fully pre-loaded.

## What it is / isn't
- **Is:** a maintenance brain + diagnostic logbook + on-demand live scanner for a Mac.
- **Isn't (yet):** an in-car always-on display. The MX+ stays in the car; you run a live
  scan when the Mac is in range. A phone/Pi port is a later phase (see ROADMAP).

## The evolved feature set (beyond the raw ask)

### Core (v1)
- **Car Readiness score** — single 0–100 aggregating: open DTCs, MIL state, overdue/at-
  risk maintenance, monitor readiness, and (when present) fuel-trim health.
- **Ranked alert inbox** — every alert with severity (`critical` / `pending` /
  `upcoming` / `info`), source (`car` / `schedule`), state (`open` / `snoozed` /
  `resolved`), due-by (date **and** mileage), and a one-line "why".
- **Maintenance schedule engine** — seeded factory + severe-service intervals for the
  Charger (oil, tires, fluids, plugs, brakes, coolant, PCV, battery…). Each item knows
  its interval (miles and/or months), last-done, and next-due, and *projects* next-due
  from your driving rate.
- **Scan-now** — connect the MX+ and pull: stored + **pending** + permanent DTCs,
  freeze-frame, readiness monitors, VIN, and a live sensor snapshot — all written to the
  log with the current mileage.
- **Service log** — record what was done, when, at what mileage, parts + cost, notes.
  Closing a maintenance alert writes a service-log row and resets the interval.
- **Mileage model** — occasional user entry + any odometer/distance the car will give,
  with a daily-rate estimate driving the projections.

### Fast-follows (designed-for, not v1)
- **Diagnostic playbooks** — a DTC links to a known-cause guide. Seed the Pentastar ones
  we already learned (oil consumption → PCV / oil filter housing; cam/crank correlation;
  fuel-trim reading). New code → "here's what this usually means and what to check."
- **Chrysler-enhanced PIDs (MS-CAN)** — the MX+ can reach Dodge-specific data generic
  OBD can't: oil-life %, transmission temp, individual TPMS pressures. Biggest payoff for
  a Dodge; more reverse-engineering, so it's phased.
- **Live session recording** — Connect → drive → Stop, sampling PIDs over time for trend
  analysis (fuel trims, oil temp). The continuation of the oil-consumption hunt.
- **Service-history report** — export a clean PDF (resale, mechanic visits, your own
  records). Reuses the report-generation muscle from other projects.
- **Cost ledger** — parts + cost per service → cost-per-mile / total cost of ownership.

## The "stages as the car ages" model
The ask was "alerts at every stage/milestone as the car ages." Concretely, every
maintenance item moves through a lifecycle the engine evaluates on each open:

```
  not-yet  →  upcoming  →  due  →  overdue        (schedule-driven, by miles/time)
                              ↘  snoozed  ↗
                              ↘  resolved (logged + interval reset)
```
and car-reported faults move through:
```
  clear  →  pending (mode 07)  →  confirmed/MIL (mode 03)  →  permanent (mode 0A)
                                                        ↘  cleared/resolved
```
Severity is derived from where an item sits in its lifecycle + its category weight
(e.g. an over-temp or a misfire-while-driving outranks an upcoming cabin-filter).

See `ALERTS.md` for the exact rules, `MAINTENANCE.md` for the seeded intervals,
`DATA_MODEL.md` for the schema, and `OBD.md` for how the MX+ is read.
