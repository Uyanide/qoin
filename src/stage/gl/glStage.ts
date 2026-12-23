import {
  ACESFilmicToneMapping,
  Color,
  MathUtils,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Bit, Fate } from "../../fate/cast";
import type { Descent, Stage } from "../stage";
import { Coin } from "./coin";
import { Lens } from "./lens";
import { Motes } from "./motes";
import {
  apexOf,
  approach,
  clamp01,
  DROP,
  HALF_THICKNESS,
  HUSH,
  landingAngle,
  MIN_ALOFT,
  mix,
  RISE,
  riseHeight,
  SETTLE,
  smooth,
  spinRate,
  uprightYaw,
  wobble,
} from "./motion";
import { FIRE, MOON } from "./palette";
import { createSky, type Shared } from "./sky";
import { createStudio } from "./studio";
import { FIGURE_RADIUS, Water } from "./water";

type Beat = "rest" | "gather" | "aloft" | "hush" | "drop" | "settle" | "reveal";

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const HOVER = 1.42;
const FOV = 32;
/** 微尘从隐去到全部站定的秒数。 */
const CONDENSE = 2.2;
const TWILIGHT = new Color(0.34, 0.42, 0.62);

interface Shot {
  /** 注视点高度 */
  y: number;
  /** 与天顶的夹角：0 为正俯视 */
  polar: number;
  /** 画面短边至少容纳的半径 */
  extent: number;
  rate: number;
}

export interface GlStageOptions {
  canvas: HTMLCanvasElement;
  /** 系统要求减弱动态效果 */
  calm: boolean;
}

