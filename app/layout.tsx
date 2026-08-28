import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://radiance.lucasspeciale.com"),
  title: "Radiance — The night has another geography",
  description: "Explore Earth's 2025 urban radiance across the globe and constellation.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  openGraph: {
    title: "Radiance — The night has another geography",
    description: "Explore Earth's 2025 urban radiance across the globe and constellation.",
    type: "website",
    images: [{ url: "/radiance-share.svg", width: 1200, height: 630, alt: "Radiance — Earth's nighttime light" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Radiance — The night has another geography",
    description: "Explore Earth's 2025 urban radiance across the globe and constellation.",
    images: ["/radiance-share.svg"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
