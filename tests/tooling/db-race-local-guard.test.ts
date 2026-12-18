import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOCAL_DB_URL,
  assertLocalDatabaseUrl,
  localDatabaseUrl,
} from "../db/local-guard";

// Guardia del arnés de carreras (C-17, D10): las pruebas de tests/db/ confirman
// datos de verdad y los borran como superusuario, así que nunca pueden apuntar a
// una base que no sea la local. Corre en `pnpm test`, sin Docker.
describe("assertLocalDatabaseUrl", () => {
  it.each([
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    "postgresql://supabase_admin:postgres@localhost:54322/postgres",
    "postgres://postgres:postgres@LOCALHOST:54322/postgres",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres?sslmode=disable",
  ])("acepta la base local %s", (url) => {
    expect(() => assertLocalDatabaseUrl(url)).not.toThrow();
  });

  it.each([
    "postgresql://postgres:secreto@db.abcdefgh.supabase.co:5432/postgres",
    "postgresql://postgres:secreto@aws-0-sa-east-1.pooler.supabase.com:6543/postgres",
    "postgresql://postgres:secreto@10.0.0.5:5432/postgres",
    "postgresql://postgres:secreto@127.0.0.1.evil.example:5432/postgres",
  ])("rechaza una base remota antes de conectarse: %s", (url) => {
    expect(() => assertLocalDatabaseUrl(url)).toThrow(
      /solo corre contra la base local/,
    );
  });

  // El puerto de `[db]` en supabase/config.toml: otro puerto local puede ser un
  // túnel a staging o a producción.
  it.each([
    "postgresql://postgres:postgres@127.0.0.1:5432/postgres",
    "postgresql://postgres:postgres@localhost:6543/postgres",
    "postgresql://postgres:postgres@localhost/postgres",
  ])("rechaza un puerto local que no es el de Supabase: %s", (url) => {
    expect(() => assertLocalDatabaseUrl(url)).toThrow(
      /solo corre contra la base local/,
    );
  });

  // `pg` deja que `?host=` o `?hostaddr=` pisen el host de la dirección.
  it.each([
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres?host=db.remota.example",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres?sslmode=disable&HOST=db.remota.example",
    "postgresql://postgres:postgres@localhost:54322/postgres?hostaddr=10.0.0.5",
    "postgresql://postgres:postgres@localhost:54322/postgres?host=",
  ])("rechaza una query que cambia el host: %s", (url) => {
    expect(() => assertLocalDatabaseUrl(url)).toThrow(
      /solo corre contra la base local/,
    );
  });

  it("rechaza una dirección mal formada", () => {
    expect(() => assertLocalDatabaseUrl("no es una url")).toThrow(
      /solo corre contra la base local/,
    );
  });

  it("el mensaje no repite la dirección (puede traer una contraseña)", () => {
    expect(() =>
      assertLocalDatabaseUrl(
        "postgresql://postgres:secreto@db.remota.example:5432/postgres",
      ),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining("secreto"),
      }),
    );
  });
});

describe("localDatabaseUrl", () => {
  it("por defecto usa el Supabase local de config.toml", () => {
    expect(localDatabaseUrl({})).toBe(DEFAULT_LOCAL_DB_URL);
    expect(DEFAULT_LOCAL_DB_URL).toBe(
      "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    );
  });

  it("acepta RACE_DB_URL si es local", () => {
    expect(
      localDatabaseUrl({
        RACE_DB_URL: "postgresql://postgres:postgres@localhost:54322/postgres",
      }),
    ).toBe("postgresql://postgres:postgres@localhost:54322/postgres");
  });

  it("falla si RACE_DB_URL usa otro puerto", () => {
    expect(() =>
      localDatabaseUrl({
        RACE_DB_URL: "postgresql://postgres:postgres@localhost:6000/postgres",
      }),
    ).toThrow(/solo corre contra la base local/);
  });

  it("falla si RACE_DB_URL apunta afuera", () => {
    expect(() =>
      localDatabaseUrl({
        RACE_DB_URL: "postgresql://u:p@db.remota.example:5432/postgres",
      }),
    ).toThrow(/solo corre contra la base local/);
  });
});
