import { afterEach, describe, expect, it, vi } from "vitest";
import {
  awaitRound,
  Beacon,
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

describe("Beacon 的耐心", () => {
  afterEach(() => vi.useRealTimers());

  /** 松手后多久放弃；一直不放弃则为 Infinity。 */
  async function givesUpAfter(beacon: Beacon): Promise<number> {
    const start = Date.now();
    let end = Number.POSITIVE_INFINITY;
    beacon.next(new AbortController().signal).catch(() => {
      end = Date.now() - start;
    });
    await vi.advanceTimersByTimeAsync(20_000);
    return end;
  }
  const hang = (_: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  const latest = () => ok(roundAt(Date.now()));

  it("断网（而系统自称在线）时立刻放弃", async () => {
    vi.useFakeTimers({ now: t(1000) });
    const beacon = new Beacon(() => Promise.reject(new TypeError("down")));
    void beacon.calibrate();
    expect(await givesUpAfter(beacon)).toBeLessThan(50);
  });

  it("网络挂起时，在硬币升到顶之前就放弃", async () => {
    vi.useFakeTimers({ now: t(1000) });
    const beacon = new Beacon(hang);
    void beacon.calibrate();
    expect(await givesUpAfter(beacon)).toBeLessThanOrEqual(1500);
  });

  it("对时之后才断网：诞生后只多等片刻", async () => {
    vi.useFakeTimers({ now: t(1000) });
    const beacon = new Beacon((url, init) =>
      url.endsWith("latest") ? Promise.resolve(latest()) : hang(url, init),
    );
    await beacon.calibrate();
    const due = t(unbornRound(Date.now(), 0)) - Date.now();
    const waited = await givesUpAfter(beacon);
    expect(waited).toBeGreaterThan(due);
    expect(waited).toBeLessThanOrEqual(due + 1300);
  });

  it("松手时对时还没回来：等它，并用上校正后的轮次", async () => {
    vi.useFakeTimers({ now: t(1200) });
    const asked: string[] = [];
    const beacon = new Beacon(async (url) => {
      asked.push(url);
      if (!url.endsWith("latest")) return ok(Number(url.split("/").at(-1)));
      await new Promise((r) => setTimeout(r, 300));
      return ok(1000);
    });
    void beacon.calibrate();
    const pulse = beacon.next(new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pulse).toHaveLength(32);
    expect(asked.at(-1)).toMatch(/\/1001$/);
  });
});
