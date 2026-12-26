import { TempStatusBits, WeatherInputs } from '../sim/weatherLogic';

export type SerialFramingMode = 'ascii' | 'binary';
export type SerialConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export const SUPPORTED_BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const;
export type SupportedBaudRate = (typeof SUPPORTED_BAUD_RATES)[number];

export interface HardwareReading {
  fpgaInputs: WeatherInputs;
  rawTemp: number;
  rawHumidity: number;
  rawLine: string;
  format: 'json' | 'kv' | 'csv' | 'binary';
  receivedAt: number;
  hwTempStatus?: TempStatusBits;
  hwHumAlert?: boolean;
  hwRainAlert?: boolean;
}

export interface SerialLogEntry {
  id: number;
  direction: 'rx' | 'tx' | 'sys';
  text: string;
  timestamp: number;
  parsed?: boolean;
}

export interface ConnectedPortInfo {
  label: string;
  vendorId?: number;
  productId?: number;
  baudRate: number;
  framing: SerialFramingMode;
}

/* Minimal W3C Web Serial API types for strict TypeScript without extra @types deps */
export interface WebSerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface WebSerialPort {
  open(options: {
    baudRate: number;
    dataBits?: number;
    stopBits?: number;
    parity?: 'none' | 'even' | 'odd';
  }): Promise<void>;
  close(): Promise<void>;
  getInfo(): WebSerialPortInfo;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  addEventListener?(type: string, listener: EventListener): void;
  removeEventListener?(type: string, listener: EventListener): void;
}

interface WebSerialNavigator {
  serial?: {
    requestPort(options?: { filters?: Array<{ usbVendorId?: number; usbProductId?: number }> }): Promise<WebSerialPort>;
    getPorts(): Promise<WebSerialPort[]>;
  };
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

const KNOWN_USB_VENDORS: Record<number, string> = {
  0x0403: 'FTDI / Digilent Basys 3 FPGA',
  0x10c4: 'Silicon Labs CP210x (ESP32)',
  0x1a86: 'WCH CH340/CH341 USB-UART',
  0x2341: 'Arduino',
  0x2a03: 'Arduino',
  0x303a: 'Espressif Native USB (ESP32)',
  0x067b: 'Prolific PL2303 USB-UART',
  0x2e8a: 'Raspberry Pi Pico'
};

export function describeSerialPort(info: WebSerialPortInfo): string {
  const vid = info.usbVendorId;
  const pid = info.usbProductId;
  if (vid !== undefined) {
    const vendorName = KNOWN_USB_VENDORS[vid] ?? 'USB Serial Device';
    const vidHex = `0x${vid.toString(16).toUpperCase().padStart(4, '0')}`;
    const pidHex = pid !== undefined ? `:0x${pid.toString(16).toUpperCase().padStart(4, '0')}` : '';
    return `${vendorName} (${vidHex}${pidHex})`;
  }
  return 'USB Serial Hardware Port';
}

function clampFpgaInputs(temp: number, humidity: number, rain: boolean): WeatherInputs {
  return {
    temp: Math.max(0, Math.min(60, Math.round(temp))),
    humidity: Math.max(0, Math.min(100, Math.round(humidity))),
    rain: Boolean(rain)
  };
}

function parseBoolToken(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val > 0;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (['1', 'true', 'yes', 'wet', 'rain', 'raining', 'on', 'high'].includes(s)) return true;
    if (['0', 'false', 'no', 'dry', 'none', 'off', 'low'].includes(s)) return false;
  }
  return undefined;
}

function parseTempStatusBits(val: unknown): TempStatusBits | undefined {
  if (typeof val !== 'string') return undefined;
  const s = val.trim().toUpperCase();
  if (s === '00' || s === 'COLD' || s === "2'B00") return '00';
  if (s === '01' || s === 'NORMAL' || s === 'NORM' || s === "2'B01") return '01';
  if (s === '10' || s === 'HOT' || s === "2'B10") return '10';
  return undefined;
}

