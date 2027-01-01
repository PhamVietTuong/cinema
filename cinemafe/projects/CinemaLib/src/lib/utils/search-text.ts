/** Option lists at least this long get a search box in their dropdown (`cl-select-search`, `cl-filter-pills`). */
export const SEARCHABLE_FROM = 8;

/** Case- and accent-insensitive form of a text, so "da nang" finds "Đà Nẵng". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/** True when every word of `query` occurs in `text`, in any order, ignoring case and accents. An empty query matches all. */
export function matchesSearch(text: string, query: string): boolean {
  const folded = foldText(text);
  return foldText(query).split(/\s+/).filter(Boolean).every(word => folded.includes(word));
}
