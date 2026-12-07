"use client";
import * as React from "react";
import { Loader2, RefreshCw, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Device = { serial: string; model: string };
type Probe = { adb: boolean; devices: Device[]; error?: string };

const CLEAN_KEY = "app-store-screenshots:android-clean-status-bar";

async function probe(): Promise<Probe> {
  try {
    const resp = await fetch("/api/capture-android", { signal: AbortSignal.timeout(10000) });
    if (!resp.ok) return { adb: false, devices: [] };
    const json = (await resp.json()) as Probe;
    return { adb: !!json.adb, devices: json.devices || [], error: json.error };
  } catch {
    return { adb: false, devices: [] };
  }
}

// One probe per page load decides whether the button shows at all; opening
// the menu probes again so a phone plugged in later is picked up.
let firstProbe: Promise<Probe> | null = null;

type Props = {
  onCaptured: (path: string, size: { w: number; h: number }) => void;
  onError: (message: string) => void;
  onBusy?: (busy: boolean) => void;
};

/** "Phone" button: captures a connected Android device's screen over adb. */
export function DeviceCaptureButton({ onCaptured, onError, onBusy }: Props) {
  const [state, setState] = React.useState<Probe | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [clean, setClean] = React.useState(true);

  React.useEffect(() => {
    let alive = true;
    firstProbe ??= probe();
    firstProbe.then((p) => alive && setState(p));
    try { setClean(localStorage.getItem(CLEAN_KEY) !== "0"); } catch { /* storage blocked */ }
    return () => { alive = false; };
  }, []);

  if (!state?.adb) return null;

  async function refresh() {
    const next = await probe();
    firstProbe = Promise.resolve(next);
    setState(next);
  }

  async function capture(serial: string) {
    setBusy(true);
    onBusy?.(true);
    try {
      const resp = await fetch("/api/capture-android", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serial, cleanStatusBar: clean }),
        signal: AbortSignal.timeout(45000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean; path?: string; width?: number; height?: number; error?: string;
      };
      if (!resp.ok || !json.ok || !json.path) throw new Error(json.error || `Capture failed (${resp.status})`);
      onCaptured(json.path, { w: json.width || 0, h: json.height || 0 });
    } catch (e) {
      onError(e instanceof Error ? e.message : "Capture failed");
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }

  return (
    <DropdownMenu onOpenChange={(open) => { if (open) void refresh(); }}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8"
          disabled={busy}
          title="Capture the screen of a connected Android device (adb)"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Smartphone className="h-3.5 w-3.5" />}
          Phone
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs">Capture current screen</DropdownMenuLabel>
        {state.devices.length === 0 ? (
          <DropdownMenuItem disabled className="text-xs">
            No device. Plug in a phone with USB debugging on.
          </DropdownMenuItem>
        ) : (
          state.devices.map((d) => (
            <DropdownMenuItem key={d.serial} className="text-xs" onSelect={() => void capture(d.serial)}>
              <Smartphone className="mr-2 h-3.5 w-3.5" />
              <span className="truncate">{d.model}</span>
              <span className="ml-auto pl-2 text-[10px] text-muted-foreground">{d.serial}</span>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          className="text-xs"
          checked={clean}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={(v) => {
            setClean(!!v);
            try { localStorage.setItem(CLEAN_KEY, v ? "1" : "0"); } catch { /* storage blocked */ }
          }}
        >
          Clean status bar (9:41, full battery)
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem className="text-xs" onSelect={(e) => { e.preventDefault(); void refresh(); }}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh devices
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
