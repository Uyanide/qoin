import type { Fate } from "../../fate/cast";
import type { Descent, Stage } from "../stage";
import "./cssStage.css";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 没有 WebGL2 的设备看到的舞台：同一场仪式，只用 CSS 三维变换。 */
export class CssStage implements Stage {
  readonly #root = document.createElement("div");
  readonly #coin: HTMLElement;
  #turn = 0;

  constructor(host: HTMLElement) {
    this.#root.className = "css-stage";
    this.#root.innerHTML =
      '<i class="figure ring"></i><i class="figure line"></i>' +
      '<div class="coin"><b class="one"></b><b class="zero"></b></div>';
    this.#coin = this.#root.querySelector(".coin") as HTMLElement;
    host.append(this.#root);
    this.rest();
  }

  #beat(name: string): void {
    this.#root.dataset.beat = name;
  }

  #pose(transform: string, ms: number, easing: string): void {
    this.#coin.style.transition = `transform ${ms}ms ${easing}`;
    this.#coin.style.transform = transform;
  }

  rest(): void {
    this.#beat("rest");
    this.#pose(`translateY(0) scale(1) rotateX(${this.#turn}deg)`, 800, "ease-out");
  }

  gather(): void {
    this.#beat("gather");
    delete this.#root.dataset.bit;
    this.#pose(`translateY(3vmin) scale(0.86) rotateX(${this.#turn}deg)`, 1400, "ease-out");
  }

  async toss(power: number): Promise<void> {
    this.#beat("aloft");
    this.#turn += 360 * 5;
    const rise = 14 + power * 10;
    const pose = `translateY(${-rise}vmin) scale(1.15) rotateX(${this.#turn}deg)`;
    this.#pose(pose, 2000, "cubic-bezier(0.1, 0.7, 0.3, 1)");
    await wait(2100);
    this.#beat("hover");
  }

  fall({ bit }: Fate): Descent {
    this.#beat("fall");
    const end = bit === 1 ? 0 : 180;
    this.#turn = Math.ceil((this.#turn + 720 - end) / 360) * 360 + end;
    this.#pose(
      `translateY(0) scale(1) rotateX(${this.#turn}deg)`,
      900,
      "cubic-bezier(0.6, 0, 1, 0.8)",
    );
    const impact = wait(900);
    const still = impact.then(() => {
      this.#root.dataset.bit = String(bit);
      this.#beat("reveal");
      return wait(900);
    });
    return { impact, still };
  }

  aim(): void {}
}
