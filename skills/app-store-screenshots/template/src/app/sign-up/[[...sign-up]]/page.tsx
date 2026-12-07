import { SignUp } from "@clerk/nextjs";
import { notFound } from "next/navigation";
import { accountsEnabled } from "@/lib/accounts";

export const dynamic = "force-dynamic";

/** Clerk's sign-up form, on the editor's own domain. Only exists when accounts are on. */
export default function Page() {
  if (!accountsEnabled()) notFound();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 p-6">
      <SignUp />
    </main>
  );
}
