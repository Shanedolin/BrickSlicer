/** Grams per cubic millimetre of PLA */
export const PLA_DENSITY = 0.00124

export function weight(grams: number): string {
  if (grams >= 1000) return `~${(grams / 1000).toFixed(2)} kg`
  return grams > 0 && grams < 1 ? '<1 g' : `~${Math.round(grams)} g`
}
