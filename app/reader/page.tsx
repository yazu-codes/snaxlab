import type { Metadata, Viewport } from "next";
import { dictionaries } from "@/lib/i18n";
import { ReaderApp } from "./ReaderApp";

export const metadata: Metadata = {
  title: "SNAX Lab · Reader",
  manifest: "/reader.webmanifest",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "SNAX Reader" },
};

export const viewport: Viewport = {
  themeColor: "#1f1a17",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

/** Counter card reader for Android (Chrome Web NFC). Paired via Settings → NFC readers. */
export default function ReaderPage() {
  return <ReaderApp dicts={dictionaries} />;
}
