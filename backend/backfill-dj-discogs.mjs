// One-off / re-runnable: match the DJ of every live set already up to their Discogs artist (see services/djProfile.js).
//
//   node backfill-dj-discogs.mjs            # DRY RUN: lists each set's DJ and what it would do, writes nothing
//   node backfill-dj-discogs.mjs --apply    # saves post_artists.discogs_artist_id where Discogs has exactly one artist of that exact name
//
// Safe to re-run: sets whose DJ already has an id are skipped, and a name that was already answered ("none" / "ambiguous") is not searched again
// for 30 days. One Discogs call about every 1.2 s: run it on the server (`sudo -u lnv LNV_DB_PATH=/var/lib/lnv/vinyl_crate.db node backfill-dj-discogs.mjs --apply`),
// never on the PC (the crawlers there share the Discogs token).
import db from './db/database.js';
import { djDiscogs } from './services/djProfile.js';

const APPLY = process.argv.includes('--apply');
const rows = db.prepare(`
  SELECT a.id AS row_id, a.post_id, a.artist_name, p.title
  FROM post_artists a JOIN posts p ON p.id = a.post_id
  WHERE p.post_type = 'livemix' AND p.is_spotlight = 0 AND a.discogs_artist_id IS NULL
  ORDER BY a.post_id`).all();
console.log(`${rows.length} live-set DJ names without a Discogs artist${APPLY ? '' : ' (dry run: add --apply to save matches)'}`);
const upd = db.prepare('UPDATE post_artists SET discogs_artist_id = ? WHERE id = ?');
let matched = 0, none = 0;
for (const r of rows) {
  try {
    const dj = await djDiscogs(r.artist_name);
    if (dj.id) { matched++; console.log(`#${r.post_id} ${r.artist_name} -> artist ${dj.id}  labels: ${dj.labels.map(l => l.name).join(', ') || '-'}`); if (APPLY) upd.run(dj.id, r.row_id); }
    else { none++; console.log(`#${r.post_id} ${r.artist_name} -> ${dj.status}`); }
  } catch (e) { console.log(`#${r.post_id} ${r.artist_name}: ${e.message}`); }
  await new Promise(r2 => setTimeout(r2, 1200));
}
console.log(`${matched} matched, ${none} left unmatched${APPLY ? ' (saved)' : ''}`);