/**
 * Parses a single ASCII UART line from Basys 3 FPGA, ESP32, or Arduino hardware.
 * Supports:
 *  - JSON: {"temp":34,"humidity":72,"rain":1} or {"t":34,"h":72,"r":0}
 *  - Key/Value or LCD format: T:34C H:72% R:1  |  temp=41 humidity=82 rain=0  |  TEMP:28 HUM:65 RAIN:WET
 *  - CSV: 34,72,1 or 34.5, 72, 0
 */
export function parseSerialTextLine(
  rawInput: string,
  fallbackInputs?: WeatherInputs
): HardwareReading | null {
  // Strip ANSI escape sequences and trim control whitespace
  const cleaned = rawInput
    .replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/\r/g, '')
    .trim();

  if (!cleaned) return null;

  // 1. JSON payload (allow prefix like "DATA: {...}")
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const obj = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
      const tRaw = obj.temp ?? obj.temperature ?? obj.temp_in ?? obj.t ?? obj.T;
      const hRaw = obj.humidity ?? obj.hum ?? obj.hum_in ?? obj.rh ?? obj.h ?? obj.H;
      const rRaw = obj.rain ?? obj.rain_in ?? obj.rain_alert ?? obj.r ?? obj.R;

      const tNum = tRaw !== undefined ? Number(tRaw) : undefined;
      const hNum = hRaw !== undefined ? Number(hRaw) : undefined;
      const rBool = parseBoolToken(rRaw);

      if (
        (tNum !== undefined && Number.isFinite(tNum)) ||
        (hNum !== undefined && Number.isFinite(hNum))
      ) {
        const rawTemp = tNum !== undefined && Number.isFinite(tNum) ? tNum : (fallbackInputs?.temp ?? 25);
        const rawHumidity =
          hNum !== undefined && Number.isFinite(hNum) ? hNum : (fallbackInputs?.humidity ?? 50);
        const rain = rBool ?? fallbackInputs?.rain ?? false;

        return {
          fpgaInputs: clampFpgaInputs(rawTemp, rawHumidity, rain),
          rawTemp,
          rawHumidity,
          rawLine: cleaned,
          format: 'json',
          receivedAt: Date.now(),
          hwTempStatus: parseTempStatusBits(obj.temp_status ?? obj.status),
          hwHumAlert: parseBoolToken(obj.humidity_alert ?? obj.hum_alert),
          hwRainAlert: parseBoolToken(obj.rain_alert)
        };
      }
    } catch {
      // Fall through to KV/CSV parsers
    }
  }

  // 2. Key-Value / LCD-style format (e.g., "T:41C H:82% R:1", "temp=32 hum=68 rain=0")
  const tempMatch = cleaned.match(
    /(?:^|[\s,|;])(?:temp_in|temperature|temp|t)\s*[:=]\s*(-?\d+(?:\.\d+)?)\s*(?:°?c)?/i
  );
  const humMatch = cleaned.match(
    /(?:^|[\s,|;])(?:hum_in|humidity|hum|rh|h)\s*[:=]\s*(\d+(?:\.\d+)?)\s*%?/i
  );
  const rainMatch = cleaned.match(
    /(?:^|[\s,|;])(?:rain_in|rain_alert|rain|r)\s*[:=]\s*(0|1|true|false|yes|no|wet|dry|on|off|high|low)/i
  );
  const statusMatch = cleaned.match(
    /(?:^|[\s,|;])(?:temp_status|status|cond)\s*[:=]\s*(00|01|10|2'b00|2'b01|2'b10|cold|normal|norm|hot)/i
  );

  if (tempMatch || humMatch) {
    const rawTemp = tempMatch ? Number(tempMatch[1]) : (fallbackInputs?.temp ?? 25);
    const rawHumidity = humMatch ? Number(humMatch[1]) : (fallbackInputs?.humidity ?? 50);
    const rainFromWord = /\b(?:rain!|raining|wet)\b/i.test(cleaned)
      ? true
      : /\b(?:dry)\b/i.test(cleaned)
        ? false
        : undefined;
    const rain =
      (rainMatch ? parseBoolToken(rainMatch[1]) : undefined) ??
      rainFromWord ??
      fallbackInputs?.rain ??
      false;

    if (Number.isFinite(rawTemp) && Number.isFinite(rawHumidity)) {
      return {
        fpgaInputs: clampFpgaInputs(rawTemp, rawHumidity, rain),
        rawTemp,
        rawHumidity,
        rawLine: cleaned,
        format: 'kv',
        receivedAt: Date.now(),
        hwTempStatus: statusMatch ? parseTempStatusBits(statusMatch[1]) : undefined
      };
    }
  }

  // 3. Plain CSV format: "34,72,1" or "34.5, 72"
  const csvMatch = cleaned.match(
    /^\s*(-?\d+(?:\.\d+)?)\s*[,;\t]\s*(\d+(?:\.\d+)?)(?:\s*[,;\t]\s*(0|1|true|false|wet|dry|rain))?\s*$/i
  );
  if (csvMatch) {
    const rawTemp = Number(csvMatch[1]);
    const rawHumidity = Number(csvMatch[2]);
    const rain =
      (csvMatch[3] !== undefined ? parseBoolToken(csvMatch[3]) : undefined) ??
      fallbackInputs?.rain ??
      false;

    if (Number.isFinite(rawTemp) && Number.isFinite(rawHumidity) && rawHumidity >= 0 && rawHumidity <= 100) {
      return {
        fpgaInputs: clampFpgaInputs(rawTemp, rawHumidity, rain),
        rawTemp,
        rawHumidity,
        rawLine: cleaned,
        format: 'csv',
        receivedAt: Date.now()
      };
    }
  }

  return null;
}

