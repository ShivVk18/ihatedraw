import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Inter_Tight, JetBrains_Mono, Kalam } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@outpost/ui/components/sonner";
import { TooltipProvider } from "@outpost/ui/components/tooltip";
import { WorkspaceProvider } from "@/workspace/components/WorkspaceProvider";
import "./globals.css";
import { themeColor } from "@outpost/ui/tokens";

/** Primary UI font. */
const interTight = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

/** Serif option for canvas text (font family 5). Not used by the UI chrome. */
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

/** Monospace for labels, meta, shortcuts and code. */
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

/** Handwritten marker font for sticky notes and casual annotations. */
const kalam = Kalam({
  variable: "--font-kalam",
  subsets: ["latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: { default: "SketchAI", template: "%s · SketchAI" },
  description: "An infinite, AI-native, collaborative visual workspace",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: themeColor.light },
    { media: "(prefers-color-scheme: dark)", color: themeColor.dark },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${interTight.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable} ${kalam.variable}`}>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider delayDuration={400}>
            <WorkspaceProvider>{children}</WorkspaceProvider>
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
