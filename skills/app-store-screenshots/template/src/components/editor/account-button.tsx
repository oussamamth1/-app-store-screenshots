"use client";
import * as React from "react";
import { UserButton } from "@clerk/nextjs";

/** Avatar with account settings and sign-out. Renders nothing unless the
 * layout mounted Clerk (accounts enabled), so local editors are unaffected. */
export function AccountButton() {
  const [enabled, setEnabled] = React.useState(false);
  React.useEffect(() => {
    setEnabled(!!document.querySelector('meta[name="editor-accounts"]'));
  }, []);
  if (!enabled) return null;
  return <UserButton />;
}
