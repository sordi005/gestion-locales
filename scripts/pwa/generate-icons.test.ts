import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { ICONS } from "./generate-icons";

// Los PNG se commitean (el build no los genera): se verifica que estén y que
// midan lo que dice el manifest. El encabezado PNG trae el ancho y el alto en los
// bytes 16-23 y el tipo de color en el 25.

async function header(file: string) {
  const bytes = await readFile(`public/icons/${file}`);
  return {
    signature: bytes.subarray(1, 4).toString("ascii"),
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe("íconos de la app", () => {
  it("genera los cuatro tamaños del diseño", () => {
    expect(ICONS.map((icon) => [icon.file, icon.size])).toEqual([
      ["icon-192.png", 192],
      ["icon-512.png", 512],
      ["icon-maskable-512.png", 512],
      ["apple-touch-icon.png", 180],
    ]);
  });

  it.each(ICONS)("$file está commiteado y mide $size px", async (icon) => {
    expect(await header(icon.file)).toEqual({
      signature: "PNG",
      width: icon.size,
      height: icon.size,
    });
  });

  it("parte del símbolo de la marca, sin redibujarlo", async () => {
    const svg = await readFile("public/icons/icon.svg", "utf8");

    expect(svg).toContain('viewBox="0 0 48 48"');
    expect(svg).toContain("#2f6b45");
  });
});