/**
 * Extracts raw 4-byte binary frames from direct Verilog Basys 3 UART TX:
 *   [0xAA, temp_byte (0..80), hum_byte (0..100), rain_byte (0 or 1)]
 */
export function extractBinaryFrames(buffer: number[]): {
  frames: HardwareReading[];
  remaining: number[];
} {
  const frames: HardwareReading[] = [];
  let i = 0;

  while (i <= buffer.length - 4) {
    if (buffer[i] === 0xaa) {
      const tempByte = buffer[i + 1];
      const humByte = buffer[i + 2];
      const rainByte = buffer[i + 3];

      if (tempByte <= 80 && humByte <= 100 && (rainByte === 0 || rainByte === 1)) {
        const hexLine = [0xaa, tempByte, humByte, rainByte]
          .map((b) => `0x${b.toString(16).toUpperCase().padStart(2, '0')}`)
          .join(' ');
        frames.push({
          fpgaInputs: clampFpgaInputs(tempByte, humByte, rainByte === 1),
          rawTemp: tempByte,
          rawHumidity: humByte,
          rawLine: `${hexLine} -> T:${tempByte}C H:${humByte}% R:${rainByte}`,
          format: 'binary',
          receivedAt: Date.now()
        });
        i += 4;
        continue;
      }
    }
    i += 1;
  }

  return {
    frames,
    remaining: buffer.slice(i)
  };
}

export interface SerialManagerCallbacks {
  onReading: (reading: HardwareReading) => void;
  onLog: (direction: 'rx' | 'tx' | 'sys', text: string, parsed?: boolean) => void;
  onDisconnect: (reason?: string) => void;
}

export class SerialHardwareManager {
  private port: WebSerialPort | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private keepReading = false;
  private disconnectListener: EventListener | null = null;
  private textRemainder = '';
  private binaryBuffer: number[] = [];

