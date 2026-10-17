/** Parsers of the prescription texts of a sheet row. The client page and the trainer form share them. */

/** First integer of a prescription such as "8-12" or "até a falha". Null when there is none. */
export function parseRepsPrescription(reps: string): number | null {
  const match = /\d+/.exec(reps);
  return match ? Number(match[0]) : null;
}

/** First number of a load text such as "20kg" or "12,5 kg". Null when there is none. */
export function parseLoadPrescription(load: string | null): number | null {
  if (!load) return null;
  const match = /\d+(?:[.,]\d+)?/.exec(load);
  return match ? Number(match[0].replace(',', '.')) : null;
}
