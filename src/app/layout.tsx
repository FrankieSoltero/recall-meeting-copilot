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

        `h-dvh flex flex-col` turns the shell into the single source of truth
        for how much vertical room a page gets: the header below is a
        fixed-size row and everything else (the page's own `<main>`) is the
        flex-1/min-h-0 remainder. A page that wants to pin itself to the
        viewport sizes its `<main>` off THAT remainder (`h-full`/`flex-1`,
        never a hardcoded pixel offset), so a taller header or an extra nav
        line changes the remainder automatically instead of silently breaking
        a magic-number calc elsewhere.
      */}
      <body className="flex h-dvh flex-col overflow-x-hidden bg-bg text-ink">
        <div className="mx-auto flex min-h-0 max-w-6xl flex-1 flex-col px-4 py-5">
          {/*
            The masthead is instrument chrome: a hairline rule, a small mark,
            and nothing competing with the meeting data below it. `shrink-0`
            keeps it a fixed-size row so `<main>` below can claim the rest.
          */}
          <header className="mb-5 flex shrink-0 items-baseline gap-2 border-b border-edge pb-3">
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
