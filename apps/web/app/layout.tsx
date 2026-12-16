import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tallinna elukeskkonna avastuskaart — home-finder",
  description: "Leia peidetud pärlid — objektiivne baas + sinu eelistused.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="et">
      <body>{children}</body>
    </html>
  );
}
