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

/** 对时超过这么久就视为网络不佳。比硬币升空的时间短，所以放弃时不会多悬一刻。 */
const PROBE_MS = 1500;
/** 诞生之后最多再等这么久。实测中继通常在 0.7 秒内送达。 */
const GRACE_MS = 1200;

/**
 * 面向仪式的信标：记住时钟偏差，按需给出下一个尚未诞生的随机数。
 *
 * navigator.onLine 只知道有没有网卡，所以以最近一次对时的成败判断网络是否可用。
 */
export class Beacon {
  readonly #fetch: Fetch;
  #skew = 0;
  #contact: Promise<boolean> | null = null;

  constructor(request: Fetch = (url, init) => fetch(url, init)) {
    this.#fetch = request;
  }

  /** 对时，顺便预热连接、探明网络。失败无妨。 */
  async calibrate(): Promise<void> {
    this.#contact = this.#probe();
    await this.#contact;
  }

  async #probe(): Promise<boolean> {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), PROBE_MS);
    try {
      const observed = await Promise.any(
        RELAYS.map(async (relay) => {
          const r = await this.#fetch(pulseUrl(relay, "latest"), { signal: control.signal });
          if (!r.ok) throw new Error(String(r.status));
          return parsePulse(await r.json()).round;
        }),
      );
      this.#skew = clockSkew(Date.now(), observed);
      return true;
    } catch {
      return false; // cast 会自行退回本地熵
    } finally {
      clearTimeout(timer);
      control.abort();
    }
  }

  async next(signal: AbortSignal): Promise<Uint8Array> {
    if (navigator.onLine === false) throw new Error("offline");
    // 轮次以松手的时刻为准，等对时花掉的时间不会把它推后
    const released = Date.now();
    this.#contact ??= this.#probe();
    if (!(await this.#contact)) throw new Error("unreachable");

    const round = unbornRound(released, this.#skew);
    const dueInMs = Math.max(0, birthOf(round + this.#skew) - Date.now());
    const patience = new AbortController();
    const abort = () => patience.abort(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => patience.abort(new Error("late")), dueInMs + GRACE_MS);
    try {
      return await awaitRound(round, { signal: patience.signal, dueInMs, fetch: this.#fetch });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
}
