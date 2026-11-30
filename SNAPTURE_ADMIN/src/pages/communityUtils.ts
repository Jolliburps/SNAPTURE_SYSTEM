import type { Criterion } from './Community'

export function weightedScore(scores: (number | null)[], rubric: Criterion[]) {
  return scores.length === rubric.length && scores.every(s => s !== null)
    ? scores.reduce<number>((sum, score, i) => sum + (score || 0) / 5 * rubric[i].weight, 0)
    : null
}

const materialLabels: Record<string, string> = {
  pete_bottles: 'PETE bottles', hdpe_containers: 'HDPE containers', paper: 'Paper', cardboard: 'Cardboard',
  fabric_scraps: 'Fabric scraps', coconut_shells: 'Coconut shells', dry_untreated_wood_scraps: 'Wood scraps',
}
export function materialLabel(value: string) { return materialLabels[value] || value }
