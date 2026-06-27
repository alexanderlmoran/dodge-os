# Dodge OS — Architecture

## Stack (decided)
- **Runtime:** Node.js + TypeScript (your stack; reuses lab-tracker / Oura patterns).
- **Storage:** SQLite via `better-sqlite3` — local file at `data/dodge-os.db`, synchronous,
  zero-server, fully queryable. The log *is* the database.
- **OBD link:** Node module talking to the OBDLink MX+. Primary path `serialport`
  (Bluetooth-SPP `/dev/cu.*`); fallback `@abandonware/noble` (BLE GATT). See `OBD.md`.
- **API:** one small Node HTTP server (Express or built-in `http`) on **:4319**,
  serving JSON + the built frontend.
- **UI:** Vite + React + TypeScript SPA, dev server on **:5190** (proxies `/api` → 4319).
  Fast HMR, no Vercel/Next overhead — it's local-only.
- **Run:** `npm run dev` (api + vite together). No cloud, no build pipeline to deploy.

> Stack is firm enough to start; the UI framework is the only swappable piece. If the
> screens stay simple we can collapse to a buildless single-page served straight off
> :4319 (Oura-HUD style). Backend + storage + OBD layer don't change either way.

## Module map
```
dodge-os/
├── src/
│   ├── obd/            # MX+ transport + ELM327/STN command layer + parsers
│   │   ├── transport.ts    # open Bluetooth serial / BLE, read/write frames
│   │   ├── elm327.ts       # AT init sequence, send command, collect response
│   │   ├── pids.ts         # mode 01 live PIDs: definitions + decoders
│   │   ├── dtc.ts          # mode 03/07/0A decode, freeze-frame (02), monitors
│   │   └── vehicleInfo.ts  # mode 09: VIN, calibration IDs
│   ├── alerts/         # the two engines → one ranked inbox
│   │   ├── schedule.ts     # maintenance interval evaluation + projection
│   │   ├── faults.ts       # DTC/MIL/monitor → alerts
│   │   ├── readiness.ts    # the Car Readiness score
│   │   └── rank.ts         # severity + ordering rules
│   ├── server/         # HTTP API + SQLite access
│   │   ├── db.ts           # better-sqlite3 connection + migrations
│   │   ├── repo.ts         # typed queries (vehicles, services, scans, dtcs, alerts)
│   │   └── api.ts          # routes
│   ├── mileage/        # odometer model + daily-rate estimation
│   └── web/            # React SPA
├── seed/              # confirmable seeds (intervals, DTC dictionary, playbooks)
│   ├── intervals.charger-sxt-2021.json
│   ├── dtc-dictionary.json
│   └── playbooks/
├── data/              # dodge-os.db (gitignored)
└── docs/
```

## Data flow
```
                 ┌─────────────── OBDLink MX+ (in car) ───────────────┐
                 │  Bluetooth SPP / BLE                                │
   Scan now ───► obd/transport ─► elm327 ─► pids/dtc/vehicleInfo ──┐  │
                                                                   ▼  │
 User entry  ─────────────────────────────────────────►  server/repo (SQLite)
 (service, mileage, notes)                                         │
                                                                   ▼
                                          ┌──── alerts/schedule ───┐
                                          │     alerts/faults      │  ──► ranked inbox
                                          │     alerts/readiness   │  ──► Car Readiness
                                          └────────────────────────┘
                                                                   ▼
                                                          web/ (React) ◄─ HTTP :4319
```

Key property: **everything funnels into the log first**, then the engines read the log.
A scan never directly "shows" — it writes scan + dtc + snapshot rows, and the alert
engines recompute from the new state. This is what makes history and live agree.

## Connection model (Mac-local reality)
The Mac isn't permanently in the car, so:
- **Maintenance brain works fully offline** — it only needs mileage + service history.
- **Scan-now is on-demand** — when the MX+ is in range, connect, pull, log, disconnect.
- **Mileage between connections is estimated** (see `mileage/`) so projections stay live.
- A future phone/Pi port (ROADMAP) is what enables always-on / drive recording.

## What deliberately isn't here
- No cloud, no auth, no multi-user. Single local user.
- No background daemon in v1 — you launch it when you want it (a launchd agent for daily
  alert digests is an optional fast-follow, mirroring the Oura daily-alert pattern).

## Key technical risk (validate first)
**Does the MX+ expose a usable serial port on macOS, or do we need BLE?** This is the
one unknown that gates everything car-side. Step 0 of the build is an isolated
`obd/transport` spike: pair the MX+, look for `/dev/cu.OBDLink*`, try ELM327 `ATZ`, and
fall back to noble/BLE if no tty appears. Everything else (schema, alerts, UI, seeds) is
independent of the answer and can proceed in parallel. See `OBD.md`.
