import { BackSide, type Color, type IUniform, Mesh, ShaderMaterial, SphereGeometry } from "three";
import noise from "./shaders/noise.glsl?raw";
import sky from "./shaders/sky.glsl?raw";

/** 全场共用的几个量。type 而非 interface，才能当作 three 的 uniforms 传入。 */
export type Shared = {
  uTime: IUniform<number>;
  uTint: IUniform<Color>;
  uGlow: IUniform<number>;
};

export function createSky(shared: Shared): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: shared,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        // 去掉平移：天幕永远在无穷远处
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vDir;
      ${noise}
      ${sky}
      void main() {
        gl_FragColor = vec4(sky(normalize(vDir), uTime), 1.0);
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(10, 32, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
