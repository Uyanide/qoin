import "./style.css";
import { Beacon } from "./fate/beacon";
import { castFate } from "./fate/cast";
import { Tremor } from "./fate/tremor";
import { attachHand } from "./ritual/hand";
import { Ritual, type Witness } from "./ritual/ritual";
import { Sound } from "./sound/sound";
import { wobbleBeats } from "./stage/gl/motion";
import type { Stage } from "./stage/stage";

async function raiseStage(host: HTMLElement): Promise<Stage> {
  const canvas = document.createElement("canvas");
  try {
    if (!document.createElement("canvas").getContext("webgl2")) throw new Error("no webgl2");
    const { GlStage } = await import("./stage/gl/glStage");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    host.append(canvas);
    const stage = new GlStage({ canvas, calm });
    // 显存被系统收回后重新来过即可：这里没有任何需要保存的状态
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => location.reload());
    return stage;
  } catch {
    canvas.remove();
    const { CssStage } = await import("./stage/css/cssStage");
    return new CssStage(host);
  }
}

/** 把当前状态映射到页面：标签页图标、读屏器播报、触觉。 */
function herald(altar: HTMLElement, status: HTMLElement, icon: HTMLLinkElement): Witness {
  const resting = icon.href;
  return {
    onPhase(phase, { fate }) {
      altar.dataset.phase = phase;
      if (phase === "gather") {
        delete altar.dataset.bit;
        status.textContent = "";
        icon.href = resting;
      }
      if (phase === "aloft") navigator.vibrate?.(18);
      if (phase === "reveal" && fate) {
        altar.dataset.bit = String(fate.bit);
        altar.dataset.witnessed = String(fate.witnessed);
        status.textContent = String(fate.bit);
        icon.href = resting.replace(/coin\.svg$/, `${fate.bit}.svg`);
      }
    },
    onImpact() {
      navigator.vibrate?.([45, 70, 22, 50, 14, 34, 10, 22, 8]);
    },
  };
}

async function main(): Promise<void> {
  const altar = document.querySelector<HTMLButtonElement>("#altar");
  const status = document.querySelector<HTMLElement>("#status");
  const icon = document.querySelector<HTMLLinkElement>("link[rel=icon]");
  if (!altar || !status || !icon) return;

  const tremor = new Tremor();
  const beacon = new Beacon();
  void beacon.calibrate();

  const stage = await raiseStage(altar);
  const ritual = new Ritual({
    stage,
    cast: () => castFate({ tremor: tremor.drain(), beacon: (signal) => beacon.next(signal) }),
    witnesses: [
      herald(altar, status, icon),
      new Sound(wobbleBeats()),
      { onPhase: (phase) => phase === "gather" && void beacon.calibrate() },
    ],
  });
  attachHand(altar, { ritual, tremor, stage });
  altar.dataset.phase = ritual.phase;
}

void main();
