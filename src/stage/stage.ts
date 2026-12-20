import type { Fate } from "../fate/cast";

/** 落下的过程分两拍：触地，然后静止。 */
export interface Descent {
  impact: Promise<void>;
  still: Promise<void>;
}

/** 舞台只负责呈现，不知道结果从何而来；结果在 fall 时才第一次告诉它。 */
export interface Stage {
  /** 回到静候。 */
  rest(): void;
  /** 按住：聚拢。 */
  gather(): void;
  /** 松手：抛起。power ∈ [0, 1]。到达悬停、可以落下时兑现。 */
  toss(power: number): Promise<void>;
  /** 命运已定：落下。 */
  fall(fate: Fate): Descent;
  /** 指针位置，归一化到 [-1, 1]，y 向上。 */
  aim(x: number, y: number): void;
}
