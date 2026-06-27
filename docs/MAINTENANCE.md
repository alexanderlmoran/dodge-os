# Dodge OS — Seeded Maintenance Schedule

> **Confirmable seed, not gospel.** These are sensible starting intervals for a **2021
> Dodge Charger SXT (3.6L Pentastar, RWD)**. Every value is editable in-app and carries a
> `source_note`. Before trusting any specific number, confirm against the owner's manual /
> FCA service schedule. Where the factory says "fill for life" but real-world wear says
> otherwise, the seed uses a **recommended/severe-service** value and says so.

## Why severe service for this car
Stop-and-go, short trips, heat (Miami), and — critically — a **known oil-consumption
condition** on this engine. So oil is seeded *tighter than* the oil-life-monitor max, with
an explicit oil-level check item. This is the maintenance encoding of the diagnosis work
already done.

## Seeded items

| key | label | category | miles | months | severity_weight | note |
|-----|-------|----------|------:|-------:|----------------:|------|
| `engine_oil` | Engine oil & filter | fluids | 5000 | 6 | 9 | Tighter than OLM max due to oil consumption; use correct 0W-20 spec. Verify. |
| `oil_level_check` | Oil level check | fluids | 1000 | 1 | 8 | **Consumption watch** — check level every tank-ish; log qts added. |
| `tire_rotation` | Tire rotation | tires | 6000 | 6 | 5 | Pair with oil change. |
| `tire_condition` | Tire tread / pressure / age | tires | 6000 | 6 | 6 | Tread depth + DOT age; replace ~6 yr regardless of tread. |
| `cabin_filter` | Cabin air filter | inspection | 15000 | 12 | 3 | Sooner in dusty/humid climates. |
| `engine_air_filter` | Engine air filter | engine | 30000 | 36 | 4 | Inspect at each oil change. |
| `brake_fluid` | Brake fluid | brakes | 30000 | 24 | 8 | DOT4; moisture-driven — time matters more than miles. |
| `brake_pads` | Brake pads / rotors | brakes | 6000 | 6 | 8 | Condition-based; inspect each rotation. |
| `coolant` | Engine coolant (OAT) | fluids | 100000 | 60 | 7 | FCA OAT long-life; first interval longer. Verify spec — **don't mix coolant types.** |
| `trans_fluid` | Transmission fluid (8-spd auto) | fluids | 60000 | 96 | 7 | FCA "fill for life"; severe-service recommends ~60k. Use correct ZF-spec fluid. |
| `spark_plugs` | Spark plugs | engine | 100000 | 120 | 5 | Long-life iridium; **verify** — some specs differ. |
| `pcv_system` | PCV system inspect (oil-consumption) | engine | 30000 | 24 | 7 | Integrated PCV in valve cover — known Pentastar oil-consumption cause. Inspect/track. |
| `oil_filter_housing` | Oil filter housing / cooler seals | engine | 60000 | 60 | 6 | Known external-leak point; inspect for seepage. |
| `serpentine_belt` | Serpentine belt | engine | 90000 | 84 | 4 | Inspect for cracks/glazing. |
| `water_pump` | Water pump | engine | 100000 | 120 | 6 | Pentastar wear item; inspect for weep. |
| `battery` | 12V battery | electrical | null | 48 | 6 | Age-based; test annually after 3 yr. Heat shortens life. |
| `wiper_blades` | Wiper blades | inspection | null | 12 | 2 | |
| `differential_fluid` | Rear differential fluid | fluids | 60000 | null | 4 | RWD; severe-service. Verify need. |

> `severity_weight` feeds both ranking and the readiness penalty. High-weight (oil,
> brakes, coolant, PCV, trans) escalate to `critical` when overdue; low-weight stay
> `pending`/`upcoming`.

## Seed file
Lives at `seed/intervals.charger-sxt-2021.json` as the machine-readable version of this
table. Loaded into `maintenance_items` for vehicle 1 on first boot. Editing the table
in-app sets `custom = 1` on that row so a future reseed won't clobber your changes.

## Adding another vehicle
A new vehicle starts with a **generic** interval set (oil/tires/fluids/brakes basics) that
the user tunes — Charger-specific items (`pcv_system`, `oil_filter_housing`, the tight oil
interval) are not assumed for other cars.

## TODO before trusting numbers
- [ ] Cross-check each interval against the actual 2021 Charger owner's manual / FCA
      maintenance schedule (Schedule A vs B / severe service).
- [ ] Confirm spark-plug and trans-fluid intervals specifically — these vary most by
      source.
- [ ] Record the car's **in-service date + current odometer** to anchor every projection.
