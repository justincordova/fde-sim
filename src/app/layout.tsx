import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { AppHeader } from "@/components/app-header";
import { ServerRestartBanner } from "@/components/server-restart-banner";
import { Toaster } from "@/components/ui/toast";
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
    // The font variables sit on <html>, where the theme's --font-sans is defined; on <body> the
    // theme variable couldn't see them and fell back to the system font.
    <html lang="en" className={cn(plexSans.variable, plexMono.variable)}>
      <body className="min-h-screen font-sans antialiased">
        <ServerRestartBanner />
        <AppHeader />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
