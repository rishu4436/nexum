import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AppProvider } from "@/components/state";
import { mainnetMarketsHost, hostSettings } from "@/lib/host";
import "./globals.css";
import "./handbook.css";
import "./exchange.css";
import "./creator.css";

export const metadata: Metadata = {
  title: { default: "NEXUM · Cardano Launch Terminal", template: "%s · NEXUM" },
  description: "Discover protected token launches, verify their terms and manage your contributions on Cardano.",
  icons: { icon: "/brand/nexum-mark.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const host = hostSettings();
  return <html lang="en"><body>{mainnetMarketsHost()?children:<AppProvider host={host} demoStart={host.mode === "demo" ? Date.now() : 0}>{children}</AppProvider>}</body></html>;
}
