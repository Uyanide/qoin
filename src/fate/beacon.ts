/**
 * drand「League of Entropy」公共随机信标。
 *
 * 一组互相独立的机构每 3 秒用门限签名共同产生一个随机数：在那一刻之前，
 * 包括参与者在内，没有人能知道它。我们总是选用松手之后才诞生的那一轮，
 * 所以硬币悬在空中时，结果确实还不存在。
 */
export const QUICKNET = {
  chain: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  genesis: 1692803367,
  period: 3,
} as const;

const RELAYS = ["https://api.drand.sh", "https://api2.drand.sh", "https://drand.cloudflare.com"];

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** 某一时刻最新的、已经诞生的轮次。 */
export function roundAt(ms: number): number {
  return Math.floor((ms / 1000 - QUICKNET.genesis) / QUICKNET.period) + 1;
}

/** 某一轮诞生的时刻（信标时间，毫秒）。 */
export function birthOf(round: number): number {
  return (QUICKNET.genesis + (round - 1) * QUICKNET.period) * 1000;
}

/** 本地时钟相对信标快了多少轮。CDN 缓存会带来一两轮的延迟，不算偏差。 */
export function clockSkew(now: number, observedRound: number): number {
  const skew = roundAt(now) - observedRound;
  return Math.abs(skew) <= 2 ? 0 : skew;
}

/** 至少一秒之后才会诞生的第一个轮次。 */
export function unbornRound(now: number, skew: number): number {
  return roundAt(now + 1000) + 1 - skew;
}

const pulseUrl = (relay: string, round: number | "latest") =>
  `${relay}/${QUICKNET.chain}/public/${round}`;

function parsePulse(body: unknown): { round: number; randomness: Uint8Array } {
  const { round, randomness } = body as { round?: unknown; randomness?: unknown };
  if (typeof round !== "number" || typeof randomness !== "string") throw new Error("bad pulse");
  if (!/^[0-9a-f]{64}$/.test(randomness)) throw new Error("bad randomness");
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = Number.parseInt(randomness.slice(i * 2, i * 2 + 2), 16);
  return { round, randomness: bytes };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });

export interface AwaitOptions {
  signal: AbortSignal;
  relays?: readonly string[];
  fetch?: Fetch;
  retryMs?: number;
  /** 距离诞生还有多久；在那之前不去打扰中继。 */
  dueInMs?: number;
}

/** 等待指定轮次诞生。多个中继竞速，谁先送达用谁的。 */
export async function awaitRound(round: number, options: AwaitOptions): Promise<Uint8Array> {
  const { relays = RELAYS, retryMs = 400, dueInMs = 0 } = options;
  const request: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
  // 等价于 AbortSignal.any，但兼容更老的浏览器
  const race = new AbortController();
  const { signal } = race;
  const abort = () => race.abort(options.signal.reason);
  if (options.signal.aborted) abort();
  else options.signal.addEventListener("abort", abort, { once: true });

  const listen = async (relay: string) => {
    for (;;) {
      signal.throwIfAborted();
      try {
        // 尚未诞生时，有的中继会挂住连接，有的返回错误，稍后重试即可
        const response = await request(pulseUrl(relay, round), { signal });
        if (response.ok) {
          const pulse = parsePulse(await response.json());
          if (pulse.round === round) return pulse.randomness;
        }
      } catch {
        signal.throwIfAborted();
      }
      await sleep(retryMs, signal);
    }
  };

  try {
    await sleep(dueInMs, signal);
    return await Promise.any(relays.map(listen));
  } finally {
    options.signal.removeEventListener("abort", abort);
    race.abort();
  }
}

/** 面向仪式的信标：记住时钟偏差，按需给出下一个尚未诞生的随机数。 */
export class Beacon {
  #skew = 0;

  /** 对时，顺便预热连接。失败无妨。 */
  async calibrate(): Promise<void> {
    try {
      const response = await Promise.any(
        RELAYS.map(async (relay) => {
          const r = await fetch(pulseUrl(relay, "latest"), { signal: AbortSignal.timeout(4000) });
          if (!r.ok) throw new Error(String(r.status));
          return r;
        }),
      );
      this.#skew = clockSkew(Date.now(), parsePulse(await response.json()).round);
    } catch {
      // 离线：cast 会自行退回本地熵
    }
  }

  next(signal: AbortSignal): Promise<Uint8Array> {
    if (navigator.onLine === false) return Promise.reject(new Error("offline"));
    const now = Date.now();
    const round = unbornRound(now, this.#skew);
    const dueInMs = birthOf(round + this.#skew) - now;
    return awaitRound(round, { signal, dueInMs });
  }
}
