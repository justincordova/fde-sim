import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { ServerRestartBanner } from "@/components/server-restart-banner";
import { MotionProvider } from "@/components/shell/motion-provider";
import { Sidebar } from "@/components/shell/sidebar";
import { THEME_SCRIPT } from "@/components/shell/theme";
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
    default: "fde sim",
    template: "%s | fde sim",
  },
  description: "Local practice simulator for AI-assisted Forward Deployed Engineer interviews.",
  // The app has its own dark theme. This tells Dark Reader to leave the page alone, so it
  // doesn't rewrite the HTML before React hydrates (which causes hydration mismatches).
  other: { "darkreader-lock": "true" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The font variables sit on <html>, where the theme's --font-sans is defined; on <body> the
    // theme variable couldn't see them and fell back to the system font.
    // suppressHydrationWarning: the theme script sets data-theme before React hydrates.
    <html lang="en" className={cn(plexSans.variable, plexMono.variable)} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string, sets the theme before paint */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-paper font-sans text-ink antialiased">
        <MotionProvider>
          <a
            href="#content"
            className="sr-only z-50 rounded-lg bg-sheet text-[14px] text-ink shadow-float focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-3 focus:py-2"
          >
            Skip to content
          </a>
          <div className="flex min-h-screen">
            <Sidebar />
            <div id="content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
              <ServerRestartBanner />
              {children}
            </div>
          </div>
          <Toaster />
        </MotionProvider>
      </body>
    </html>
  );
}