  async connect(
    baudRate: number,
    framing: SerialFramingMode,
    callbacks: SerialManagerCallbacks,
    getFallbackInputs: () => WeatherInputs
  ): Promise<ConnectedPortInfo> {
    const nav = navigator as unknown as WebSerialNavigator;
    if (!nav.serial) {
      throw new Error(
        'Web Serial API is not supported in this browser. Open this site in Google Chrome, Microsoft Edge, or Brave on desktop.'
      );
    }

    await this.disconnect();

    const port = await nav.serial.requestPort();
    await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });

    const info = port.getInfo();
    const label = describeSerialPort(info);
    this.port = port;
    this.keepReading = true;
    this.textRemainder = '';
    this.binaryBuffer = [];

    const onPortDisconnect: EventListener = () => {
      void this.disconnect();
      callbacks.onDisconnect('USB hardware cable disconnected.');
    };
    this.disconnectListener = onPortDisconnect;
    port.addEventListener?.('disconnect', onPortDisconnect);

    callbacks.onLog('sys', `Connected to ${label} @ ${baudRate} baud (${framing.toUpperCase()})`);

    void this.readLoop(port, framing, callbacks, getFallbackInputs);

    return {
      label,
      vendorId: info.usbVendorId,
      productId: info.usbProductId,
      baudRate,
      framing
    };
  }

  private async readLoop(
    port: WebSerialPort,
    framing: SerialFramingMode,
    callbacks: SerialManagerCallbacks,
    getFallbackInputs: () => WeatherInputs
  ): Promise<void> {
    const decoder = new TextDecoder();

    while (port.readable && this.keepReading) {
      const reader = port.readable.getReader();
      this.reader = reader;

      try {
        while (this.keepReading) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value || value.length === 0) continue;

          if (framing === 'binary') {
            for (let k = 0; k < value.length; k++) {
              this.binaryBuffer.push(value[k]);
            }
            const { frames, remaining } = extractBinaryFrames(this.binaryBuffer);
            this.binaryBuffer = remaining.slice(-32);
            for (const frame of frames) {
              callbacks.onLog('rx', frame.rawLine, true);
              callbacks.onReading(frame);
            }
          } else {
            this.textRemainder += decoder.decode(value, { stream: true });
            const lines = this.textRemainder.split(/\r?\n/);
            this.textRemainder = lines.pop() ?? '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              const parsed = parseSerialTextLine(trimmed, getFallbackInputs());
              callbacks.onLog('rx', trimmed, Boolean(parsed));
              if (parsed) {
                callbacks.onReading(parsed);
              }
            }
          }
        }
      } catch (err) {
        if (this.keepReading) {
          const message = err instanceof Error ? err.message : 'Serial read interrupted.';
          callbacks.onLog('sys', `Port error: ${message}`);
          callbacks.onDisconnect(message);
        }
        break;
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // Ignore already released lock
        }
        if (this.reader === reader) {
          this.reader = null;
        }
      }
    }
  }

  async sendCommand(command: string, onLog: SerialManagerCallbacks['onLog']): Promise<void> {
    if (!this.port || !this.port.writable) {
      throw new Error('No writable hardware port connected.');
    }
    const writer = this.port.writable.getWriter();
    try {
      const payload = new TextEncoder().encode(`${command}\r\n`);
      await writer.write(payload);
      onLog('tx', command);
    } finally {
      writer.releaseLock();
    }
  }

  async disconnect(): Promise<void> {
    this.keepReading = false;

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // Ignore cancel errors during teardown
      }
      this.reader = null;
    }

    if (this.port) {
      if (this.disconnectListener) {
        this.port.removeEventListener?.('disconnect', this.disconnectListener);
        this.disconnectListener = null;
      }
      try {
        await this.port.close();
      } catch {
        // Ignore close errors if cable was already pulled
      }
      this.port = null;
    }

    this.textRemainder = '';
    this.binaryBuffer = [];
  }
}
