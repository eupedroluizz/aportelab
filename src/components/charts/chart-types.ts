export interface AllocationChartItem {
  ticker: string;
  /** Current real allocation weight (%) — safe to show in Zen Mode. */
  actualPct: number;
  /** Target allocation weight (%) — safe to show in Zen Mode. */
  targetPct: number;
}

export interface GoalDeficitItem {
  ticker: string;
  /** Amount still missing to reach the goal (BRL). Masked in Zen Mode. */
  remainingToGoal: number;
  /** Percentage still missing to reach the goal (0–100). Zen-safe. */
  remainingPct: number;
}
