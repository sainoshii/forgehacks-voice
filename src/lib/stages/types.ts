/** Стадии телефонного мошенничества и вид требования. */

export const DEMANDS = ["demand_code", "demand_money", "demand_access"] as const;
export type Demand = (typeof DEMANDS)[number];

export const STAGE_LABELS = ["contact", "intimidation", "isolation", ...DEMANDS] as const;
export type StageLabel = (typeof STAGE_LABELS)[number];

/** Стадии по порядку развития звонка; вид требования здесь не различается. */
export const STAGES = ["contact", "intimidation", "isolation", "demand"] as const;
export type Stage = (typeof STAGES)[number];

/** Чего ждать дальше: знакомство уже позади, поэтому его здесь нет. */
export const NEXT_STEPS = ["intimidation", "isolation", "demand"] as const;
export type NextStep = (typeof NEXT_STEPS)[number];

export const isDemand = (label: StageLabel): label is Demand => (DEMANDS as readonly string[]).includes(label);
export const stageOf = (label: StageLabel): Stage => (isDemand(label) ? "demand" : label);

/** Размеченная реплика. Пустой `stages` — обычная речь или ответ жертвы. */
export interface LabelledSegment {
  callId: string;
  index: number;
  text: string;
  stages: StageLabel[];
  disputed?: boolean;
}

export const CALL_LANGUAGES = ["ru", "kk", "en"] as const;
export type CallLanguage = (typeof CALL_LANGUAGES)[number];
