import type { Bit } from "../../fate/cast";

/** 硬币的运动学。纯函数，单位为秒、弧度与「硬币半径」。 */

const TAU = Math.PI * 2;
export const HALF_THICKNESS = 0.075;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 与帧率无关的指数趋近。 */
export const approach = (from: number, to: number, rate: number, dt: number) =>
  mix(to, from, Math.exp(-rate * dt));

/** 翻转角 θ：0 时「一」朝上，π 时「〇」朝上。 */
export const faceUp = (bit: Bit) => (bit === 1 ? 0 : Math.PI);

export const RISE = 1.15;
/** 升空后至少这么久才允许落下。 */
export const MIN_ALOFT = 2.1;
/** 命运抵达后，时间几乎静止的一拍。 */
export const HUSH = 0.6;
export const DROP = 0.8;
export const SETTLE = 1.9;
/** 触地瞬间硬币的倾角。 */
const TILT = 0.4;
const BOUNCE = 0.38;

export const apexOf = (power: number) => 11 + power * 9;

/** 上升高度：猛然离手，渐渐失重。 */
export const riseHeight = (from: number, apex: number, t: number) =>
  mix(from, apex, 1 - (1 - clamp01(t / RISE)) ** 3);

/** 悬空时的角速度：从狂转到近乎凝滞。 */
export const spinRate = (t: number) => mix(30, 1.7, smooth(0.35, 1.5, t));

/** 坠落终点的翻转角：至少再转 turns 圈，且触地时带着 TILT 的倾角。 */
export function landingAngle(from: number, bit: Bit, turns: number): number {
  const target = faceUp(bit) - TILT;
  const atLeast = from + turns * TAU;
  return target + Math.ceil((atLeast - target) / TAU) * TAU;
}

/** 离 angle 最近的、能让「一」在俯视时竖直的偏航角。 */
export const uprightYaw = (angle: number) => Math.round(angle / Math.PI) * Math.PI;

export interface Wobble {
  tilt: number;
  /** 倾斜方向绕竖直轴转过的角度。 */
  precession: number;
  height: number;
}

/**
 * 欧拉盘：硬币落定前，倾角越小，滚动越快。
 * 倾角按 (1-t)^p 衰减，进动角速度 ∝ 1/√tilt，这里用它的解析积分。
 */
export function wobble(t: number): Wobble {
  const s = clamp01(t / SETTLE);
  const p = 1.5;
  const tilt = TILT * (1 - s) ** p;
  const k = 9;
  const q = 1 - p / 2;
  const precession = ((k * SETTLE) / q) * (1 - (1 - s) ** q);
  const air = clamp01(t / 0.42);
  const bounce = BOUNCE * 4 * air * (1 - air);
  return {
    tilt,
    precession,
    height: HALF_THICKNESS * Math.cos(tilt) + Math.sin(tilt) + bounce,
  };
}

/** 落定过程中边缘敲击地面的时刻（每进动半圈一次），供声音同步。 */
export function wobbleBeats(): number[] {
  const beats: number[] = [];
  let next = Math.PI;
  for (let t = 0; t < SETTLE; t += 0.004) {
    if (wobble(t).precession >= next) {
      beats.push(t);
      next += Math.PI;
    }
  }
  return beats;
}
