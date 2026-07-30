import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Recall Meeting Copilot",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/*
        `overflow-x-hidden` is a backstop, not the mechanism: wide content owns
        its own `overflow-x-auto` (and long ids truncate), so this only catches
        a future regression before it becomes a horizontally-scrolling page.
      */}
      <body className="min-h-full overflow-x-hidden bg-bg text-ink">
        <div className="mx-auto max-w-6xl px-4 py-5">
          {/*
            The masthead is instrument chrome: a hairline rule, a small mark,
            and nothing competing with the meeting data below it.
          */}
          <header className="mb-5 flex items-baseline gap-2 border-b border-edge pb-3">
            <Link
              href="/"
              className="rounded-[3px] text-sm font-semibold tracking-tight text-ink"
            >
              Recall Meeting Copilot
            </Link>
            <span
              aria-hidden="true"
              className="font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase"
            >
              signal
            </span>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
