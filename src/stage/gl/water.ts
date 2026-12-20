import { type IUniform, PlaneGeometry, type ShaderMaterial, Vector4 } from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { FIRE, MOON } from "./palette";
import noise from "./shaders/noise.glsl?raw";
import sky from "./shaders/sky.glsl?raw";
import type { Shared } from "./sky";

export const FIGURE_RADIUS = 2.05;

const shader = {
  name: "Water",
  uniforms: {
    tDiffuse: { value: null },
    color: { value: null },
    textureMatrix: { value: null },
    uRipples: { value: null },
    uCoin: { value: null },
    uRing: { value: 0 },
    uLine: { value: 0 },
    uMoon: { value: MOON },
    uFire: { value: FIRE },
  } as Record<string, IUniform>,
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vMirror;
    varying vec3 vWorld;
    void main() {
      vMirror = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec4 uRipples; // 四次触水各自经过的秒数
    uniform vec4 uCoin;    // x: 高度相关的光斑半径, y: 光斑强度(月), z: 光斑强度(火)
    uniform float uRing;   // 〇 显现的进度
    uniform float uLine;   // 一 显现的进度
    uniform vec3 uMoon;
    uniform vec3 uFire;
    varying vec4 vMirror;
    varying vec3 vWorld;
    ${noise}
    ${sky}

    // 一圈向外走的涟漪，返回径向斜率
    float ripple(float r, float age) {
      float front = age * 2.7;
      float body = exp(-pow((r - front) * 0.9, 2.0)) * exp(-age * 0.75);
      return sin((r - front) * 11.0) * body * step(age, 8.0);
    }

    void main() {
      vec2 p = vWorld.xz;
      float r = length(p);
      vec2 radial = p / max(r, 1e-3);

      float slope = 0.0;
      for (int i = 0; i < 4; i++) slope += ripple(r, uRipples[i]);
      vec2 swell = vec2(
        noise(p * 1.3 + uTime * 0.22) - 0.5,
        noise(p * 1.3 - uTime * 0.19 + 40.0) - 0.5
      );
      vec2 bend = radial * slope * 0.075 + swell * 0.022;

      vec3 eye = normalize(cameraPosition - vWorld);
      float fresnel = mix(0.16, 0.92, pow(1.0 - max(eye.y, 0.0), 2.5));
      vec4 mirror = vMirror;
      mirror.xy += bend * mirror.w;
      vec3 light = texture2DProj(tDiffuse, mirror).rgb * fresnel;

      // 涟漪的棱线自己也带一点光
      vec3 tone = uTint * uGlow;
      light += tone * pow(max(slope, 0.0), 6.0) * 0.16;

      // 硬币投在水面上的光斑
      float pool = exp(-r * r / (uCoin.x * uCoin.x));
      light += (uMoon * uCoin.y + uFire * uCoin.z) * pool * (0.7 + 0.6 * noise(p * 5.0 + uTime * 0.4));

      // 〇：从硬币边缘荡开，停在某个半径上的光环
      vec2 q = p + bend * 2.2;
      float qr = length(q);
      float R = ${FIGURE_RADIUS.toFixed(2)} * (1.0 - pow(1.0 - clamp(uRing, 0.0, 1.0), 3.0));
      float d = abs(qr - R);
      float breath = 0.92 + 0.08 * sin(uTime * 1.3);
      float ring = exp(-d * d * 3200.0) * 3.4 + exp(-d * 14.0) * 0.26 + exp(-d * 3.6) * 0.035;
      light += uMoon * ring * smoothstep(0.0, 0.25, uRing) * breath;

      // 一：自硬币向两端劈开的光，直到画面之外
      float reach = uLine * uLine * 26.0;
      float tip = smoothstep(reach, reach * 0.55, abs(q.y));
      float x = abs(q.x);
      float line = exp(-x * x * 3200.0) * 3.4 + exp(-x * 14.0) * 0.3 + exp(-x * 3.4) * 0.06;
      light += uFire * line * tip * smoothstep(0.0, 0.15, uLine) * breath;

      // 远处融进天际
      float dist = length(cameraPosition - vWorld);
      vec3 far = sky(normalize(vWorld - cameraPosition), uTime);
      light = mix(light, far, smoothstep(14.0, 60.0, dist));
      gl_FragColor = vec4(light, 1.0);
    }`,
};

export class Water {
  readonly object: Reflector;
  /** 硬币投下的光：半径、月的强度、火的强度 */
  readonly pool = new Vector4(1, 0, 0, 0);
  readonly ring: IUniform<number> = { value: 0 };
  readonly line: IUniform<number> = { value: 0 };
  readonly #ripples = new Vector4(99, 99, 99, 99);
  #next = 0;

  constructor(shared: Shared, resolution: number) {
    this.object = new Reflector(new PlaneGeometry(160, 160), {
      shader,
      textureWidth: resolution,
      textureHeight: resolution,
      multisample: 4,
    });
    this.object.rotation.x = -Math.PI / 2;
    // Reflector 会克隆 uniforms；共享的那几个在克隆之后再接回来
    Object.assign((this.object.material as ShaderMaterial).uniforms, shared, {
      uRipples: { value: this.#ripples },
      uCoin: { value: this.pool },
      uRing: this.ring,
      uLine: this.line,
    });
  }

  resize(width: number, height: number): void {
    this.object.getRenderTarget().setSize(Math.max(1, width), Math.max(1, height));
  }

  touch(): void {
    this.#ripples.setComponent(this.#next, 0);
    this.#next = (this.#next + 1) % 4;
  }

  update(dt: number): void {
    this.#ripples.addScalar(dt);
  }
}
