import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Sans_Condensed } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Rail } from "@/components/Rail";
import { Footer } from "@/components/Shell";
import "./globals.css";

// next/font downloads the fonts at build time and serves them from this app:
// the browser never contacts Google.
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  variable: "--font-plex-sans", // variable font: weights 100–700 in one file
});

const plexCondensed = IBM_Plex_Sans_Condensed({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-plex-condensed",
  preload: false, // first used in step 9 (tickers, sector names); preload it then
});

export const metadata: Metadata = {
  title: { default: "Green Bull", template: "%s · Green Bull" },
  description:
    "A personal markets workstation. Paper trading, not investment advice.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plexSans.variable} ${plexCondensed.variable}`}
    >
      <body className="bg-page font-sans text-base text-ink antialiased">
        <div className="flex min-h-dvh">
          <Rail />
          <Providers>
            <div className="flex min-w-0 flex-1 flex-col">
              {children}
              <Footer />
            </div>
          </Providers>
        </div>
      </body>
    </html>
  );
}
