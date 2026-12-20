import { describe, expect, it, vi } from "vitest";
import type { Fate } from "../../src/fate/cast";
import { type Phase, powerOf, Ritual } from "../../src/ritual/ritual";
import type { Stage } from "../../src/stage/stage";

function setup(cast: () => Promise<Fate> = async () => ({ bit: 1, witnessed: true })) {
  const stage = {
    rest: vi.fn(),
    gather: vi.fn(),
    toss: vi.fn(async () => {}),
    fall: vi.fn(() => ({ impact: Promise.resolve(), still: Promise.resolve() })),
    aim: vi.fn(),
  } satisfies Stage;
  const phases: Phase[] = [];
  const ritual = new Ritual({ stage, cast, witnesses: [{ onPhase: (p) => phases.push(p) }] });
  return { stage, phases, ritual };
}

describe("Ritual", () => {
  it("走完整个仪式，并可以再来一次", async () => {
    const { ritual, phases } = setup();
    ritual.press();
    await ritual.release();
    expect(phases).toEqual(["gather", "aloft", "fall", "reveal"]);
    expect(ritual.press()).toBe(true);
  });

  it("硬币在空中时不受干扰，且结果产生之前不会落下", async () => {
    let decide: (f: Fate) => void = () => {};
    const { ritual, stage } = setup(() => new Promise((r) => (decide = r)));
    ritual.press();
    const done = ritual.release();
    expect(ritual.press()).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(stage.fall).not.toHaveBeenCalled();
    decide({ bit: 0, witnessed: true });
    await done;
    expect(stage.fall).toHaveBeenCalledWith({ bit: 0, witnessed: true });
  });

  it("手势被打断时不抛", async () => {
    const { ritual, stage } = setup();
    ritual.press();
    ritual.cancel();
    await ritual.release();
    expect(stage.toss).not.toHaveBeenCalled();
    expect(ritual.phase).toBe("rest");
  });

  it("蓄力单调递增且有上限", () => {
    expect(powerOf(0)).toBe(0);
    expect(powerOf(500)).toBeLessThan(powerOf(2000));
    expect(powerOf(1e6)).toBeLessThanOrEqual(1);
  });
});
