import type { WebGLRenderer } from "three";
import {
  HalfFloatType,
  type PerspectiveCamera,
  type Scene,
  Vector2,
  WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

/** 最后一道：暗角、边缘色散、胶片颗粒。颗粒同时也消除暗部色带。 */
const Grade = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFringe: { value: 0 },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uFade, uFringe, uAspect;
    varying vec2 vUv;
    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 shift = c * dot(c, c) * uFringe;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv + shift).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - shift).b
      );
      vec2 v = c * vec2(min(uAspect, 1.0), min(1.0 / uAspect, 1.0));
      col *= 1.0 - 0.75 * smoothstep(0.05, 0.75, dot(v, v) * 2.0);
      float grain = hash(gl_FragCoord.xy + fract(uTime) * 517.0) - 0.5;
      col += grain * (0.018 + 0.035 * dot(col, vec3(0.333)));
      gl_FragColor = vec4(col * uFade, 1.0);
    }`,
};

export class Lens {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), 0.6, 0.6, 1.0);
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.grade);
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.set("uAspect", width / height);
  }

  set(name: "uTime" | "uFade" | "uFringe" | "uAspect", value: number): void {
    const uniform = this.grade.uniforms[name];
    if (uniform) uniform.value = value;
  }
}
