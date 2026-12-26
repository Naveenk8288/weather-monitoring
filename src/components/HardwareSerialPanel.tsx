import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CloudRain,
  Code2,
  Copy,
  Cpu,
  Droplets,
  Loader2,
  Plug,
  Send,
  Terminal,
  Thermometer,
  Trash2,
  Unplug,
  Usb
} from 'lucide-react';
import { useSimulator } from '../context/SimulatorContext';
import {
  SUPPORTED_BAUD_RATES,
  SupportedBaudRate
} from '../services/serialHardware';

const ESP32_ARDUINO_SNIPPET = `// Arduino / ESP32 -> USB Serial output (115200 baud)
// Works automatically with this live FPGA dashboard!
void loop() {
  int temp = dht.readTemperature();   // 0..60 C
  int hum  = dht.readHumidity();      // 0..100 %
  int rain = digitalRead(RAIN_PIN) == LOW ? 1 : 0;

  Serial.print("T:"); Serial.print(temp);
  Serial.print(" H:"); Serial.print(hum);
  Serial.print(" R:"); Serial.println(rain);
  delay(1000);
}`;

const BASYS3_VERILOG_SNIPPET = `// Basys 3 FPGA (XC7A35T) -> USB-UART TX (Pin A18, 115200 8N1)
// Switch framing to "Binary (0xAA)" above and send 4 raw bytes:
//   Byte 0: 8'hAA          (Sync header)
//   Byte 1: temp_in[7:0]   (0..60 °C)
//   Byte 2: hum_in[7:0]    (0..100 %)
//   Byte 3: {7'd0, rain_in} (0 = DRY, 1 = RAIN)
// Or send ASCII text lines like: "T:41 H:82 R:1\\n"`;

