# Dodge OS — project hub for Claude

Local-first car maintenance brain + OBD diagnostic logbook for a **2021 Dodge Charger SXT
(3.6L Pentastar)**. Mac-local, Node/TS + SQLite, OBDLink MX+ over Bluetooth. Trigger:
**"dodge os" / "car os" / "the car app"**.

## Read first
`docs/CONCEPT.md` → `docs/ARCHITECTURE.md` → `docs/DATA_MODEL.md` → `docs/ALERTS.md`.
`docs/OBD.md` for anything touching the MX+. `docs/MAINTENANCE.md` for the seeded
intervals. `docs/ROADMAP.md` for what's next.

## Decisions locked
- **Host:** Mac local app (Oura-HUD ethos). Phone/Pi is Phase 4, not now.
- **v1 focus:** maintenance brain + scan-on-demand. Live session recording = Phase 3.
- **Storage:** better-sqlite3, `data/dodge-os.db` (gitignored). The log is the database.
- **Ports:** API `4319`, Vite `5190` (registered in `../PORTS.md`).
- **Multi-vehicle schema**, Charger seeded as vehicle 1.
- **Generic OBD-II first**; Chrysler-enhanced / MS-CAN PIDs are a designed-for fast-follow.
- **Going open-source / public, for every car.** Push at the END (see ROADMAP Phase 5). The
  committed code MUST stay generic — Alex's personal data (VIN, spending, financials, loan)
  lives ONLY in the gitignored `private/` scripts + local `data/` DB. Never hardcode his VIN,
  receipts, or finances into `src/`. `private/` and `data/` are gitignored.
- **Phone OBD collection** is wanted (Mac can't stay on in-car). iOS has NO Web Bluetooth →
  near-term path is OBDLink-app export → import; native iOS app / Pi bridge are later.

## Non-negotiables
- **Append-only history.** scans / dtc_events / service_log are never updated in place —
  corrections are new rows. Everything carries mileage + timestamp.
- **Read-only OBD** except gated DTC-clear (mode 04), which logs before it clears.
- **Seeds are confirmable, not authoritative.** Intervals + DTC meanings ship editable
  with `source_note`; never assert factory specs as gospel.
- **Derive, don't duplicate.** next-due, projections, alerts, readiness are recomputed
  from the log — only user state (snooze/resolve) is stored.

## The one technical risk
Does the MX+ expose a usable serial port on macOS, or do we need BLE? Spike
`src/obd/transport.ts` first (SPP `/dev/cu.*` → fallback noble/BLE). Everything non-car
proceeds in parallel.

## Working style (per global CLAUDE.md)
Reuse Oura/lab-tracker patterns. Fewer-fatter-turns: grep to locate, batch edits,
`tsc --noEmit` in the loop, run things locally. Don't push without an explicit "push".
