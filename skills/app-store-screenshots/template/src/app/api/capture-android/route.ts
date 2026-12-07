import { NextResponse } from "next/server";
import sharp from "sharp";
import { AdbUnavailableError, captureScreen, listDevices } from "@/lib/adb";
import { ownerPrefix } from "@/lib/accounts";
import { saveAsset } from "@/lib/asset-files";
import { isHosted } from "@/lib/hosting";
import { isLoopbackAuthority, rejectCrossSiteWrite, sniffImageType } from "@/lib/request-guard";
import { readJsonBody } from "@/lib/request-body";

export const dynamic = "force-dynamic";

/** Connected Android devices, or `adb: false` when adb isn't installed. */
export async function GET(req: Request) {
  // A hosted server has no phone attached: report no adb so the button stays hidden.
  if (isHosted()) return NextResponse.json({ ok: true, adb: false, devices: [] });
  // Device serials and models are only for the local editor.
  if (!isLoopbackAuthority(req.headers.get("host") || "")) {
    return NextResponse.json({ ok: false, error: "Only available on localhost" }, { status: 403 });
  }
  try {
    return NextResponse.json({ ok: true, adb: true, devices: await listDevices() });
  } catch (e) {
    if (e instanceof AdbUnavailableError) {
      return NextResponse.json({ ok: true, adb: false, devices: [], error: e.message });
    }
    return NextResponse.json({ ok: false, adb: true, devices: [], error: String(e) }, { status: 500 });
  }
}

/**
 * Captures the device's current screen into public/screenshots/uploaded/.
 * Body: `{ serial?: string, cleanStatusBar?: boolean }`. Without a serial the
 * only connected device is used; with several, the caller must pick one.
 */
export async function POST(req: Request) {
  if (isHosted()) {
    return NextResponse.json({ ok: false, error: "Phone capture only works when the editor runs on your own computer." }, { status: 404 });
  }
  // This route WRITES A FILE to disk. See lib/request-guard.ts.
  const blocked = rejectCrossSiteWrite(req);
  if (blocked) {
    return NextResponse.json({ ok: false, error: blocked.error }, { status: blocked.status });
  }
  const owner = await ownerPrefix();
  if (owner.response) return owner.response;
  const input = await readJsonBody(req, 4096);
  if (input.response) return input.response;
  const body = (input.value || {}) as { serial?: unknown; cleanStatusBar?: unknown };

  let serial = typeof body.serial === "string" ? body.serial : "";
  try {
    const devices = await listDevices();
    if (!serial) {
      if (devices.length === 0) {
        return NextResponse.json(
          { ok: false, error: "No Android device found. Plug one in with USB debugging on, then accept the prompt on the phone." },
          { status: 409 },
        );
      }
      if (devices.length > 1) {
        return NextResponse.json({ ok: false, error: "Several devices connected; choose one.", devices }, { status: 409 });
      }
      serial = devices[0].serial;
    } else if (!devices.some((d) => d.serial === serial)) {
      return NextResponse.json({ ok: false, error: `Device ${serial} is not connected` }, { status: 409 });
    }

    const raw = await captureScreen(serial, { cleanStatusBar: body.cleanStatusBar !== false });
    if (sniffImageType(raw) !== "image/png") {
      return NextResponse.json({ ok: false, error: "The device did not return a PNG. Unlock the screen and try again." }, { status: 502 });
    }
    // Store opaque RGB: the stores reject alpha, and so does the export pipeline.
    const png = await sharp(raw).flatten({ background: "#000000" }).removeAlpha().png().toBuffer();
    const { width, height } = await sharp(png).metadata();
    return NextResponse.json({ ok: true, path: await saveAsset("image", png, "png", owner.prefix), width, height, serial });
  } catch (e) {
    if (e instanceof AdbUnavailableError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: 501 });
    }
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
