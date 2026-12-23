import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type IUniform,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import { DUST, FIRE, MOON } from "./palette";
import type { Shared } from "./sky";
import { FIGURE_RADIUS } from "./water";

/**
 * 微尘。位置完全由种子与几个进度量在顶点着色器里算出，CPU 不逐粒子做任何事。
 * 静候时漂浮，聚拢时旋入硬币，升坠时拉成光丝，揭晓时站成 〇 或 一。
 */
export class Motes {
  readonly object: Mesh;
  readonly flow: IUniform<number> = { value: 0 };
  readonly gather: IUniform<number> = { value: 0 };
  readonly streak: IUniform<number> = { value: 0 };
  readonly coinY: IUniform<number> = { value: 2 };
  readonly centerY: IUniform<number> = { value: 2 };
  /** 揭晓的进度，匀速 0 → 1；缓动在着色器里逐粒子完成 */
  readonly form: IUniform<number> = { value: 0 };
  readonly bit: IUniform<number> = { value: 0 };
  readonly burst: IUniform<number> = { value: 99 };

  constructor(shared: Shared, count: number) {
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute("position", quad.getAttribute("position"));
    const seeds = new Float32Array(count * 4);
    // 纯装饰，不参与结果
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = count;

    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        ...shared,
        uFlow: this.flow, // 聚拢流动的累计时间
        uGather: this.gather,
        uStreak: this.streak,
        uCoinY: this.coinY,
        uCenterY: this.centerY,
        uForm: this.form,
        uBit: this.bit,
        uBurst: this.burst,
        uDust: { value: DUST },
        uMoon: { value: MOON },
        uFire: { value: FIRE },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime, uFlow, uGather, uCoinY, uCenterY, uStreak, uForm, uBit, uBurst;
        uniform vec3 uDust, uMoon, uFire;
        varying vec2 vUv;
        varying vec3 vColor;
        const float TAU = 6.2831853;

        void main() {
          vUv = position.xy * 2.0;
          vec4 s = aSeed;
          vec4 s2 = fract(aSeed.wxyz * 91.7 + aSeed.yzwx * 13.3);

          // 漂浮：一个跟着镜头循环的无尽体积
          float span = 22.0;
          vec3 drift;
          float rad = 1.6 + 15.0 * sqrt(s.x);
          float ang = s.y * TAU + uTime * 0.02 * (s2.x - 0.5);
          drift.x = cos(ang) * rad + sin(uTime * 0.21 + s2.y * TAU) * 0.35;
          drift.z = sin(ang) * rad + cos(uTime * 0.17 + s2.z * TAU) * 0.35;
          drift.y = mod(s.z * span + uTime * (0.05 + 0.1 * s2.w) - uCenterY + span * 0.5, span)
                  + uCenterY - span * 0.5;
          float size = mix(0.008, 0.03, s.w * s.w * s.w);
          float twinkle = 0.55 + 0.45 * sin(uTime * (0.6 + s2.x * 2.0) + s2.y * TAU);
          float edge = 1.0 - smoothstep(0.35, 0.5, abs(drift.y - uCenterY) / span);
          float alpha = twinkle * edge * 0.75;
          vec3 tint = uDust;

          // 聚拢：沿螺线落入硬币，越近越快
          float life = fract(s.z + uFlow * (0.35 + 0.4 * s2.w));
          float fallin = 1.0 - life * life;
          float gr = 0.12 + fallin * (2.2 + 4.5 * s.x);
          float ga = s.y * TAU + life * life * 5.0 + uFlow * 0.5;
          float lift = (s2.z - 0.5) * 4.5 * fallin * fallin;
          vec3 inflow = vec3(cos(ga) * gr, uCoinY + lift, sin(ga) * gr);
          float join = smoothstep(s2.x * 0.5, s2.x * 0.5 + 0.5, uGather);
          vec3 p = mix(drift, inflow, join);
          alpha = mix(alpha, smoothstep(0.0, 0.25, life) * smoothstep(1.0, 0.86, life) * 1.1, join);
          tint = mix(tint, mix(uMoon, uFire, step(0.5, s2.y)) * 1.5, join * 0.75);

          // 脉冲：命运抵达或触水时向外的一口气
          float wave = exp(-pow((length(p.xz) - uBurst * 9.0) * 0.8, 2.0)) * exp(-uBurst * 1.6);
          p.xz += normalize(p.xz + 1e-4) * wave * 0.7;
          alpha += wave * 1.2;

          // 揭晓：七成的微尘就地隐去，再从图形两侧不远处凝结出来，缓缓靠拢。
          // 不让它们横穿整个画面：路途越远速度越快，看上去就越像被吸过去的
          float chosen = step(s2.w, 0.7);
          float k = clamp((uForm - s2.z * 0.35) / 0.65, 0.0, 1.0);
          float reborn = chosen * step(0.2, k);
          float q = clamp((k - 0.2) / 0.8, 0.0, 1.0);
          float away = pow(1.0 - q, 3.0);

          // 离图形的有向距离：两侧各半，且始终留在自己那一侧
          float flank = cos(ang) < 0.0 ? -1.0 : 1.0;
          float u = fract(s2.y * 7.31);
          float offset = flank * (0.325 * u * u * u + away * (0.35 + 0.9 * s2.x));
          float rise = fract(s.z + uTime * (0.03 + 0.05 * s2.x));
          // 〇 的角度另取，否则左半边全在圈内、右半边全在圈外
          float a0 = fract(s.y * 2.0) * TAU + uTime * 0.05 * (0.5 + s2.x) - away * 0.25;
          vec3 ringPos = vec3(cos(a0), 0.0, sin(a0)) * (${FIGURE_RADIUS.toFixed(2)} + offset);
          // 一：沿用漂浮时的纵深，左右、上下都对称；同时由硬币向两端舒展
          vec3 linePos = vec3(offset, 0.0, sin(ang) * rad * (1.0 - 0.12 * away));
          vec3 figure = mix(ringPos, linePos, uBit);
          figure.y = 0.03 + rise * 0.9;
          p = mix(p, figure, reborn);
          alpha *= 1.0 - chosen * smoothstep(0.0, 0.2, k);
          alpha = mix(alpha, (1.0 - rise) * smoothstep(0.0, 0.1, rise) * twinkle * 1.6
                * smoothstep(0.0, 0.6, q), reborn);
          tint = mix(tint, mix(uMoon, uFire, uBit) * 2.2, reborn);

          alpha *= smoothstep(0.0, 0.25, p.y + 0.2 * reborn); // 不穿过水面

          vec4 view = viewMatrix * vec4(p, 1.0);
          // 沿世界竖直方向拉伸的光丝
          vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          vec2 axis = up.xy / max(length(up.xy), 1e-3);
          vec2 side = vec2(axis.y, -axis.x);
          float stretch = abs(uStreak) * (1.0 - reborn) * length(up.xy);
          float w = size * (1.0 + 0.4 * join);
          view.xy += side * position.x * w * 2.0 + axis * position.y * (w * 2.0 + stretch);
          // 拉长后亮度摊薄，但不完全守恒，留一点速度感
          alpha *= 1.0 / (1.0 + stretch * 1.1);
          // 镜头前的颗粒淡出，免得糊成一团
          alpha *= smoothstep(1.0, 3.0, -view.z);
          vColor = tint * alpha;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float d = dot(vUv, vUv);
          if (d > 1.0) discard;
          float f = 1.0 - d;
          gl_FragColor = vec4(vColor * f * f * 1.6, 1.0);
        }`,
    });
    this.object = new Mesh(geometry, material);
    this.object.frustumCulled = false;
  }
}
