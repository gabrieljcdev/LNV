// A live set's DJ on Discogs (30 Nov 2026, gabriel: "live sets need to query Discogs and fill the artist's discography, labels etc.").
// A set never has a Discogs release of its own, so its DJ used to be a bare name: no artist id, so the artist drawer had no discography and no labels.
// Here the DJ's name is matched to ONE Discogs artist (services/artistLookup.js: exactly one artist of that exact name, otherwise no match, never a guess)
// and the id is saved on the post (post_artists.discogs_artist_id). The artist's labels are worked out from their Discogs releases (the same cached list the
// artist drawer uses), and shown on the set, not written onto it: the set is not on a label.
import db from '../db/database.js';
import { resolveArtistName } from './artistLookup.js';
import { getArtistReleases } from './discogsService.js';

const tidy = s => String(s || '').replace(/\s*\(\d+\)\s*$/, '').trim();

/** The labels an artist's releases are most often on: [{ name, count }], best first. */
export function topLabels(releases = [], n = 3) {
  const counts = new Map();
  for (const r of releases) {
    for (const name of new Set(String(r.label || '').split(',').map(tidy).filter(Boolean))) {
      if (/^not on label/i.test(name)) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([name, count]) => ({ name, count }));
}

/** Match a DJ name on Discogs and read their first page of releases (cached). { id, labels } (id null when there is no single exact match). */
export async function djDiscogs(name) {
  const r = await resolveArtistName(name);
  if (!r.id) return { id: null, labels: [], status: r.status };
  let labels = [];
  try { labels = topLabels((await getArtistReleases(r.id, 1)).releases); } catch { /* releases are fetched again when the drawer opens */ }
  return { id: r.id, labels, status: 'ok' };
}

/** The labels for a post's card, from the releases list already in the cache (no network: this runs when posts are read). */
export function djLabelsCached(artistId) {
  if (!artistId) return [];
  try {
    const row = db.prepare('SELECT data FROM discogs_cache WHERE cache_key = ?').get(`artist-releases:v3:${Number(artistId)}:1`);
    return row ? topLabels(JSON.parse(row.data).releases) : [];
  } catch { return []; }
}
