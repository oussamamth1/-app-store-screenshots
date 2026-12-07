import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { ownerPrefix } from "@/lib/accounts";
import { readStored, writeStored } from "@/lib/file-store";
import { projectValidationError } from "@/lib/project-schema";
import { rejectCrossSiteWrite } from "@/lib/request-guard";
import { readJsonBody } from "@/lib/request-body";

export const dynamic = "force-dynamic";

const PROJECT_FILE = "app-store-screenshots.json";

/** The project file's text, or null when there is none yet. */
async function readProject(prefix: string): Promise<string | null> {
  const bytes = await readStored(PROJECT_FILE, "root", prefix);
  return bytes === null ? null : bytes.toString("utf8");
}

const revision = (raw: string | null) => `"${raw === null ? "missing" : createHash("sha256").update(raw).digest("hex")}"`;
let writes: Promise<unknown> = Promise.resolve();

export async function GET() {
  const owner = await ownerPrefix();
  if (owner.response) return owner.response;
  try {
    const raw = await readProject(owner.prefix);
    if (raw === null) {
      return NextResponse.json({ ok: true, state: null }, { headers: { ETag: revision(null), "Cache-Control": "no-store" } });
    }
    const parsed = JSON.parse(raw);
    const validationError = projectValidationError(parsed);
    if (validationError) throw new Error(validationError);
    return NextResponse.json({ ok: true, state: parsed }, { headers: { ETag: revision(raw), "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  // This route OVERWRITES a git-tracked file (a Blob object when hosted). See lib/request-guard.ts.
  const blocked = rejectCrossSiteWrite(req);
  if (blocked) {
    return NextResponse.json({ ok: false, error: blocked.error }, { status: blocked.status });
  }
  const owner = await ownerPrefix();
  if (owner.response) return owner.response;
  const parsed = await readJsonBody(req, 64 * 1024 * 1024);
  if (parsed.response) return parsed.response;
  const body = parsed.value;
  const validationError = projectValidationError(body);
  if (validationError) {
    return NextResponse.json({ ok: false, error: validationError }, { status: 400 });
  }
  // Compare and replace in one queue so two tabs cannot both save the same
  // revision. CLI writers may omit If-Match for backwards compatibility.
  const result = writes.then(() => writeProject(body, req.headers.get("if-match"), owner.prefix));
  writes = result.catch(() => undefined);
  return result;
}

async function writeProject(body: unknown, expected: string | null, prefix: string) {
  try {
    if (expected !== null) {
      const current = await readProject(prefix);
      if (expected !== revision(current)) {
        return NextResponse.json(
          { ok: false, error: "Project changed in another tab or on disk. Your edits are still open here; export or copy them before reloading." },
          { status: 412 },
        );
      }
    }
    const pretty = JSON.stringify(body, null, 2) + "\n";
    // Readers must see either the previous complete project or the next one.
    await writeStored(PROJECT_FILE, "root", pretty, "application/json", prefix);
    return NextResponse.json({ ok: true }, { headers: { ETag: revision(pretty) } });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
