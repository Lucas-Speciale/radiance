import { describe, expect, it } from "vitest";
import { normalizeAngle, shortestAngleDelta } from "../lib/radiance";

describe("normalizeAngle", () => {
  it("wraps turns into the signed principal range", () => {
    expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(normalizeAngle(-Math.PI * 3)).toBeCloseTo(-Math.PI);
  });
});

describe("shortestAngleDelta", () => {
  it("crosses the antimeridian by the shortest route", () => {
    const from = (170 * Math.PI) / 180;
    const to = (-170 * Math.PI) / 180;

    expect(shortestAngleDelta(from, to)).toBeCloseTo((20 * Math.PI) / 180);
  });
});
