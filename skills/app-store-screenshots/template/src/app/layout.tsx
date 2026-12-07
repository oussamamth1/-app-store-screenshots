import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { accountsEnabled, ownerCacheKey } from "@/lib/accounts";
import "./globals.css";

const font = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "App Store Screenshots",
  description: "Design and export App Store + Google Play screenshots.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const accounts = accountsEnabled();
  // Per-user localStorage cache key (see lib/storage.ts); empty without accounts.
  const owner = accounts ? await ownerCacheKey() : "";
  const page = (
    <html lang="en">
      <head>
        {owner && <meta name="editor-owner" content={owner} />}
        {accounts && <meta name="editor-accounts" content="1" />}
      </head>
      <body className={font.className}>{children}</body>
    </html>
  );
  // Only mount Clerk when it is configured, so the local editor never needs keys.
  return accounts ? <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up">{page}</ClerkProvider> : page;
}
