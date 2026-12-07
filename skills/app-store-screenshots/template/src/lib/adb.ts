// Server-only: talks to a USB/Wi-Fi Android device through `adb`, so Android,
// Flutter and React Native apps can be captured straight into the editor.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export type AdbDevice = { serial: string; model: string };

const SERIAL = /^[\w.:\-]+$/;
const MAX_SCREENCAP_BYTES = 32 * 1024 * 1024;

/** `$ADB`, then the SDK's platform-tools, then whatever `adb` is on PATH. */
function adbPath(): string {
  if (process.env.ADB) return process.env.ADB;
  const exe = process.platform === "win32" ? "adb.exe" : "adb";
  for (const sdk of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT]) {
    if (!sdk) continue;
    const candidate = path.join(/*turbopackIgnore: true*/ sdk, "platform-tools", exe);
    if (existsSync(candidate)) return candidate;
  }
  return "adb";
}

function run(args: string[], options: { binary?: boolean; timeout?: number } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      /*turbopackIgnore: true*/ adbPath(),
      args,
      { encoding: "buffer", maxBuffer: MAX_SCREENCAP_BYTES, timeout: options.timeout ?? 15000, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const detail = stderr?.toString().trim();
          reject(new Error(detail || error.message));
        } else {
          resolve(stdout);
        }
      },
    );
  });
}

export class AdbUnavailableError extends Error {}

/** Devices in the `device` state (unauthorized/offline ones can't be captured). */
export async function listDevices(): Promise<AdbDevice[]> {
  let out: Buffer;
  try {
    out = await run(["devices", "-l"], { timeout: 8000 });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    const message = e instanceof Error ? e.message : String(e);
    if (code === "ENOENT" || /ENOENT|not found|not recognized/i.test(message)) {
      throw new AdbUnavailableError("adb not found. Install Android platform-tools or set $ADB / $ANDROID_HOME.");
    }
    throw e;
  }
  return out
    .toString("utf8")
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2 && parts[1] === "device" && SERIAL.test(parts[0]))
    .map((parts) => {
      const model = parts.find((p) => p.startsWith("model:"))?.slice(6).replace(/_/g, " ");
      return { serial: parts[0], model: model || parts[0] };
    });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Android's System UI demo mode: fixed clock, full battery and signal, no
// notification icons. The store-ready equivalent of Apple's 9:41 status bar.
const DEMO_COMMANDS: Array<Record<string, string>> = [
  { command: "clock", hhmm: "0941" },
  { command: "battery", level: "100", plugged: "false" },
  { command: "network", wifi: "show", level: "4" },
  { command: "network", mobile: "show", datatype: "none", level: "4" },
  { command: "notifications", visible: "false" },
];

async function broadcastDemo(serial: string, extras: Record<string, string>) {
  const args = ["-s", serial, "shell", "am", "broadcast", "-a", "com.android.systemui.demo"];
  for (const [key, value] of Object.entries(extras)) args.push("-e", key, value);
  await run(args);
}

async function enterDemoMode(serial: string) {
  await run(["-s", serial, "shell", "settings", "put", "global", "sysui_demo_allowed", "1"]);
  await broadcastDemo(serial, { command: "enter" });
  for (const extras of DEMO_COMMANDS) await broadcastDemo(serial, extras);
  await sleep(700); // let the status bar redraw before the capture
}

async function exitDemoMode(serial: string) {
  await broadcastDemo(serial, { command: "exit" }).catch(() => undefined);
}

/** PNG bytes of the device's current screen. */
export async function captureScreen(serial: string, options: { cleanStatusBar?: boolean } = {}): Promise<Buffer> {
  if (!SERIAL.test(serial)) throw new Error("Invalid device serial");
  if (options.cleanStatusBar) {
    // Demo mode is best-effort: some OEM builds ignore it, the capture still works.
    await enterDemoMode(serial).catch(() => undefined);
  }
  try {
    // exec-out streams raw bytes; plain `shell` mangles \n on older devices.
    return await run(["-s", serial, "exec-out", "screencap", "-p"], { timeout: 20000 });
  } finally {
    if (options.cleanStatusBar) await exitDemoMode(serial);
  }
}
