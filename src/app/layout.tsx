import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { LogoutCleanups } from "@/app/logout-cleanups";
import { ServiceWorkerRegistrar } from "@/features/pwa";
import { BRAND_COLORS, PRODUCT_NAME } from "@/shared/lib/brand";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: "Ventas, stock y caja para kioscos y almacenes.",
  // Archivos fijos en `public/icons/`: el `proxy` los deja pasar sin sesión.
  icons: {
    icon: [
      {
        url: "/icons/icon.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/icons/icon-dark.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: dark)",
      },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  // El nombre que iPhone pone debajo del ícono, aunque la página tenga otro título.
  appleWebApp: { title: PRODUCT_NAME },
};

export const viewport: Viewport = {
  themeColor: BRAND_COLORS.theme,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <LogoutCleanups />
        <ServiceWorkerRegistrar />
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-foreground focus:ring-2 focus:ring-ring"
        >
          Saltar al contenido
        </a>
        {/* Sin <main> acá: cada marco dibuja el suyo (`<main id="contenido">`), así su menú queda fuera del contenido principal. */}
        {children}
      </body>
    </html>
  );
}
