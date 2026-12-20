import {
  BackSide,
  Color,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  type WebGLRenderer,
} from "three";

/**
 * 只存在于倒影里的摄影棚：几条灯带围着硬币，金属的质感全靠它们。
 */
export function createStudio(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  scene.add(
    new Mesh(
      new SphereGeometry(20, 32, 16),
      new ShaderMaterial({
        side: BackSide,
        vertexShader: `varying vec3 d; void main(){ d = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec3 d; void main(){
          float up = smoothstep(-0.1, 1.0, d.y);
          gl_FragColor = vec4(mix(vec3(0.006, 0.007, 0.011), vec3(0.022, 0.026, 0.04), up), 1.0); }`,
      }),
    ),
  );

  const strip = (
    [x, y, z]: [number, number, number],
    [w, h]: [number, number],
    color: Color,
    power: number,
  ) => {
    const mesh = new Mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ color: color.clone().multiplyScalar(power) }),
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };
  const cool = new Color(0.75, 0.86, 1);
  const warm = new Color(1, 0.8, 0.58);
  strip([-7, 3, 3], [1.1, 9], cool, 9);
  strip([8, 2, 1], [0.7, 8], warm, 8);
  strip([1, 9, -4], [7, 1.4], cool, 4);
  strip([-2, 6, 8], [5, 0.5], warm, 5);
  strip([0, 1.2, -9], [12, 0.35], cool, 6);
  strip([5, -4, 6], [3, 0.4], cool, 2);
  // 正对镜头的两块柔光，币面转过来时会缓缓亮起
  strip([-5, 1.5, 8], [3.5, 5], cool, 0.9);
  strip([6.5, 0.5, 7], [2.2, 4], warm, 0.7);

  const pmrem = new PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.015).texture;
  pmrem.dispose();
  return texture;
}
