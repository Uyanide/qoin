import { describe, expect, it } from "vitest";
import { castFate, distill } from "../../src/fate/cast";
import { Tremor } from "../../src/fate/tremor";

const b = (...n: number[]) => Uint8Array.from(n);

describe("distill", () => {
  it("确定性：相同输入得到相同的 bit", () => {
    expect(distill([b(1), b(2)])).toBe(distill([b(1), b(2)]));
  });

  it("任一来源单独变化都能左右结果", () => {
    for (let source = 0; source < 3; source++) {
      const seen = new Set<number>();
      for (let i = 0; i < 64; i++) {
        seen.add(distill([0, 1, 2].map((s) => b(s === source ? i : 0))));
      }
      expect(seen).toEqual(new Set([0, 1]));
    }
  });

  it("来源之间的边界不会混淆", () => {
    let differs = false;
    for (let i = 0; i < 64; i++) differs ||= distill([b(i, 1), b()]) !== distill([b(i), b(1)]);
    expect(differs).toBe(true);
  });
});

describe("castFate", () => {
  const tremor = b(1, 2, 3);

  it("信标到达后才有结果", async () => {
    let deliver: (v: Uint8Array) => void = () => {};
    const beacon = () => new Promise<Uint8Array>((r) => (deliver = r));
    let done = false;
    const fate = castFate({ tremor, beacon }).then((f) => {
      done = true;
      return f;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    deliver(new Uint8Array(32));
    expect((await fate).witnessed).toBe(true);
  });

  it("离线或超时时退回本地熵，仍能落地", async () => {
    const offline = await castFate({ tremor, beacon: () => Promise.reject(new Error("offline")) });
    expect(offline.witnessed).toBe(false);
    expect([0, 1]).toContain(offline.bit);

    const hung = await castFate({ tremor, beacon: () => new Promise(() => {}), patienceMs: 20 });
    expect(hung.witnessed).toBe(false);
  });

  it("公平：即使信标与手势固定不变，0 和 1 仍各占一半", async () => {
    const n = 20_000;
    const fixed = new Uint8Array(32);
    const all = await Promise.all(
      Array.from({ length: n }, () => castFate({ tremor, beacon: async () => fixed })),
    );
    const ones = all.reduce((s, f) => s + f.bit, 0);
    // 5σ，误报概率约 6e-7
    expect(Math.abs(ones - n / 2)).toBeLessThan(5 * Math.sqrt(n / 4));
  });
});

describe("Tremor", () => {
  it("不同的手势得到不同的指纹，取走后清零", () => {
    const a = new Tremor();
    const empty = a.drain();
    a.feel(1, 2, 0.5, 10);
    const one = a.drain();
    expect(one).not.toEqual(empty);
    expect(a.drain()).toEqual(empty);
    a.feel(1, 2, 0.5, 10.1);
    expect(a.drain()).not.toEqual(one);
  });
});
