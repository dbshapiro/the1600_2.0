import type { Season } from "@/generated/prisma/enums";

export const SEASONS: Season[] = ["FALL", "WINTER", "SPRING", "SUMMER"];

export function seasonLabel(s: Season) {
  return s.charAt(0) + s.slice(1).toLowerCase();
}

export function editionLabel(season: Season, year: number) {
  return `${seasonLabel(season)} ${year}`;
}

export function editionSlug(season: Season, year: number) {
  return `${season.toLowerCase()}-${year}`;
}

/**
 * Within a school year, the order is Fall → Winter → Spring → Summer.
 * Sort key so newer editions sort higher. Fall 2024 < Winter 2025 < Spring 2025.
 * (Winter/Spring/Summer of year Y belong to the school year that started in Fall Y-1.)
 */
export function editionSortKey(season: Season, year: number) {
  const schoolYearStart = season === "FALL" ? year : year - 1;
  return schoolYearStart * 10 + SEASONS.indexOf(season);
}

/**
 * Parse free text like "2025 Winter Edition", "Winter 25", "spring 2025" or "Fall '24".
 * Returns null if no season + year can be found.
 */
export function parseEdition(text: string): { season: Season; year: number } | null {
  const m = text.match(/\b(fall|autumn|winter|spring|summer)\b/i);
  if (!m) return null;
  const word = m[1].toLowerCase();
  const season = (word === "autumn" ? "FALL" : word.toUpperCase()) as Season;
  const y4 = text.match(/\b(19|20)\d{2}\b/);
  if (y4) return { season, year: Number(y4[0]) };
  const y2 = text.match(/(?:^|[\s'‘’])(\d{2})\b/);
  if (y2) return { season, year: 2000 + Number(y2[1]) };
  return null;
}
