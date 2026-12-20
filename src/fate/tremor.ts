import { sha256 } from "@noble/hashes/sha2.js";

/**
 * 手的微颤。按住期间每一个指针采样的位置、压力与时刻都被卷进哈希，
 * 没有谁能两次以同样的方式握住一枚硬币。
 */
export class Tremor {
  #hash = sha256.create();

  feel(x: number, y: number, pressure: number, time: number): void {
    this.#hash.update(new Uint8Array(Float64Array.of(x, y, pressure, time).buffer));
  }

  /** 取走目前的指纹，并重新开始。 */
  drain(): Uint8Array {
    const digest = this.#hash.digest();
    this.#hash = sha256.create();
    return digest;
  }
}
