import { SerialPort } from 'serialport'

/** One interface so the rest of the app doesn't care whether the link is SPP-serial or BLE. */
export interface ObdTransport {
  open(): Promise<void>
  /** Write `cmd\r`, read until the ELM `>` prompt, return the response (prompt stripped). */
  send(cmd: string, timeoutMs?: number): Promise<string>
  close(): Promise<void>
}

/** Bluetooth-SPP / USB serial transport via the `serialport` package (primary path on macOS). */
export class SerialObdTransport implements ObdTransport {
  private port: SerialPort | null = null
  private buf = ''

  constructor(private path: string, private baud = 115200) {}

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.port = new SerialPort({ path: this.path, baudRate: this.baud }, (err) => (err ? reject(err) : resolve()))
      this.port.on('data', (d: Buffer) => { this.buf += d.toString('latin1') })
      this.port.on('error', () => { /* surfaced via send timeouts */ })
    })
  }

  send(cmd: string, timeoutMs = 5000): Promise<string> {
    return new Promise((resolve, reject) => {
      const port = this.port
      if (!port) return reject(new Error('transport not open'))
      this.buf = ''
      port.write(cmd + '\r', (err) => { if (err) reject(err) })
      const start = Date.now()
      const tick = setInterval(() => {
        if (this.buf.includes('>')) {
          clearInterval(tick)
          resolve(this.buf.replace(/>/g, '').replace(/\r/g, '\n').trim())
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(tick)
          reject(new Error(`timeout waiting for prompt after "${cmd}" (got: ${JSON.stringify(this.buf)})`))
        }
      }, 25)
    })
  }

  close(): Promise<void> {
    return new Promise((resolve) => { this.port ? this.port.close(() => resolve()) : resolve() })
  }
}
