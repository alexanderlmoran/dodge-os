"""Scan for the OBDLink MX+ over Bluetooth-LE (CoreBluetooth via bleak).
Confirms whether the BLE bypass is viable and prints the adapter's services.
    python ble_scan.py
"""
import asyncio
from bleak import BleakScanner


async def main():
    print("scanning 10s for BLE devices (CoreBluetooth)…")
    devices = await BleakScanner.discover(timeout=10.0, return_adv=True)
    if not devices:
        print("NO BLE DEVICES FOUND — likely a macOS Bluetooth permission block for this process.")
        return
    candidate = None
    for addr, (dev, adv) in devices.items():
        name = dev.name or adv.local_name or "?"
        mark = ""
        if any(k in name.lower() for k in ("obd", "mx+", "obdlink", "stn")):
            candidate = (addr, name, list(adv.service_uuids or []))
            mark = "   <<< OBDLINK (BLE viable!)"
        print(f"  {addr}  rssi={adv.rssi}  {name}{mark}")
    print()
    if candidate:
        print("✅ MX+ IS ADVERTISING BLE:", candidate[0], candidate[1])
        print("   advertised services:", candidate[2] or "(none in adv — will discover on connect)")
    else:
        print("❌ MX+ not seen over BLE. It may be in Classic-only mode, or held in a Classic connection.")


asyncio.run(main())
