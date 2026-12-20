import { describe, expect, it } from "vitest";
import {
  faceUp,
  HALF_THICKNESS,
  landingAngle,
  SETTLE,
  uprightYaw,
  wobble,
  wobbleBeats,
} from "../../src/stage/gl/motion";

describe("硬币运动学", () => {
  it("无论从什么角度开始坠落，落定后朝上的一定是结果那一面", () => {
    for (const bit of [0, 1] as const) {
      for (let from = -20; from < 20; from += 0.37) {
        const end = landingAngle(from, bit, 2);
        expect(end).toBeGreaterThanOrEqual(from + 4 * Math.PI);
        expect(end).toBeLessThanOrEqual(from + 6 * Math.PI);
        // 触地倾角由 wobble 收掉，剩下的就是朝上的面
        expect(Math.cos(end + wobble(0).tilt)).toBeCloseTo(Math.cos(faceUp(bit)), 6);
      }
    }
  });

  it("「一」总是竖直的", () => {
    for (let a = -9; a < 9; a += 0.31) {
      expect(Math.abs(Math.sin(uprightYaw(a)))).toBeLessThan(1e-9);
      expect(Math.abs(uprightYaw(a) - a)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
    }
  });

  it("最终平躺在水面，从不陷入水下", () => {
    expect(wobble(SETTLE).tilt).toBe(0);
    expect(wobble(SETTLE).height).toBeCloseTo(HALF_THICKNESS, 6);
    for (let t = 0; t <= SETTLE; t += 0.01) {
      const { tilt, height } = wobble(t);
      expect(height).toBeGreaterThanOrEqual(
        HALF_THICKNESS * Math.cos(tilt) + Math.sin(tilt) - 1e-9,
      );
    }
  });

  it("敲击声越来越密", () => {
    const beats = wobbleBeats();
    const gaps = beats.slice(1).map((b, i) => b - (beats[i] ?? 0));
    expect(gaps.length).toBeGreaterThan(5);
    expect(gaps.at(-1)).toBeLessThan((gaps[0] ?? 0) / 2);
  });
});
