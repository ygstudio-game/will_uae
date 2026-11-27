import { PersonData } from "@/types/owa";

/**
 * Deduplicates persons for dropdowns (by id, emiratesId, passportNumber),
 * preferring records with an Emirates ID / richer metadata so each person appears only once.
 */
export function getUniqueSelectablePersons(
  persons: PersonData[],
  excludePersonId?: string | null
): PersonData[] {
  const result: PersonData[] = [];
  const seenIds = new Set<string>();
  const seenEids = new Set<string>();
  const seenPassports = new Set<string>();

  // Sort so records with Emirates ID & Passport come first
  const sorted = [...persons].sort((a, b) => {
    const scoreA = (a.emiratesId ? 2 : 0) + (a.passportNumber ? 1 : 0);
    const scoreB = (b.emiratesId ? 2 : 0) + (b.passportNumber ? 1 : 0);
    return scoreB - scoreA;
  });

  for (const p of sorted) {
    if (!p.fullName?.trim()) continue;
    if (excludePersonId && p.id === excludePersonId) continue;
    if (seenIds.has(p.id)) continue;

    const eid = p.emiratesId?.trim().toLowerCase();
    const pp = p.passportNumber?.trim().toLowerCase();
    if (eid && seenEids.has(eid)) continue;
    if (pp && seenPassports.has(pp)) continue;

    seenIds.add(p.id);
    if (eid) seenEids.add(eid);
    if (pp) seenPassports.add(pp);
    result.push(p);
  }

  return result;
}

