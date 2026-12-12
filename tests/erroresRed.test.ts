import { describe, expect, it } from "vitest";
import { esErrorDeRed } from "../src/logs/erroresRed.js";

describe("esErrorDeRed", () => {
  it("reconoce el corte de una descarga por su causa", () => {
    const causa = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });

    expect(esErrorDeRed(new TypeError("terminated", { cause: causa }))).toBe(true);
    expect(esErrorDeRed(causa)).toBe(true);
  });

  it("no oculta errores que no son de red", () => {
    expect(esErrorDeRed(new TypeError("x is not a function"))).toBe(false);
    expect(esErrorDeRed(undefined)).toBe(false);
    expect(esErrorDeRed("ECONNRESET")).toBe(false);
  });
});