export class GlStage implements Stage {
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(FOV, 1, 0.1, 120);
  readonly #lens: Lens;
  readonly #coin: Coin;
  readonly #water: Water;
  readonly #motes: Motes;
  readonly #shared: Shared = {
    uTime: { value: 0 },
    uTint: { value: TWILIGHT.clone() },
    uGlow: { value: 0 },
  };
  readonly #calm: boolean;

  // 硬币
  #beat: Beat = "rest";
  #t = 0;
  #theta = Math.PI / 2;
  #yaw = 0.5;
  #height = HOVER;
  #spin = 0;
  readonly #pose = new Quaternion();
  readonly #fromPose = new Quaternion();
  #fromHeight = HOVER;
  #blend = 1;
  #apex = 12;
  #bit: Bit = 0;
  #drop = { height: 0, theta: 0, thetaEnd: 0, yaw: 0, yawEnd: 0 };
  #onHover: (() => void) | null = null;
  #onImpact: (() => void) | null = null;
  #onStill: (() => void) | null = null;

  // 氛围
  #charge = 0;
  #figure = 0;
  #condense = 0;
  #ring = 1;
  #bar = 1;
  #burst = 99;
  #flash = 0;
  readonly #shot = { y: 0.3, polar: 1.36, extent: 3.4, azimuth: 0 };
  #lastY = 0.3;
  readonly #aim = { x: 0, y: 0 };

  // 画质自适应
  #ratio = 1;
  #maxRatio = 1;
  #slow = 0;
  #samples = 0;
  #last = 0;

  constructor({ canvas, calm }: GlStageOptions) {
    this.#calm = calm;
    this.#renderer = new WebGLRenderer({ canvas, powerPreference: "high-performance" });
    this.#renderer.toneMapping = ACESFilmicToneMapping;
    this.#renderer.toneMappingExposure = 1.05;

    const small = Math.min(innerWidth, innerHeight) < 600;
    this.#coin = new Coin(small ? 1024 : 2048);
    this.#water = new Water(this.#shared, 512);
    this.#motes = new Motes(this.#shared, small ? 1500 : 2800);
    this.#scene.environment = createStudio(this.#renderer);
    this.#scene.add(
      createSky(this.#shared),
      this.#water.object,
      this.#coin.object,
      this.#motes.object,
    );
    this.#lens = new Lens(this.#renderer, this.#scene, this.#camera);

    new ResizeObserver(() => this.#resize()).observe(canvas);
    this.#resize();
    this.#update(0);
    // 先把着色器编译好再拉开帷幕，避免第一帧卡顿
    const start = () => {
      this.#last = performance.now();
      this.#renderer.setAnimationLoop((now) => this.#frame(now));
    };
    this.#renderer.compileAsync(this.#scene, this.#camera).then(start, start);
  }

  rest(): void {
    this.#enter("rest", 1.2);
  }

  gather(): void {
    this.#charge = 0;
    this.#enter("gather", this.#beat === "reveal" ? 0.9 : 0.25);
  }

  toss(power: number): Promise<void> {
    this.#enter("aloft", 0.22);
    this.#apex = this.#calm ? 3.2 : apexOf(power);
    this.#theta = Math.PI / 2;
    if (this.#fromHeight < HOVER) this.#water.touch();
    this.#burst = 0;
    return new Promise((resolve) => {
      this.#onHover = resolve;
    });
  }

  fall({ bit, witnessed }: Fate): Descent {
    this.#bit = bit;
    this.#enter("hush", 0);
    if (witnessed) {
      this.#burst = 0;
      this.#flash = this.#calm ? 0 : 1;
    }
    return {
      impact: new Promise((resolve) => {
        this.#onImpact = resolve;
      }),
      still: new Promise((resolve) => {
        this.#onStill = resolve;
      }),
    };
  }

  aim(x: number, y: number): void {
    this.#aim.x = x;
    this.#aim.y = y;
  }

  #enter(beat: Beat, blend: number): void {
    this.#beat = beat;
    this.#t = 0;
    this.#blend = blend;
    this.#fromPose.copy(this.#pose);
    this.#fromHeight = this.#height;
  }

  #resize(): void {
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement;
    if (w === 0 || h === 0) return;
    this.#maxRatio = Math.min(devicePixelRatio, 2);
    this.#ratio = this.#maxRatio;
    this.#camera.aspect = w / h;
    this.#applyRatio();
  }

  #applyRatio(): void {
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement;
    this.#renderer.setPixelRatio(this.#ratio);
    this.#renderer.setSize(w, h, false);
    this.#lens.resize(w, h, this.#ratio);
    this.#water.resize(Math.round((w * this.#ratio) / 2), Math.round((h * this.#ratio) / 2));
  }

  /** 跟不上时降低分辨率，而不是丢掉任何一样光。 */
  #adapt(frameMs: number): void {
    if (frameMs > 250) return; // 切换标签页之类的停顿
    this.#slow += frameMs;
    if (++this.#samples < 45) return;
    const mean = this.#slow / this.#samples;
    this.#slow = this.#samples = 0;
    if (mean > 23 && this.#ratio > 0.6) {
      this.#ratio = Math.max(0.6, this.#ratio * 0.78);
      this.#applyRatio();
    }
  }

  #frame(now: number): void {
    const ms = now - this.#last;
    this.#last = now;
    this.#adapt(ms);
    this.#update(Math.min(Math.max(ms, 0) / 1000, 0.1));
    this.#lens.composer.render();
  }

  #update(dt: number): void {
    this.#t += dt;
    this.#shared.uTime.value += dt;
    this.#moveCoin(dt);
    this.#moveCamera(dt);
    this.#moveLight(dt);
    this.#water.update(dt);
  }

  // ── 硬币 ────────────────────────────────────────────────

  #moveCoin(dt: number): void {
    const time = this.#shared.uTime.value;
    let height = HOVER;
    let tilt = 0;
    let precession = 0;

    switch (this.#beat) {
      case "rest":
        this.#spin = approach(this.#spin, 0.5, 1.5, dt);
        this.#yaw += this.#spin * dt;
        this.#theta = Math.PI / 2 + 0.1 * Math.sin(time * 0.7);
        height = HOVER + 0.07 * Math.sin(time * 1.1);
        break;

      case "gather":
        this.#charge = 1 - Math.exp(-this.#t / 0.95);
        this.#spin = approach(this.#spin, 0.5 + 19 * this.#charge ** 2, 3, dt);
        this.#yaw += this.#spin * dt;
        this.#theta = Math.PI / 2;
        height = HOVER - 0.32 * this.#charge;
        if (!this.#calm) height += 0.014 * this.#charge * Math.sin(time * 71);
        break;

      case "aloft": {
        this.#spin = approach(this.#spin, 0.35, 4, dt);
        this.#yaw += this.#spin * dt;
        this.#theta += spinRate(this.#t) * (this.#calm ? 0.35 : 1) * dt;
        const bob = smooth(RISE, RISE + 1.5, this.#t) * 0.14 * Math.sin((this.#t - RISE) * 1.2);
        height = riseHeight(this.#fromHeight, this.#apex, this.#t) + bob;
        if (this.#t >= MIN_ALOFT) {
          this.#onHover?.();
          this.#onHover = null;
        }
        break;
      }

      case "hush":
        this.#yaw += 0.35 * dt;
        this.#theta += mix(1.7, 0.5, clamp01(this.#t / HUSH)) * dt;
        height = this.#fromHeight + 0.3 * smooth(0, HUSH, this.#t);
        if (this.#t >= HUSH) {
          this.#drop = {
            height,
            theta: this.#theta,
            thetaEnd: landingAngle(this.#theta, this.#bit, this.#calm ? 1 : 3),
            yaw: this.#yaw,
            yawEnd: uprightYaw(this.#yaw),
          };
          this.#beat = "drop";
          this.#t = 0;
        }
        break;

      case "drop": {
        const u = clamp01(this.#t / DROP);
        const d = this.#drop;
        height = mix(d.height, wobble(0).height, u * u);
        this.#theta = mix(d.theta, d.thetaEnd, u ** 1.5);
        this.#yaw = mix(d.yaw, d.yawEnd, smooth(0, 1, u));
        if (u >= 1) {
          this.#theta = d.thetaEnd + wobble(0).tilt;
          this.#yaw = d.yawEnd;
          tilt = wobble(0).tilt;
          this.#beat = "settle";
          this.#t = 0;
          this.#burst = 0;
          this.#flash = this.#calm ? 0 : 0.55;
          this.#water.touch();
          this.#onImpact?.();
          this.#onImpact = null;
        }
        break;
      }

      case "settle": {
        const before = wobble(this.#t - dt).precession;
        ({ tilt, precession, height } = wobble(this.#t));
        // 落定途中再荡开几圈小涟漪
        if (this.#t < 1.2 && Math.floor(before / 9) !== Math.floor(precession / 9)) {
          this.#water.touch();
        }
        if (this.#t >= SETTLE) {
          this.#beat = "reveal";
          this.#t = 0;
          this.#onStill?.();
          this.#onStill = null;
        }
        break;
      }

      case "reveal":
        height = HALF_THICKNESS;
        break;
    }

    const pose = this.#pose;
    pose.setFromAxisAngle(Y, this.#yaw).multiply(q.setFromAxisAngle(X, this.#theta));
    if (tilt !== 0) {
      axis.copy(X).applyAxisAngle(Y, this.#yaw + precession);
      pose.premultiply(q.setFromAxisAngle(axis, -tilt));
    }

    if (this.#blend > 0 && this.#t < this.#blend) {
      const k = smooth(0, 1, this.#t / this.#blend);
      pose.copy(q.copy(this.#fromPose).slerp(pose, k));
      // 升空的高度自带起点，不必再混
      if (this.#beat !== "aloft") height = mix(this.#fromHeight, height, k);
    }

    this.#height = height;
    this.#coin.object.quaternion.copy(pose);
    this.#coin.object.position.y = height;
  }

  // ── 镜头 ────────────────────────────────────────────────

  #shotFor(): Shot {
    switch (this.#beat) {
      case "rest":
        return { y: 0.3, polar: 1.43, extent: 2.95, rate: 1.6 };
      case "gather":
        return {
          y: 0.3 + 0.55 * this.#charge,
          polar: 1.46,
          extent: 2.95 - 0.7 * this.#charge,
          rate: 2.4,
        };
      case "aloft":
        return this.#calm
          ? { y: 2.2, polar: 1.35, extent: 4.2, rate: 1.5 }
          : { y: this.#height, polar: 1.52, extent: 3.1, rate: 11 };
      case "hush":
        return { y: this.#height, polar: 1.42, extent: 2.4, rate: 3.5 };
      case "drop":
        return { y: this.#height, polar: 1.1, extent: 3.6, rate: this.#calm ? 2 : 9 };
      case "settle":
      case "reveal":
        return { y: 0, polar: 0.09, extent: FIGURE_RADIUS * 1.32, rate: 2.5 };
    }
  }

  #moveCamera(dt: number): void {
    const goal = this.#shotFor();
    const shot = this.#shot;
    const down = this.#beat === "settle" || this.#beat === "reveal";
    shot.y = approach(shot.y, goal.y, down ? 12 : goal.rate, dt);
    shot.polar = approach(shot.polar, goal.polar, down ? goal.rate : 2.2, dt);
    shot.extent = approach(shot.extent, goal.extent, Math.min(goal.rate, 3), dt);
    shot.azimuth = approach(shot.azimuth, this.#aim.x * (down ? 0.03 : 0.16), 2, dt);

    const polar = Math.max(0.02, shot.polar - this.#aim.y * 0.04);
    const aspect = this.#camera.aspect;
    const half = Math.tan(MathUtils.degToRad(FOV / 2));
    const distance = shot.extent / (half * Math.min(1, aspect));

    const sin = Math.sin(polar);
    const cos = Math.cos(polar);
    const sa = Math.sin(shot.azimuth);
    const ca = Math.cos(shot.azimuth);
    const camera = this.#camera;
    camera.position.set(sa * sin, cos, ca * sin).multiplyScalar(distance);
    camera.position.y = Math.max(camera.position.y + shot.y, 0.25);
    // 以极角的导数作为上方向：一路俯下去也不会在天顶翻转
    camera.up.set(-sa * cos, sin, -ca * cos);

    const shake = this.#calm
      ? 0
      : (this.#beat === "gather" ? 0.018 * this.#charge ** 2 : 0) + 0.05 * this.#flash;
    const time = this.#shared.uTime.value;
    look.set(Math.sin(time * 53) * shake, shot.y + Math.sin(time * 61) * shake, 0);
    camera.lookAt(look);
    camera.updateProjectionMatrix();

    const velocity = dt > 0 ? (shot.y - this.#lastY) / dt : 0;
    this.#lastY = shot.y;
    const streak = this.#motes.streak;
    const target = this.#calm ? 0 : MathUtils.clamp(velocity * 0.045, -1.6, 1.6);
    streak.value = approach(streak.value, target, 14, dt);
  }

  // ── 光 ──────────────────────────────────────────────────

  #moveLight(dt: number): void {
    const time = this.#shared.uTime.value;
    const beat = this.#beat;
    const breath = 0.5 + 0.5 * Math.sin(time * 1.1);
    const tone = this.#bit === 1 ? FIRE : MOON;
    const decided = beat === "settle" || beat === "reveal";

    // 无人触碰时，每隔几秒自己轻轻吸一口气：这是唯一的「使用说明」
    const invite = beat === "rest" ? smooth(0.55, 1, Math.sin(time * 0.9 - 1.2)) * 0.45 : 0;

    let ring = 0.9 + 0.5 * breath + invite * 2;
    let bar = ring;
    let glow = 1 + invite;
    let tint: Color = TWILIGHT;
    switch (beat) {
      case "gather":
        ring = bar = 1.2 + 2 * this.#charge;
        glow = 1 + 0.8 * this.#charge;
        break;
      case "aloft": {
        // 叠加态：两面轮流发亮
        const flip = Math.sin(time * 5.5);
        ring = 1.7 + 1.5 * flip;
        bar = 1.7 - 1.5 * flip;
        glow = 0.45;
        break;
      }
      case "hush":
        ring = bar = 3.2;
        glow = 0.6;
        break;
      case "drop":
        ring = bar = 2.4;
        glow = 0.8;
        break;
      case "settle":
      case "reveal":
        ring = this.#bit === 0 ? 1.9 + 0.4 * breath : 0;
        bar = this.#bit === 1 ? 1.9 + 0.4 * breath : 0;
        glow = 1.5;
        tint = tone;
        break;
    }
    this.#ring = approach(this.#ring, ring, 9, dt);
    this.#bar = approach(this.#bar, bar, 9, dt);
    this.#coin.glow(this.#ring, this.#bar);
    this.#shared.uGlow.value = approach(this.#shared.uGlow.value, glow, 2.5, dt);
    this.#shared.uTint.value.lerp(tint, 1 - Math.exp(-3 * dt));

    this.#burst += dt;
    this.#flash = approach(this.#flash, 0, 4.5, dt);

    // 图形在落定的尾声浮现，再次按下时迅速收回
    const figure = decided ? (beat === "reveal" ? 1 : smooth(0.35, 1, this.#t / SETTLE)) : 0;
    this.#figure = decided
      ? Math.max(this.#figure, figure * Math.min(1, this.#figure + dt * 1.1))
      : approach(this.#figure, 0, 5, dt);

    // 光先到，微尘随后才慢慢落定
    this.#condense = decided
      ? Math.min(1, this.#condense + (this.#figure > 0.2 ? dt / CONDENSE : 0))
      : approach(this.#condense, 0, 5, dt);

    // 图形浮现后光斑退去，把黑暗还给它
    const near =
      (1 - 0.8 * this.#figure) * Math.exp(-Math.max(0, this.#height - 0.1) * 0.35) * 0.035;
    this.#water.pool.set(1.1 + this.#height * 0.7, this.#ring * near, this.#bar * near, 0);
    this.#water.ring.value = this.#bit === 0 ? this.#figure : 0;
    this.#water.line.value = this.#bit === 1 ? this.#figure : 0;

    const motes = this.#motes;
    const gathered = beat === "gather" ? 0.25 + 0.75 * this.#charge : invite;
    motes.gather.value = approach(motes.gather.value, gathered, beat === "aloft" ? 6 : 3, dt);
    motes.flow.value += dt * (0.35 + 1.5 * motes.gather.value);
    motes.coinY.value = this.#height;
    motes.centerY.value = this.#shot.y;
    motes.form.value = this.#condense;
    motes.bit.value = this.#bit;
    motes.burst.value = this.#burst;

    // 灯光绕着硬币缓缓走动，指针也能拨动它
    this.#scene.environmentRotation.set(this.#aim.y * 0.25, time * 0.06 + this.#aim.x * 0.6, 0);

    this.#lens.set("uTime", time);
    this.#lens.set("uFade", smooth(0.1, 1.8, time));
    this.#lens.set(
      "uFringe",
      this.#calm ? 0 : 0.01 + 0.014 * this.#charge01() + 0.04 * this.#flash,
    );
    this.#lens.bloom.strength = 0.45 + 0.2 * this.#charge01() + 0.6 * this.#flash;
  }

  #charge01(): number {
    return this.#beat === "gather" ? this.#charge : 0;
  }
}

// 每帧复用的临时量
const q = new Quaternion();
const axis = new Vector3();
const look = new Vector3();
