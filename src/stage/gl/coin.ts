import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  RepeatWrapping,
  ShaderChunk,
  Shape,
  Vector2,
} from "three";
import { HALF_THICKNESS as H } from "./motion";
import { FIRE, MOON } from "./palette";

const FIELD = H - 0.028; // 币面凹下去的高度
const SEGMENTS = 192;

/**
 * 币面的扭索纹（钞票与怀表上的那种机刻花纹）。运行时画出来，不下载任何图片。
 *
 * 硬币在屏幕上的半径通常只有一两百像素，线距必须留到数个像素宽，
 * 否则细线会与像素网格、也会彼此干涉出摩尔纹。
 */
function guilloche(size: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d canvas unavailable");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.lineJoin = "round";
  const unit = size / 2;
  const rosette = (radius: number, amp: number, petals: number, turn: number, depth: number) => {
    ctx.beginPath();
    for (let i = 0; i < 1440; i++) {
      const a = (i / 1440) * Math.PI * 2;
      const r = unit * (radius + amp * Math.cos(petals * a + turn));
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    // 由宽到窄叠几笔，刻痕的边缘是缓坡而不是断崖
    for (const width of [0.018, 0.013, 0.008]) {
      ctx.lineWidth = width * unit;
      ctx.strokeStyle = `rgba(0,0,0,${depth})`;
      ctx.stroke();
    }
  };
  const strands = 3;
  for (let i = 0; i < strands; i++) {
    rosette(0.73, 0.075, 16, (i / strands) * Math.PI * 2, 0.2);
  }
  for (const radius of [0.52, 0.56, 0.6]) rosette(radius, 0, 1, 0, 0.22);
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

/** 凹凸在屏幕上细到采样不足时逐渐抹平：远看、侧看都不会闪烁。 */
function fadeFineBumps(material: MeshPhysicalMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      ShaderChunk.normal_fragment_maps.replace(
        "dHdxy_fwd()",
        `dHdxy_fwd() * (1.0 - smoothstep(0.004, 0.012,
          max(length(dFdx(vBumpMapUv)), length(dFdy(vBumpMapUv)))))`,
      ),
    );
  };
}

/** 用平面坐标重写 UV，让花纹正投影在币面上。 */
function planarUv(geometry: BufferGeometry): BufferGeometry {
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) / 2 + 0.5;
    uv[i * 2 + 1] = position.getZ(i) / 2 + 0.5;
  }
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  return geometry;
}

function faceGeometry(): BufferGeometry {
  const profile = [
    [0.0001, FIELD],
    [0.5, FIELD],
    [0.865, FIELD],
    [0.885, H - 0.006],
    [0.895, H],
    [0.955, H],
    [0.975, H - 0.006],
    [0.985, H - 0.018],
  ].map(([x = 0, y = 0]) => new Vector2(x, y));
  return planarUv(new LatheGeometry(profile, SEGMENTS));
}

/** 齿边：逐齿的真实几何，高光扫过时会一粒一粒地闪。 */
function reededEdge(): BufferGeometry {
  const teeth = 150;
  const steps = teeth * 4;
  const y = H - 0.018;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = i % 4 < 2 ? 1 : 0.982;
    positions.push(Math.cos(a) * r, y, Math.sin(a) * r, Math.cos(a) * r, -y, Math.sin(a) * r);
    const j = (i + 1) % steps;
    index.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const GLYPH_RADIUS = 0.4;
const STROKE = 0.052;

function ringGlyph(): BufferGeometry {
  const top = FIELD + 0.03;
  const bevel = 0.012;
  const profile = [
    [GLYPH_RADIUS - STROKE, FIELD],
    [GLYPH_RADIUS - STROKE, top - bevel],
    [GLYPH_RADIUS - STROKE + bevel, top],
    [GLYPH_RADIUS + STROKE - bevel, top],
    [GLYPH_RADIUS + STROKE, top - bevel],
    [GLYPH_RADIUS + STROKE, FIELD],
  ].map(([x = 0, y = 0]) => new Vector2(x, y));
  return new LatheGeometry(profile, 128);
}

function barGlyph(): BufferGeometry {
  const bevel = 0.012;
  const w = STROKE - bevel;
  const l = GLYPH_RADIUS;
  const shape = new Shape();
  shape.moveTo(-w, -l);
  shape.lineTo(-w, l);
  shape.absarc(0, l, w, Math.PI, 0, true);
  shape.lineTo(w, -l);
  shape.absarc(0, -l, w, 0, Math.PI, true);
  const geometry = new ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 16,
  });
  return geometry.rotateX(-Math.PI / 2).translate(0, FIELD, 0);
}

export class Coin {
  readonly object = new Group();
  readonly #bar: MeshPhysicalMaterial;
  readonly #ring: MeshPhysicalMaterial;

  constructor(textureSize: number) {
    const pattern = guilloche(textureSize);
    const metal = { metalness: 1, roughness: 0.27, color: 0xb9bac2 } as const;
    const faceMaterial = new MeshPhysicalMaterial({
      ...metal,
      bumpMap: pattern,
      bumpScale: 2.2,
      side: DoubleSide,
      clearcoat: 0.35,
      clearcoatRoughness: 0.3,
    });
    fadeFineBumps(faceMaterial);
    const edgeMaterial = new MeshPhysicalMaterial({
      ...metal,
      side: DoubleSide,
      flatShading: true,
    });
    pattern.wrapS = pattern.wrapT = RepeatWrapping;

    const face = faceGeometry();
    const head = new Mesh(face, faceMaterial);
    const tail = new Mesh(face, faceMaterial);
    tail.rotation.x = Math.PI;

    this.#bar = new MeshPhysicalMaterial({
      ...metal,
      roughness: 0.18,
      emissive: FIRE,
      side: DoubleSide,
    });
    this.#ring = new MeshPhysicalMaterial({
      ...metal,
      roughness: 0.18,
      emissive: MOON,
      side: DoubleSide,
    });
    const ring = new Mesh(ringGlyph(), this.#ring);
    ring.rotation.x = Math.PI;

    this.object.add(
      head,
      tail,
      new Mesh(reededEdge(), edgeMaterial),
      new Mesh(barGlyph(), this.#bar),
      ring,
    );
  }

  /** 两面符号各自的亮度。 */
  glow(ring: number, bar: number): void {
    this.#ring.emissiveIntensity = ring;
    this.#bar.emissiveIntensity = bar;
  }
}
