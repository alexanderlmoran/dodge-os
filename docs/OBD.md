# Dodge OS — OBD-II / OBDLink MX+ Integration

## The adapter
**OBDLink MX+** — STN2120 chip (an enhanced ELM327 superset by OBD Solutions).
- Speaks the full **ELM327 AT command** set (so standard, portable code works) **plus**
  `ST` extensions (faster, more control).
- Bluetooth **Classic (SPP)** *and* **BLE** — that dual support is why it works on iOS and
  Android. On macOS we can try either.
- Supports all legislated OBD-II protocols and, importantly for a Dodge, **Chrysler
  SCI / single-wire & MS-CAN** access → the door to manufacturer-enhanced PIDs
  (oil-life %, trans temp, per-wheel TPMS) that generic OBD-II hides. (Phased — see
  fast-follows.)

## macOS connection — the key unknown (validate first)
Two possible transports; spike both in `src/obd/transport.ts` before building anything
car-side:

1. **Bluetooth SPP → serial port (try first).** Pair the MX+ in System Settings →
   Bluetooth. If macOS creates a `/dev/cu.OBDLink*` (a.k.a. `/dev/tty.*`) device, open it
   with the `serialport` npm package at the negotiated baud and talk ELM327. Simplest
   path; works on Windows/older macOS reliably, **but modern macOS sometimes won't expose
   an SPP tty** — hence the fallback.
   - Discover: `ls /dev/cu.* | grep -i obd` (or list all and look for the MX+).
2. **BLE GATT (fallback).** Use `@abandonware/noble` to connect to the MX+'s BLE
   serial-bridge service and write/notify on its TX/RX characteristics (UUIDs read from
   the device during the spike — OBDLink publishes a serial-over-BLE service). More code,
   but immune to the SPP-tty issue.

Wrap both behind one interface so the rest of the app doesn't care which won:
```ts
interface ObdTransport {
  open(): Promise<void>;
  send(cmd: string): Promise<string>;   // writes "cmd\r", reads until '>' prompt
  close(): Promise<void>;
}
```

## ELM327 init sequence (transport-agnostic)
Run once on connect, then issue OBD modes:
```
ATZ        reset (wait for banner)
ATE0       echo off
ATL0       linefeeds off
ATS0       spaces off (tighter parsing)
ATH1       headers on (needed to attribute multi-ECU responses)
ATSP0      protocol = auto-detect
0100       prime: which mode-01 PIDs are supported (also confirms a live link)
```
Responses end with the `>` prompt. `NO DATA`, `?`, `UNABLE TO CONNECT`, `SEARCHING...`
are the error/transient strings to handle.

## OBD modes we use
| mode | purpose | notes |
|------|---------|-------|
| `01` | live data (PIDs) | current sensor values |
| `02` | freeze-frame | conditions captured when a DTC set |
| `03` | stored DTCs | the confirmed faults / MIL causes |
| `07` | **pending** DTCs | the car's early warning — central to "pending" alerts |
| `09` | vehicle info | VIN (PID 02), calibration IDs |
| `0A` | permanent DTCs | can't be cleared by a tool; clears only on monitor re-pass |
| `04` | clear DTCs | **gated** behind explicit confirm; logs the action |
| `01 01` | monitor status | MIL state + readiness monitors + DTC count |

## Live PIDs to seed (mode 01)
Decoders in `src/obd/pids.ts`. Core set:
| PID | name | formula | unit |
|-----|------|---------|------|
| 04 | Engine load | A·100/255 | % |
| 05 | Coolant temp | A−40 | °C |
| 06/07 | Short-term fuel trim B1 / long-term | (A−128)·100/128 | % |
| 0B | Intake MAP | A | kPa |
| 0C | RPM | (256A+B)/4 | rpm |
| 0D | Speed | A | km/h |
| 0F | Intake air temp | A−40 | °C |
| 10 | MAF | (256A+B)/100 | g/s |
| 11 | Throttle | A·100/255 | % |
| 1F | Run time since start | 256A+B | s |
| 2F | Fuel level | A·100/255 | % |
| 42 | Control module voltage | (256A+B)/1000 | V |
| 46 | Ambient temp | A−40 | °C |
| 5C | Engine oil temp | A−40 | °C (support varies) |
| A6 | Odometer | (256³A+…)/10 | km (support spotty; see mileage) |

> **Fuel trims (06/07/08/09) are the diagnostic gold** for the oil-consumption hunt —
> persistent positive LTFT = running lean = the kind of signal that started this whole
> project. They feed both the readiness score and (later) session-recording trends.

## DTC decode (modes 03/07/0A)
Each DTC is 2 bytes. Decode to the familiar `P0301` form:
```
byte A bits 7–6 → letter:  00=P 01=C 10=B 11=U
byte A bits 5–4 → first digit (0–3)
byte A bits 3–0 → second digit (hex)
byte B          → third+fourth digits (hex)
```
Then look up the human description in `seed/dtc-dictionary.json` (generic SAE codes +
Pentastar-relevant ones: P0011/P0014 cam timing, P0300-series misfires, P0128 thermostat,
P0339 crank sensor, P0420 catalyst, etc.). Unknown codes still log with raw code + "look
up" link.

## Manufacturer-enhanced (Chrysler) — fast-follow, not v1
Generic OBD-II does **not** expose oil-life %, transmission temp, or individual TPMS
pressures — those live on Chrysler's enhanced PIDs / MS-CAN, which the MX+ *can* reach but
which need reverse-engineering (header/PID discovery per module). Designed-for, scheduled
after the generic core proves out. When built, these become first-class maintenance
signals (real oil-life instead of an interval guess; real trans temp for the trans_fluid
item; real TPMS for tire alerts).

## Safety
- **Read-only by default.** The only write is mode `04` (clear DTCs), gated behind an
  explicit confirm and always written to the log (what was cleared, when, at what mileage)
  — clearing codes erases the car's evidence, so we keep our own copy first.
- Never auto-clear. Never write manufacturer commands speculatively during the spike.

## Build order, car-side
0. `transport.ts` spike — SPP tty vs BLE (the gating unknown).
1. `elm327.ts` — init + send/collect + error strings.
2. `dtc.ts` + `vehicleInfo.ts` — read VIN + 03/07/0A (highest value, simplest parse).
3. `pids.ts` — live snapshot.
4. Wire Scan-now → write scan/dtc/snapshot rows → engines recompute.
