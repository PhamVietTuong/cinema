const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a legacy `/movies/:id` route param (a GUID) rather than a friendly slug. */
export function isLegacyMovieId(value: string): boolean {
  return GUID_PATTERN.test(value);
}

/**
 * Router commands for a movie's detail page, keyed by its (backend-authoritative) slug. The slug is
 * optional on the generated DTO, so a missing one falls back to the movie list rather than routing
 * to `/movies/undefined`.
 */
export function movieDetailCommands(slug: string | undefined): string[] {
  return slug ? ['/movies', slug] : ['/movies'];
}

/** Same URL as `movieDetailCommands`, as a path string (for `returnUrl` and `Location.replaceState`). */
export function movieDetailUrl(slug: string | undefined): string {
  return movieDetailCommands(slug).join('/');
}

// ── Poster hint ───────────────────────────────────────────────────────────────
// A clicked movie card leaves its poster URL here so the detail page can paint a placeholder hero
// while the movie loads. That gives the router's poster -> hero view transition a target on the
// first visit (the real hero only exists once the data arrives). Expires fast so a stale hint
// never shows up for an unrelated visit.
let _posterHint: { url: string; at: number } | null = null;

export function setPosterHint(url: string): void {
  _posterHint = { url, at: Date.now() };
}

export function getPosterHint(): string | null {
  return _posterHint && Date.now() - _posterHint.at < 5000 ? _posterHint.url : null;
}
