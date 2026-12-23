import { sha256 } from "@noble/hashes/sha2.js";

export type Bit = 0 | 1;

export interface Fate {
  bit: Bit;
  /** 是否有公共信标参与。离线时为 false，此时只依赖本地熵。 */
  witnessed: boolean;
}

/**
 * 把若干熵源蒸馏成一个 bit。
 *
 * 用哈希混合而不是挑一个来用：只要其中任何一个来源不可预测，结果就不可预测，
 * 所以多加来源只会更好，不会更糟。每段带长度前缀，来源之间的边界不会混淆。
 */
export function distill(sources: readonly Uint8Array[]): Bit {
  const hash = sha256.create();
  for (const source of sources) {
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, source.length);
    hash.update(length).update(source);
  }
  return ((hash.digest()[0] ?? 0) & 1) as Bit;
}

export interface CastOptions {
  tremor: Uint8Array;
  beacon: (signal: AbortSignal) => Promise<Uint8Array>;
  /** 最多愿意让硬币悬多久。信标自己通常更早放弃，这是最后的保险。 */
  patienceMs?: number;
}

export async function castFate({ tremor, beacon, patienceMs = 5500 }: CastOptions): Promise<Fate> {
  // 先封存本地熵，再去等信标：两边都无法根据对方调整自己
  const local = crypto.getRandomValues(new Uint8Array(32));
  const pulse = await witness(beacon, patienceMs);
  return {
    bit: distill([local, tremor, pulse ?? new Uint8Array()]),
    witnessed: pulse !== null,
  };
}

async function witness(
  beacon: CastOptions["beacon"],
  patienceMs: number,
): Promise<Uint8Array | null> {
  const control = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), patienceMs);
  });
  try {
    return await Promise.race([beacon(control.signal), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    control.abort();
  }
}
