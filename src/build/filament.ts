// The filament a layout's connectors add (owner decision 5, 2026-12-16: "show only the filament the connectors add, in
// grams from their volume. No print-time estimate"). Grams are volume × PLA's density; only connector material counts,
// never the part. Before a build the comparison reads build/preview's connectorVolume; after it, addedVolume. Pure
// (type imports only), so the main thread's layoutFacts can read it.
import type { BuildSummary } from './apply';

/** PLA, g/cm³. */
export const PLA_DENSITY = 1.24;
export const FILAMENT_SMALL = 'PLA, connectors only';

export const gramsOf = (mm3: number): number => (mm3 / 1000) * PLA_DENSITY;

/** "about 3 g": below 1 g `under 1 g`; whole grams below 100; steps of 5 g from 100. */
export function filamentText(mm3: number): string {
  const g = gramsOf(mm3);
  if (g < 1) return 'under 1 g';
  if (g < 99.5) return `about ${Math.round(g)} g`;
  return `about ${Math.round(g / 5) * 5} g`;
}

/** The volume a build added (mm³), the part's own excluded; null when a body was not solid. */
export function addedVolume(summary: Pick<BuildSummary, 'volumeBefore' | 'volumeAfter'>): number | null {
  if (summary.volumeBefore === null || summary.volumeAfter === null) return null;
  return summary.volumeAfter - summary.volumeBefore;
}
