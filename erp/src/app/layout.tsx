import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist_Mono, Poppins } from "next/font/google";
import "./globals.css";
import "./horizon.css";
import Shell from "@/components/Shell";

const ui = Poppins({ subsets: ["latin"], variable: "--font-ui", weight: ["400", "500", "600", "700", "800"], display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Nova — la gestion de votre entreprise", template: "%s · Nova" },
  description:
    "Nova : l'ERP moderne des petites entreprises. Ventes, achats, stock, production, finance, RH et projets reliés entre eux, avec une assistante IA qui lit vos fichiers et remplit vos documents.",
  applicationName: "Nova",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#7c3aed", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${ui.variable} ${mono.variable}`} data-theme="horizon">
      <body>
        <Suspense fallback={null}>
          <Shell>{children}</Shell>
        </Suspense>
      </body>
    </html>
  );
}
