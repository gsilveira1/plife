/**
 * The query string of an API call (finding R-A12: one copy for all the feature `api.ts` files). The keys
 * keep the order of `params`. An `undefined`, `null`, or empty value is not sent, so the API applies its
 * default. Returns `''` when no value is sent, else the text with its leading `?`.
 */
export function queryString(
  params: Readonly<Record<string, string | number | boolean | null | undefined>>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
