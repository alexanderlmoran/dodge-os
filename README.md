# Dodge OS

A local-first "operating system" for your car. It watches the vehicle over the **OBDLink
MX+**, remembers everything it has ever seen in one local log, and turns that into ranked
alerts (critical / pending / upcoming) plus a single **Car Readiness** score.

Built first for a **2021 Dodge Charger SXT (3.6L Pentastar)** — multi-vehicle under the
hood. Runs on the Mac, data in local SQLite, no cloud.

> Born from the Charger oil-consumption hunt: scan → diagnose → fix → and finally
> *remember the trail* for next time.

## Status
🚧 Design complete, build starting. See `docs/ROADMAP.md`.

## What it does
- **Maintenance brain** — seeded factory/severe-service intervals (oil, tires, fluids,
  brakes, plugs, coolant, PCV…); knows what's due / overdue / upcoming by **miles and
  time**, and *projects* it from how much you drive.
- **Scan-now** — pulls DTCs (stored / pending / permanent), freeze-frame, readiness
  monitors, VIN, and a live sensor snapshot from the MX+ — all logged with mileage.
- **One ranked alert inbox** — car-reported faults and schedule milestones, same
  severities, snooze/resolve.
- **Car Readiness score** — one explainable 0–100 number (Oura-style).
- **The log** — append-only, timestamped + mileage-stamped history you diagnose against.

## Stack
Node + TypeScript · better-sqlite3 · serialport/noble (MX+) · Vite + React.
API on `:4319`, UI on `:5190`. `npm run dev`.

## Docs
| file | what |
|------|------|
| `docs/CONCEPT.md` | the evolved vision + principles |
| `docs/ARCHITECTURE.md` | stack, modules, data flow, the one technical risk |
| `docs/DATA_MODEL.md` | SQLite schema + derivation rules |
| `docs/ALERTS.md` | the two alert engines + readiness score + severities |
| `docs/MAINTENANCE.md` | seeded Charger/Pentastar intervals (confirmable) |
| `docs/OBD.md` | OBDLink MX+ / ELM327 / PIDs / DTC decode / connection |
| `docs/ROADMAP.md` | phases |

## Quick start (once built)
```sh
npm install
npm run dev          # api :4319 + ui :5190
```
Pair the OBDLink MX+ in System Settings → Bluetooth before a live scan.
