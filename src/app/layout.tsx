import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { AppHeader } from "@/components/app-header";
import { ServerRestartBanner } from "@/components/server-restart-banner";
import { cn } from "@/utils/cn";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: {
    default: "fde-sim",
    template: "%s | fde-sim",
  },
  description: "Local practice simulator for AI-assisted Forward Deployed Engineer interviews.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={cn(plexSans.variable, plexMono.variable, "min-h-screen font-sans antialiased")}
      >
        <ServerRestartBanner />
        <AppHeader />
        {children}
      </body>
    </html>
  );
}
