import { describe, expect, it, vi } from "vitest";
import {
  awaitRound,
  birthOf,
  clockSkew,
  QUICKNET,
  roundAt,
  unbornRound,
} from "../../src/fate/beacon";

const hex = "ab".repeat(32);
const ok = (round: number, randomness = hex) => Response.json({ round, randomness });
const t = birthOf;

describe("轮次计算", () => {
  it("与 drand 线上观测值一致", () => {
    expect(roundAt(QUICKNET.genesis * 1000)).toBe(1);
    expect(roundAt(t(34990130))).toBe(34990130);
    expect(roundAt(t(34990130) + 2999)).toBe(34990130);
  });

  it("选中的轮次在松手之后至少一秒才诞生，且不会等太久", () => {
    for (let ms = 0; ms < 3000; ms += 50) {
      const now = t(1000) + ms;
      const wait = t(unbornRound(now, 0)) - now;
      expect(wait).toBeGreaterThanOrEqual(1000);
      expect(wait).toBeLessThanOrEqual(4000);
    }
  });

  it("设备时钟不准时按信标校正，正常缓存延迟则忽略", () => {
    expect(clockSkew(t(1000), 999)).toBe(0);
    const fast = clockSkew(t(1200), 1000);
    expect(fast).toBe(200);
    expect(unbornRound(t(1200), fast)).toBe(1001);
  });
});

describe("awaitRound", () => {
  const signal = () => AbortSignal.timeout(2000);

  it("任一中继成功即可", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith("https://a")) throw new TypeError("down");
      return ok(7);
    });
    const bytes = await awaitRound(7, {
      relays: ["https://a", "https://b"],
      fetch,
      signal: signal(),
    });
    expect(bytes).toEqual(new Uint8Array(32).fill(0xab));
  });

  it("尚未诞生时会继续等", async () => {
    let n = 0;
    const fetch = async () => (++n < 3 ? new Response("", { status: 404 }) : ok(7));
    await awaitRound(7, { relays: ["https://a"], fetch, signal: signal(), retryMs: 1 });
    expect(n).toBe(3);
  });

  it("诞生之前不去打扰中继", async () => {
    const fetch = vi.fn(async () => ok(7));
    const start = performance.now();
    await awaitRound(7, { relays: ["https://a"], fetch, signal: signal(), dueInMs: 60 });
    expect(performance.now() - start).toBeGreaterThan(50);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("拒绝错误轮次与畸形数据，直到被中止", async () => {
    for (const bad of [ok(6), ok(7, "zz".repeat(32)), ok(7, "ab"), new Response("<html>")]) {
      const p = awaitRound(7, {
        relays: ["https://a"],
        fetch: async () => bad.clone(),
        signal: AbortSignal.timeout(30),
        retryMs: 1,
      });
      await expect(p).rejects.toBeDefined();
    }
  });
});
