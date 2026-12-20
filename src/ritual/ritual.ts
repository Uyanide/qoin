import type { Fate } from "../fate/cast";
import type { Stage } from "../stage/stage";

/** 静候 → 聚拢 → 悬空 → 坠落 → 揭晓（→ 聚拢 …） */
export type Phase = "rest" | "gather" | "aloft" | "fall" | "reveal";

export interface Witness {
  onPhase?(phase: Phase, detail: { fate?: Fate; power?: number }): void;
  onImpact?(fate: Fate): void;
}

export interface RitualOptions {
  stage: Stage;
  cast: () => Promise<Fate>;
  witnesses: readonly Witness[];
  now?: () => number;
}

/** 按住越久抛得越高，但收益递减；轻点一下也算数。 */
export const powerOf = (heldMs: number) => 1 - Math.exp(-Math.max(0, heldMs) / 900);

export class Ritual {
  #phase: Phase = "rest";
  #pressedAt = 0;
  readonly #stage: Stage;
  readonly #cast: () => Promise<Fate>;
  readonly #witnesses: readonly Witness[];
  readonly #now: () => number;

  constructor({ stage, cast, witnesses, now = () => performance.now() }: RitualOptions) {
    this.#stage = stage;
    this.#cast = cast;
    this.#witnesses = witnesses;
    this.#now = now;
  }

  get phase(): Phase {
    return this.#phase;
  }

  press(): boolean {
    if (this.#phase !== "rest" && this.#phase !== "reveal") return false;
    this.#pressedAt = this.#now();
    this.#stage.gather();
    this.#enter("gather");
    return true;
  }

  /** 手势被系统打断：不抛，归于平静。 */
  cancel(): void {
    if (this.#phase !== "gather") return;
    this.#stage.rest();
    this.#enter("rest");
  }

  async release(): Promise<void> {
    if (this.#phase !== "gather") return;
    const power = powerOf(this.#now() - this.#pressedAt);
    this.#enter("aloft", { power });

    const [fate] = await Promise.all([this.#cast(), this.#stage.toss(power)]);

    const descent = this.#stage.fall(fate);
    this.#enter("fall", { fate });
    await descent.impact;
    for (const w of this.#witnesses) w.onImpact?.(fate);
    await descent.still;
    this.#enter("reveal", { fate });
  }

  #enter(phase: Phase, detail: { fate?: Fate; power?: number } = {}): void {
    this.#phase = phase;
    for (const w of this.#witnesses) w.onPhase?.(phase, detail);
  }
}
