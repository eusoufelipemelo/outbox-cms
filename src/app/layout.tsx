import type { Metadata, Viewport } from "next";
import { Archivo, Source_Serif_4, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { THEME_SCRIPT } from "@/components/shell/theme-toggle";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const sourceSerif = Source_Serif_4({ subsets: ["latin"], variable: "--font-source-serif", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: { default: "OutBox CMS", template: "%s · OutBox CMS" },
  description: "Crie artigos uma vez e publique no blog de cada cliente.",
  robots: { index: false, follow: false },
  applicationName: "OutBox CMS",
  // na tela inicial do iPhone abre como app, sem a barra do Safari
  appleWebApp: { capable: true, title: "OutBox", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${archivo.variable} ${sourceSerif.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-paper text-text">
        {children}
        <Toaster
          position="top-center"
          offset={16}
          mobileOffset={{ top: "calc(env(safe-area-inset-top) + 8px)", left: 12, right: 12 }}
          toastOptions={{
            className: "glass",
            style: {
              fontFamily: "-apple-system, BlinkMacSystemFont, var(--font-sans)",
              borderRadius: 20,
              border: "none",
              background: "var(--glass-fill)",
              color: "var(--color-text)",
            },
          }}
        />
      </body>
    </html>
  );
}
