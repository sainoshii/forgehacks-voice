/** Деление звонков на части для перекрёстной проверки. */

export const FOLDS = 5;

/** `ru-scam-001` → `ru-scam` */
export const groupOf = (callId: string) => callId.split("-").slice(0, 2).join("-");

/** Переводы и близкие варианты одного сценария попадают в одну часть, иначе модель проверялась бы на знакомом. */
export function assignFolds(callIds: readonly string[], families: readonly string[][]): Map<string, number> {
  const inFamily = new Set(families.flat());
  const units = [...families, ...callIds.filter((id) => !inFamily.has(id)).map((id) => [id])];
  const sizes = Array.from({ length: FOLDS }, () => new Map<string, number>());
  const folds = new Map<string, number>();
  for (const unit of units) {
    // Туда, где меньше всего звонков тех же языков и видов
    const load = sizes.map((size) => unit.reduce((sum, id) => sum + (size.get(groupOf(id)) ?? 0), 0));
    const fold = load.indexOf(Math.min(...load));
    for (const id of unit) {
      folds.set(id, fold);
      sizes[fold].set(groupOf(id), (sizes[fold].get(groupOf(id)) ?? 0) + 1);
    }
  }
  return folds;
}
