import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./tokens.css";
import "./kit.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "EKON Request A2P",
  description: "Send EKON your LLC details and EKON registers your texting (A2P) for you.",
  robots: { index: false, follow: false },
  icons: { icon: "/logo.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      {/* Night mode and text size, picked in the CRM's top bar. Does nothing until the CRM page sends a choice. See docs/CRM-DISPLAY.md in ekon-sendblaster. */}
      <head><script async src="https://ekon-sendblaster-production.up.railway.app/addons/app-display.js" /></head>
      <body>{children}</body>
    </html>
  );
}
