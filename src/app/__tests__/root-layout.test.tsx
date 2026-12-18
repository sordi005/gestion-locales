import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import RootLayout, { metadata, viewport } from "@/app/layout";
import { BRAND_COLORS, PRODUCT_NAME } from "@/shared/lib/brand";

// Spec app-shell "Contenido principal y salto en cada marco": el layout raíz
// conserva "Saltar al contenido" pero NO envuelve todo en un <main>: cada marco
// dibuja el suyo (`<main id="contenido">`), así la navegación del marco queda
// fuera del contenido principal. Se simula solo la carga de la fuente.

vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "font-sans-test" }),
  Geist_Mono: () => ({ variable: "font-mono-test" }),
}));

function renderLayout(children: React.ReactNode = <p>contenido de prueba</p>) {
  // `RootLayout` pide `LayoutProps<"/">` (tipo generado por Next): solo usa `children`.
  const props = { children } as Parameters<typeof RootLayout>[0];
  return renderToStaticMarkup(<RootLayout {...props} />);
}

describe("layout raíz", () => {
  it("no dibuja ningún <main>: lo dibuja cada marco", () => {
    const html = renderLayout();

    expect(html).not.toMatch(/<main[\s>]/);
  });

  it('conserva el enlace "Saltar al contenido" hacia #contenido, antes del contenido', () => {
    const html = renderLayout();

    const skipLink = html.match(/<a [^>]*href="#contenido"[^>]*>([^<]*)<\/a>/);
    expect(skipLink?.[1]).toBe("Saltar al contenido");
    expect(html.indexOf("Saltar al contenido")).toBeLessThan(
      html.indexOf("contenido de prueba"),
    );
  });

  it("deja pasar el contenido tal cual, con el idioma en castellano", () => {
    const html = renderLayout(<section id="x">hola</section>);

    expect(html).toContain('<section id="x">hola</section>');
    expect(html).toMatch(/<html[^>]* lang="es"/);
  });
});

describe("layout raíz — datos para instalar la app", () => {
  it("declara el ícono de iPhone, el nombre bajo el ícono y los favicon claro y oscuro", () => {
    expect(metadata.icons).toEqual({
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
    });
    expect(metadata.appleWebApp).toEqual({ title: PRODUCT_NAME });
  });

  it("declara el color del tema", () => {
    expect(viewport.themeColor).toBe(BRAND_COLORS.theme);
  });
});
