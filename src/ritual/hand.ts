import type { Tremor } from "../fate/tremor";
import type { Stage } from "../stage/stage";
import type { Ritual } from "./ritual";

/** 手：把鼠标、触摸、笔、键盘和读屏器的操作，统一成「按住」与「松开」。 */
export function attachHand(
  altar: HTMLButtonElement,
  { ritual, tremor, stage }: { ritual: Ritual; tremor: Tremor; stage: Stage },
): void {
  let holding: number | "key" | null = null;

  const feel = (event: PointerEvent) => {
    // 合并事件里藏着比屏幕刷新率更细的抖动
    const samples = event.getCoalescedEvents?.() ?? [];
    for (const e of samples.length > 0 ? samples : [event]) {
      tremor.feel(e.clientX, e.clientY, e.pressure, e.timeStamp);
    }
    stage.aim((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
  };

  altar.addEventListener("pointerdown", (event) => {
    feel(event);
    if (holding !== null || event.button !== 0 || !ritual.press()) return;
    holding = event.pointerId;
    altar.setPointerCapture(event.pointerId);
  });
  altar.addEventListener("pointermove", feel);
  altar.addEventListener("pointerup", (event) => {
    feel(event);
    if (holding !== event.pointerId) return;
    holding = null;
    void ritual.release();
  });
  altar.addEventListener("pointercancel", (event) => {
    if (holding !== event.pointerId) return;
    holding = null;
    ritual.cancel();
  });

  const isTrigger = (event: KeyboardEvent) => event.code === "Space" || event.code === "Enter";
  addEventListener("keydown", (event) => {
    if (!isTrigger(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    tremor.feel(0, 0, 0, event.timeStamp);
    if (event.repeat || holding !== null || !ritual.press()) return;
    holding = "key";
  });
  addEventListener("keyup", (event) => {
    if (!isTrigger(event)) return;
    event.preventDefault();
    tremor.feel(0, 0, 1, event.timeStamp);
    if (holding !== "key") return;
    holding = null;
    void ritual.release();
  });
  addEventListener("blur", () => {
    if (holding !== "key") return;
    holding = null;
    ritual.cancel();
  });

  // 读屏器与开关控制只会发出 click，没有按住的概念
  altar.addEventListener("click", (event) => {
    if (event.detail !== 0 || holding !== null) return;
    tremor.feel(0, 0, 2, event.timeStamp);
    if (ritual.press()) void ritual.release();
  });

  altar.addEventListener("contextmenu", (event) => event.preventDefault());
}
