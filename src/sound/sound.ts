import type { Bit } from "../fate/cast";
import type { Phase, Witness } from "../ritual/ritual";

/** 圆形金属片的非谐分音，硬币之所以听起来像硬币。 */
const METAL = [1, 1.73, 2.33, 3.91, 4.11, 6.3] as const;
/** 颂钵的分音，低而长。 */
const BOWL = [1, 2.71, 5.15, 8.2] as const;

/**
 * 全部声音都是实时合成的，没有任何音频文件。
 * AudioContext 在第一次按下时才建立，这也是浏览器所要求的。
 */
export class Sound implements Witness {
  #ctx: AudioContext | null = null;
  #out: GainNode | null = null;
  #drone: { gain: GainNode; pitch: ConstantSourceNode; stop: () => void } | null = null;
  readonly #beats: readonly number[];

  constructor(wobbleBeats: readonly number[]) {
    this.#beats = wobbleBeats;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void this.#ctx?.suspend();
      else void this.#ctx?.resume();
    });
  }

  onPhase(phase: Phase, { power = 0 }: { power?: number }): void {
    const ctx = this.#open();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (phase === "gather") {
      this.#startDrone(ctx, now);
    } else if (phase === "aloft") {
      this.#strike(now, 2350, METAL, 0.1 + 0.08 * power, 1.6);
      // 时间凝滞：嗡鸣沉下去，但不消失
      this.#drone?.gain.gain.setTargetAtTime(0.055, now, 0.5);
      this.#drone?.pitch.offset.setTargetAtTime(-900, now, 0.5);
    } else if (phase === "fall") {
      this.#drone?.pitch.offset.setTargetAtTime(1900, now + 0.45, 0.35);
      this.#drone?.gain.gain.setTargetAtTime(0.12, now + 0.3, 0.3);
    } else if (phase === "rest") {
      this.#stopDrone(now, 0.3);
    }
  }

  onImpact({ bit }: { bit: Bit }): void {
    const ctx = this.#open();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.#stopDrone(now, 0.05);
    this.#strike(now, 1980, METAL, 0.16, 1.2);
    this.#beats.forEach((beat, i) => {
      const fade = 1 - i / this.#beats.length;
      this.#strike(now + beat, 2100 + i * 22, METAL.slice(0, 3), 0.05 * fade, 0.09);
    });
    // 〇 低沉如月，一 明亮如火，相距纯五度
    this.#strike(now + 0.05, bit === 0 ? 110 : 165, BOWL, 0.24, 6);
  }

  #open(): AudioContext | null {
    if (this.#ctx) {
      if (this.#ctx.state === "suspended" && !document.hidden) void this.#ctx.resume();
      return this.#ctx;
    }
    try {
      const ctx = new AudioContext();
      const out = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      const hall = ctx.createConvolver();
      const wet = ctx.createGain();
      hall.buffer = this.#hall(ctx);
      wet.gain.value = 0.55;
      out.connect(limiter);
      out.connect(hall).connect(wet).connect(limiter);
      limiter.connect(ctx.destination);
      this.#ctx = ctx;
      this.#out = out;
      return ctx;
    } catch {
      return null; // 没有声音，仪式照常
    }
  }

  /** 一间并不存在的大殿。 */
  #hall(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 3.2);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // 越往后高频衰减越多
        low += (Math.random() * 2 - 1 - low) * (0.75 - 0.65 * t);
        data[i] = low * (1 - t) ** 3.2;
      }
    }
    return buffer;
  }

  #strike(at: number, base: number, partials: readonly number[], level: number, decay: number) {
    const ctx = this.#ctx;
    const out = this.#out;
    if (!ctx || !out) return;
    partials.forEach((ratio, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const life = decay / (1 + i * 0.6);
      osc.frequency.value = base * ratio;
      osc.detune.value = (i % 2 ? 1 : -1) * 3;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(level / (1 + i * 0.9), at + 0.003);
      gain.gain.exponentialRampToValueAtTime(1e-4, at + life);
      osc.connect(gain).connect(out);
      osc.start(at);
      osc.stop(at + life + 0.02);
    });
  }

  #startDrone(ctx: AudioContext, now: number): void {
    this.#stopDrone(now, 0.1);
    if (!this.#out) return;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const pitch = ctx.createConstantSource();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.setTargetAtTime(1100, now, 1.6);
    gain.gain.setValueAtTime(0, now);
    gain.gain.setTargetAtTime(0.15, now, 0.9);
    pitch.offset.setValueAtTime(0, now);
    pitch.offset.setTargetAtTime(700, now, 1.4);
    pitch.start();
    const voices = [55, 55.4, 82.5, 110.3].map((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? "sawtooth" : "sine";
      osc.frequency.value = f;
      pitch.connect(osc.detune);
      osc.connect(filter);
      osc.start();
      return osc;
    });
    filter.connect(gain).connect(this.#out);
    this.#drone = {
      gain,
      pitch,
      stop: () => {
        for (const v of [...voices, pitch]) v.stop(ctx.currentTime + 2);
      },
    };
  }

  #stopDrone(now: number, release: number): void {
    const drone = this.#drone;
    if (!drone) return;
    drone.gain.gain.cancelScheduledValues(now);
    drone.gain.gain.setTargetAtTime(0, now, release);
    drone.stop();
    this.#drone = null;
  }
}
