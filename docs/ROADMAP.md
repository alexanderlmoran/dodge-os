# Dodge OS — Roadmap

Phased so there's a genuinely useful tool fast, then depth. The maintenance brain works
with **zero** car connection, so we can ship value before the MX+ link is even solved.

## Phase 0 — Foundation (scaffold + the one risk)
- [ ] `npm` project: TS, better-sqlite3, serverport/noble, Vite+React. `npm run dev`.
- [ ] DB + migrations + seed loader; load Charger + intervals seed.
- [ ] **Transport spike**: prove the MX+ talks on macOS (SPP tty first, BLE fallback).
      This is the only true unknown — isolate and answer it early, in parallel with the
      rest.

## Phase 1 — Maintenance brain (the v1 you picked)
- [ ] Vehicle setup: VIN, in-service date, current odometer baseline.
- [ ] Mileage model: user entry + daily-rate estimate + projections.
- [ ] Schedule engine: due/overdue/upcoming from intervals + mileage.
- [ ] Service log: record done → reset interval → recover score.
- [ ] Alert inbox UI: ranked, severity-tiered, snooze/resolve.
- [ ] **Car Readiness score** card with explainable breakdown.
- [ ] **Scan-now** (once transport works): VIN + 03/07/0A DTCs + monitors + freeze-frame
      + live snapshot → logged → faults engine lights up the inbox.

➡ **Milestone: a working tool.** Tracks every maintenance item, projects what's next,
   scans the car on demand, and shows one health number — all local.

## Phase 2 — Diagnostic depth
- [ ] DTC dictionary + **playbooks** (seed the Pentastar oil-consumption / PCV / cam-crank
      / fuel-trim knowledge we already built).
- [ ] Freeze-frame correlation ("P0128 set 3× — always cold, coolant <160°F").
- [ ] Fuel-trim health surfaced in the score + flagged when out of band.
- [ ] Service-history PDF export (resale / mechanic / records).

## Phase 3 — Live & enhanced
- [ ] **Session recording**: Connect → drive → Stop, PID time-series + trend charts
      (the oil-consumption hunt, continued).
- [ ] **Chrysler-enhanced PIDs (MS-CAN)**: real oil-life %, trans temp, per-wheel TPMS →
      feed the matching maintenance items with real data instead of interval guesses.
- [ ] Cost ledger: parts/cost per service → cost-per-mile / TCO.

## Phase 4 — Phone & in-car data collection
The Mac can't stay on in the car, so OBD collection needs a phone path. Honest constraint:
**iOS has no Web Bluetooth**, so a phone *web* app can't talk to the MX+ on an iPhone. Realistic
options, easiest first:
- [ ] **Companion-app import (recommended near-term)** — use the official **OBDLink app**
      (free, iOS, talks to the MX+ over BLE) to record trips / read DTCs, **export** its log,
      and **import** into Dodge OS. Zero app to build; Dodge OS stays the brain.
- [ ] **Native iOS app** — Swift app reading the MX+ over BLE, syncing to the Dodge OS backend.
      The real "always-in-car" answer, but a separate, heavier build.
- [ ] **In-car bridge** — a cheap always-powered device (Pi / ESP32) that logs OBD and syncs
      when home. Hands-free, no phone needed.
- [ ] Daily alert digest (launchd or hosted), mirroring the Oura daily-alert pattern.

## Phase 5 — Open source / multi-car / public
This is meant to become a free, public tool for **every car** (not just the Charger).
- [x] **Personal data separated** — VIN, spending, financials, loan live in the gitignored
      `private/` + local DB. The committed code is generic.
- [ ] **Multi-vehicle UI** — add/select vehicles (schema is already multi-vehicle).
- [ ] **Self-serve onboarding** — new user adds a car + VIN via the Research button; generic
      seed intervals as a starting template per make/model.
- [ ] **Public repo** — push at the end, with a README, `.env.example`, and NO personal data.
- [ ] Optional hosted mode for non-technical users (self-host stays the default; data stays theirs).

## Non-goals (for now)
- Writing to the car beyond gated DTC-clear.
- Real-time in-dash display.
- A central cloud that holds everyone's data — self-host / local-first is the default; any
  hosted mode is opt-in and per-user.
