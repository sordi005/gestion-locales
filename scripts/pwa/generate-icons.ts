// `pnpm icons`: genera los PNG de `public/icons/` a partir de `icon.svg` (el
// símbolo de la marca, copia de `cepa-hq/marca/vendi/simbolo.svg`) con
// `ImageResponse` de `next/og`, que ya viene con Next. Los PNG se commitean: el
// build no los genera. Al cambiar el dibujo, subir también la versión de la
// caché en `public/sw.js` (`/icons/` se responde primero desde la caché).

import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { ImageResponse } from "next/og";
import { createElement } from "react";

import { BRAND_COLORS } from "../../src/shared/lib/brand";

// La guía de la marca pide alrededor un margen del alto de la tapa de la caja
// (21 unidades). El símbolo mide 40×43 dentro de un viewBox de 48: con un lienzo
// de 85 unidades queda el margen pedido, y entra de sobra en la zona segura del
// "maskable" de Android (círculo central del 80 %).
const VIEWBOX = 48;
const CANVAS_UNITS = 85;

export const ICONS = [
  { file: "icon-192.png", size: 192, rounded: true },
  { file: "icon-512.png", size: 512, rounded: true },
  // Fondo lleno: Android recorta el "maskable" e iOS no admite transparencia.
  { file: "icon-maskable-512.png", size: 512, rounded: false },
  { file: "apple-touch-icon.png", size: 180, rounded: false },
] as const;

async function main(): Promise<void> {
  const svg = await readFile("public/icons/icon.svg");
  const src = `data:image/svg+xml;base64,${svg.toString("base64")}`;

  for (const { file, size, rounded } of ICONS) {
    const symbol = Math.round((size * VIEWBOX) / CANVAS_UNITS);
    const tile = createElement(
      "div",
      {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: BRAND_COLORS.background,
          borderRadius: rounded ? size * 0.18 : 0,
        },
      },
      createElement("img", { src, width: symbol, height: symbol, alt: "" }),
    );
    const image = new ImageResponse(tile, { width: size, height: size });
    await writeFile(
      `public/icons/${file}`,
      Buffer.from(await image.arrayBuffer()),
    );
  }
}

// Solo al ejecutarlo como script: el test importa `ICONS` sin generar nada.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