export const HardwareSerialPanel: React.FC = () => {
  const {
    serialSupported,
    serialState,
    serialError,
    connectedPort,
    serialBaudRate,
    setSerialBaudRate,
    serialFraming,
    setSerialFraming,
    hardwareReading,
    hardwarePacketCount,
    serialLogs,
    connectHardwarePort,
    disconnectHardwarePort,
    sendHardwareCommand,
    injectTestHardwareLine,
    clearSerialLogs,
    registered,
    lcdLines
  } = useSimulator();

  const [txCommand, setTxCommand] = useState('');
  const [testPayload, setTestPayload] = useState('T:42 H:85 R:1');
  const [showGuide, setShowGuide] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [serialLogs.length]);

  const isConnected = serialState === 'connected';
  const isConnecting = serialState === 'connecting';

  const handleSendTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txCommand.trim() || !isConnected) return;
    await sendHardwareCommand(txCommand);
    setTxCommand('');
  };

  const handleInjectTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPayload.trim()) return;
    injectTestHardwareLine(testPayload);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const lastRxTime = hardwareReading
    ? new Date(hardwareReading.receivedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    : null;

  return (
    <div className="mt-3.5 space-y-3.5">
      {/* Hardware Port Connection Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-500/30 bg-[#071316]/94 p-3.5 text-[#ecfeff]">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isConnected
                  ? 'animate-pulse bg-cyan-400 shadow-[0_0_10px_#22d3ee]'
                  : isConnecting
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-slate-500'
              }`}
            />
            <span className="font-mono text-xs font-bold text-white">
              {isConnected && connectedPort
                ? connectedPort.label
                : isConnecting
                  ? 'Waiting for USB port selection…'
                  : 'Hardware Port Disconnected'}
            </span>
          </div>

          {isConnected && (
            <span className="rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
              {hardwarePacketCount} RX packets{lastRxTime ? ` · Last ${lastRxTime}` : ''}
            </span>
          )}
        </div>

        {/* Baud, Framing, Connect/Disconnect */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/25 bg-[#0c1d22] px-2.5 py-1 font-mono text-[11px] text-cyan-100">
            <span className="text-cyan-300/75">Baud:</span>
            <select
              value={serialBaudRate}
              disabled={isConnected || isConnecting}
              onChange={(e) => setSerialBaudRate(Number(e.target.value) as SupportedBaudRate)}
              aria-label="USB serial baud rate"
              className="bg-transparent font-bold text-white focus:outline-none disabled:opacity-60"
            >
              {SUPPORTED_BAUD_RATES.map((rate) => (
                <option key={rate} value={rate} className="bg-[#071316] text-white">
                  {rate}
                </option>
              ))}
            </select>
          </label>

          <div
            role="group"
            aria-label="Serial packet framing"
            className="inline-flex rounded-full border border-cyan-400/25 bg-[#0c1d22] p-0.5 font-mono text-[10px]"
          >
            <button
              type="button"
              disabled={isConnected || isConnecting}
              onClick={() => setSerialFraming('ascii')}
              className={`rounded-full px-2.5 py-1 font-bold transition disabled:opacity-60 ${
                serialFraming === 'ascii'
                  ? 'bg-cyan-400 text-[#041216]'
                  : 'text-cyan-200/75 hover:text-white'
              }`}
            >
              ASCII Text
            </button>
            <button
              type="button"
              disabled={isConnected || isConnecting}
              onClick={() => setSerialFraming('binary')}
              className={`rounded-full px-2.5 py-1 font-bold transition disabled:opacity-60 ${
                serialFraming === 'binary'
                  ? 'bg-cyan-400 text-[#041216]'
                  : 'text-cyan-200/75 hover:text-white'
              }`}
            >
              Binary (0xAA)
            </button>
          </div>

          {isConnected ? (
            <button
              type="button"
              onClick={() => void disconnectHardwarePort()}
              className="inline-flex items-center gap-1.5 rounded-full border border-red-400/55 bg-red-500/20 px-4 py-1.5 font-mono text-xs font-bold text-red-200 transition hover:bg-red-500/35"
            >
              <Unplug className="h-3.5 w-3.5" />
              Disconnect Port
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void connectHardwarePort()}
              disabled={!serialSupported || isConnecting}
              className="inline-flex items-center gap-1.5 rounded-full bg-cyan-400 px-4 py-1.5 font-mono text-xs font-bold text-[#041216] shadow-[0_0_20px_rgba(34,211,238,0.4)] transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isConnecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plug className="h-3.5 w-3.5" />
              )}
              {isConnecting ? 'Connecting…' : 'Connect USB Port'}
            </button>
          )}
        </div>
      </div>

      {/* Browser Compatibility Warning (Safari / Mobile) or Serial Error */}
      {!serialSupported && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3.5 py-2.5 font-mono text-[11px] text-amber-800 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Desktop Chrome, Edge, or Brave required for direct USB ports.</strong> Your
            current browser does not expose the Web Serial API (`navigator.serial`). Open this live
            site in Chrome/Edge on your laptop to pick your Basys 3 / ESP32 / Arduino COM/USB port,
            or test packet decoding below right now.
          </div>
        </div>
      )}

      {serialError && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/12 px-3.5 py-2 font-mono text-[11px] text-red-700 dark:text-red-300">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {serialError}
          </span>
          <button
            type="button"
            onClick={() => void connectHardwarePort()}
            className="rounded-full border border-current px-2.5 py-0.5 font-bold hover:opacity-80"
          >
            Reconnect
          </button>
        </div>
      )}

      {/* Live Decoded Hardware Telemetry + Serial Monitor Terminal */}
      <div className="grid gap-3.5 lg:grid-cols-12">
        {/* Left: Live Hardware Sensor & FPGA Output Readout */}
        <div className="rounded-2xl border border-[#b59c6a]/30 bg-[#081209]/94 p-3.5 text-[#f5efe0] lg:col-span-6 dark:border-cyan-400/20">
          <div className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-2 font-mono">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
              <Usb className="h-3.5 w-3.5" />
              Live Hardware Port Output
            </span>
            <span className="text-[10px] text-[#e8cfa0]/65">
              {hardwareReading
                ? `Format: ${hardwareReading.format.toUpperCase()}`
                : 'Awaiting USB serial packet…'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 font-mono">
            <div className="rounded-xl border border-white/10 bg-[#0d1c10] px-3 py-2">
              <div className="flex items-center justify-between text-[10px] uppercase text-[#e8cfa0]/60">
                <span className="inline-flex items-center gap-1">
                  <Thermometer className="h-3 w-3 text-red-400" /> HW Temp
                </span>
                <span>temp_in</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-lg font-bold text-white">
                  {hardwareReading ? `${hardwareReading.rawTemp}°C` : `${registered.latchedTemp}°C`}
                </span>
                <span className="text-[11px] text-amber-300">
                  8&apos;d{registered.latchedTemp}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0d1c10] px-3 py-2">
              <div className="flex items-center justify-between text-[10px] uppercase text-[#e8cfa0]/60">
                <span className="inline-flex items-center gap-1">
                  <Droplets className="h-3 w-3 text-sky-400" /> HW Humidity
                </span>
                <span>hum_in</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-lg font-bold text-white">
                  {hardwareReading
                    ? `${hardwareReading.rawHumidity}%`
                    : `${registered.latchedHumidity}%`}
                </span>
                <span className="text-[11px] text-sky-300">
                  8&apos;d{registered.latchedHumidity}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0d1c10] px-3 py-2">
              <div className="flex items-center justify-between text-[10px] uppercase text-[#e8cfa0]/60">
                <span className="inline-flex items-center gap-1">
                  <CloudRain className="h-3 w-3 text-cyan-400" /> HW Rain Pin
                </span>
                <span>rain_in</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-base font-bold text-white">
                  {registered.latchedRain ? 'WET (RAIN)' : 'DRY'}
                </span>
                <span className="text-[11px] text-cyan-300">
                  1&apos;b{registered.latchedRain ? '1' : '0'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-cyan-400/30 bg-[#0c2126] px-3 py-2">
              <div className="flex items-center justify-between text-[10px] uppercase text-cyan-200/75">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="h-3 w-3 text-cyan-300" /> FPGA Output
                </span>
                <span>status</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span
                  className={`text-base font-bold ${
                    registered.tempStatus === '10'
                      ? 'text-red-400'
                      : registered.tempStatus === '00'
                        ? 'text-sky-300'
                        : 'text-emerald-300'
                  }`}
                >
                  {registered.tempLabel}
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  2&apos;b{registered.tempStatus}
                </span>
              </div>
            </div>
          </div>

          {/* Live Mirrored 16x2 LCD & Test Packet Simulator */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#86d654]/35 bg-[#0e2210] px-3 py-2 font-mono text-[11px]">
            <span className="text-[#86d654]">
              LCD: <strong>{lcdLines[0].trim()}</strong> | <strong>{lcdLines[1].trim()}</strong>
            </span>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/25"
            >
              <Code2 className="h-3 w-3" />
              {showGuide ? 'Hide UART Guide' : 'UART Format & Code'}
            </button>
          </div>
        </div>

        {/* Right: Live Serial Monitor RX/TX Console */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#b59c6a]/30 bg-[#050c0e]/95 p-3.5 font-mono text-xs text-cyan-100 lg:col-span-6 dark:border-cyan-400/20">
          <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
              <Terminal className="h-3.5 w-3.5" />
              Serial UART Monitor ({serialBaudRate} 8N1)
            </span>
            <button
              type="button"
              onClick={clearSerialLogs}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-white/40 hover:text-white"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>

          {/* Scrollable Log Output */}
          <div className="h-32 overflow-y-auto rounded-xl border border-white/10 bg-black/80 p-2.5 text-[11px] leading-relaxed">
            {serialLogs.length === 0 ? (
              <div className="text-slate-400">
                Plug in your Basys 3 FPGA, ESP32, or Arduino via USB and click{' '}
                <strong className="text-cyan-300">Connect USB Port</strong>. Incoming UART lines
                (like <code className="text-emerald-300">T:34 H:72 R:1</code>,{' '}
                <code className="text-emerald-300">34,72,1</code>, or JSON) will stream here and
                update the 3D Basys 3 board live.
              </div>
            ) : (
              serialLogs.map((entry) => (
                <div key={entry.id} className="flex gap-2">
                  <span className="shrink-0 text-slate-500">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}
                  </span>
                  <span
                    className={`shrink-0 font-bold ${
                      entry.direction === 'rx'
                        ? entry.parsed
                          ? 'text-emerald-400'
                          : 'text-slate-400'
                        : entry.direction === 'tx'
                          ? 'text-amber-300'
                          : 'text-cyan-400'
                    }`}
                  >
                    {entry.direction === 'rx' ? 'RX ←' : entry.direction === 'tx' ? 'TX →' : 'SYS'}
                  </span>
                  <span className="break-all text-slate-100">{entry.text}</span>
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>

          {/* TX Command Input (when connected) OR Test Packet Injector (when disconnected) */}
          {isConnected ? (
            <form onSubmit={handleSendTx} className="mt-2 flex gap-2">
              <input
                type="text"
                value={txCommand}
                onChange={(e) => setTxCommand(e.target.value)}
                placeholder="Send UART command to hardware (e.g. READ, RESET)…"
                aria-label="Send UART TX command"
                className="flex-1 rounded-full border border-cyan-400/30 bg-black/80 px-3.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-full bg-cyan-400 px-3.5 py-1.5 text-[11px] font-bold text-[#041216] transition hover:bg-cyan-300"
              >
                <Send className="h-3 w-3" />
                Send TX
              </button>
            </form>
          ) : (
            <form onSubmit={handleInjectTest} className="mt-2 flex flex-wrap gap-2">
              <input
                type="text"
                value={testPayload}
                onChange={(e) => setTestPayload(e.target.value)}
                placeholder="Test packet: T:42 H:85 R:1 or 42,85,1"
                aria-label="Test serial packet input"
                className="min-w-[170px] flex-1 rounded-full border border-white/15 bg-black/80 px-3.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-full border border-cyan-400/45 bg-cyan-500/15 px-3.5 py-1.5 text-[11px] font-bold text-cyan-200 transition hover:bg-cyan-500/30"
              >
                Test Decode
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Collapsible Hardware UART Format & Firmware Guide */}
      {showGuide && (
        <div className="grid gap-3 rounded-2xl border border-cyan-400/25 bg-[#061013]/95 p-4 font-mono text-[11px] text-slate-200 md:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-cyan-300">ESP32 / Arduino UART Output</span>
              <button
                type="button"
                onClick={() => void handleCopy('esp32', ESP32_ARDUINO_SNIPPET)}
                className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-0.5 text-[10px] text-slate-300 hover:border-cyan-400 hover:text-white"
              >
                {copiedKey === 'esp32' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-white/10 bg-black/85 p-3 text-[10.5px] leading-relaxed text-emerald-200">
              {ESP32_ARDUINO_SNIPPET}
            </pre>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-amber-300">Basys 3 FPGA (USB-UART Pin A18)</span>
              <button
                type="button"
                onClick={() => void handleCopy('basys3', BASYS3_VERILOG_SNIPPET)}
                className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-0.5 text-[10px] text-slate-300 hover:border-amber-400 hover:text-white"
              >
                {copiedKey === 'basys3' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-white/10 bg-black/85 p-3 text-[10.5px] leading-relaxed text-amber-100">
              {BASYS3_VERILOG_SNIPPET}
            </pre>
            <div className="mt-2 text-[10px] text-slate-400">
              Accepted ASCII formats: <code className="text-cyan-200">T:34 H:72 R:1</code> ·{' '}
              <code className="text-cyan-200">34,72,1</code> ·{' '}
              <code className="text-cyan-200">{'{"temp":34,"humidity":72,"rain":1}'}</code>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
