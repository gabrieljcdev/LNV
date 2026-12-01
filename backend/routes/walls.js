import express from 'express';
import db from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { firstFriend } from '../services/authService.js';
import { notify } from '../services/notifications.js';
import { showcaseOf, setShowcase, userByName, wallStats, inCommon, profileOf, newShareToken, favouritesOf, setFavourite, laterOf, setLater, introductionsFor, introReason } from '../services/collectionsService.js';

// Walls (2026-10-03): every user's public profile feed — the posts they
// made, readable by anyone (posts: GET /posts?wall=<username>). Following
// someone keeps their wall a click away. (Collaboration lives in playlists:
// friends are invited to add tracks there.)
const router = express.Router();

// ── following (2026-10-03) ────────────────────────────────────────────────────
// The people you follow, with how many posts are on their walls and when
// the latest went up.
router.get('/me/following', requireAuth, (req, res, next) => {
  try {
    // Counts include posts they joined (also posted by).
    const rows = db.prepare(`SELECT u.id, u.username, f.created_at AS since
      FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ?`).all(req.user.id)
      .map(r => ({ ...r, ...wallStats(r.id) }))
      .sort((a, b) => (b.latest || '').localeCompare(a.latest || ''));
    res.json({ following: rows });
  } catch (err) { next(err); }
});

router.post('/:username/follow', requireAuth, (req, res, next) => {
  try {
    const u = userByName(req.params.username);
    if (!u) return res.status(404).json({ error: 'No such user.' });
    if (u.id === req.user.id) return res.status(400).json({ error: 'That’s you.' });
    const made = db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)').run(req.user.id, u.id).changes;
    if (made) notify(u.id, 'follow', { actorId: req.user.id });
    res.json({ following: true });
  } catch (err) { next(err); }
});

router.delete('/:username/follow', requireAuth, (req, res, next) => {
  try {
    const u = userByName(req.params.username);
    if (u) db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(req.user.id, u.id);
    res.json({ following: false });
  } catch (err) { next(err); }
});

// ── introductions (alpha, 2026-10-05) ────────────────────────────────────────
// People my feed suggests you follow (collectionsService introductionsFor).
// The reasons last handed out are remembered so "seen" can log them.
const lastReasons = new Map(); // viewer id -> Map(username -> reason)
router.get('/me/introductions', requireAuth, (req, res, next) => {
  try {
    const out = introductionsFor(req.user.id);
    lastReasons.set(req.user.id, new Map(out.items.map(i => [i.username, introReason(i)])));
    res.json(out);
  } catch (err) { next(err); }
});
// The card came on screen: log it (once a day per person at most).
router.post('/me/introductions/:username/seen', requireAuth, (req, res, next) => {
  try {
    const u = userByName(req.params.username);
    const reason = lastReasons.get(req.user.id)?.get(u?.username);
    if (u && reason != null && !db.prepare("SELECT 1 FROM intro_shown WHERE viewer_id = ? AND target_id = ? AND shown_at > datetime('now', '-1 day')").get(req.user.id, u.id)) {
      db.prepare('INSERT INTO intro_shown (viewer_id, target_id, reason) VALUES (?, ?, ?)').run(req.user.id, u.id, reason);
    }
    res.json({ ok: true });
  } catch (err) { next(err); }
});
// × — never introduce this person to you again (DELETE undoes it).
router.post('/me/introductions/:username/dismiss', requireAuth, (req, res, next) => {
  try {
    const u = userByName(req.params.username);
    if (!u) return res.status(404).json({ error: 'No such user.' });
    db.prepare('INSERT OR IGNORE INTO intro_dismissals (user_id, target_id) VALUES (?, ?)').run(req.user.id, u.id);
    res.json({ dismissed: true });
  } catch (err) { next(err); }
});
router.delete('/me/introductions/:username/dismiss', requireAuth, (req, res, next) => {
  try {
    const u = userByName(req.params.username);
    if (u) db.prepare('DELETE FROM intro_dismissals WHERE user_id = ? AND target_id = ?').run(req.user.id, u.id);
    res.json({ dismissed: false });
  } catch (err) { next(err); }
});
// Your setting: on/off, and the people you said no to.
const introSettings = userId => ({
  off: !!db.prepare('SELECT intros_off FROM users WHERE id = ?').get(userId)?.intros_off,
  dismissed: db.prepare('SELECT u.username FROM intro_dismissals d JOIN users u ON u.id = d.target_id WHERE d.user_id = ? ORDER BY d.created_at DESC').all(userId).map(r => r.username),
});
router.get('/me/introductions/settings', requireAuth, (req, res, next) => {
  try { res.json(introSettings(req.user.id)); } catch (err) { next(err); }
});
router.put('/me/introductions/settings', requireAuth, (req, res, next) => {
  try {
    db.prepare('UPDATE users SET intros_off = ? WHERE id = ?').run(req.body?.off ? 1 : 0, req.user.id);
    res.json(introSettings(req.user.id));
  } catch (err) { next(err); }
});

// Whose wall the front page is (2026-10-05): the first friend's — named on
// the welcome card signed-out visitors see first.
router.get('/front', (req, res, next) => {
  try { res.json({ username: firstFriend()?.username || null }); } catch (err) { next(err); }
});

// What you and a wall's owner both post (alpha, 2026-10-05): shared records,
// artists and labels, rarest first (services/collectionsService.js inCommon).
router.get('/:username/common', requireAuth, (req, res, next) => {
  try {
    const owner = userByName(req.params.username);
    if (!owner) return res.status(404).json({ error: 'No such person.' });
    if (owner.id === req.user.id) return res.json({ self: true });
    res.json(inCommon(req.user.id, owner.id));
  } catch (err) { next(err); }
});

// Profiles (2026-10-05) — the wall's card (collectionsService profileOf).
// Public; signed in you also get who connects you, or, on your own, the
// editing choices and your private numbers.
router.get('/:username/profile', (req, res, next) => {
  try {
    const owner = userByName(req.params.username);
    if (!owner) return res.status(404).json({ error: 'No such person.' });
    res.json(profileOf(owner.id, req.user?.id || null));
  } catch (err) { next(err); }
});

// Your bio (up to 280 characters).
router.patch('/me/profile', requireAuth, (req, res, next) => {
  try {
    const bio = String(req.body?.bio ?? '').replace(/\s+/g, ' ').trim().slice(0, 280);
    db.prepare('UPDATE users SET bio = ? WHERE id = ?').run(bio || null, req.user.id);
    res.json({ bio });
  } catch (err) { next(err); }
});

// The profile showcase box (1 Dec 2026): show or hide it from visitors, and which panels. PUT { on?, panels?: { recent?, shelf? } } -> the saved choice.
router.put('/me/showcase', requireAuth, (req, res, next) => {
  try { res.json(setShowcase(req.user.id, req.body || {})); } catch (err) { next(err); }
});

// Your favourites (2026-10-06): ♥ by an artist's, label's or channel's name.
router.get('/me/favourites', requireAuth, (req, res, next) => {
  try { res.json(favouritesOf(req.user.id)); } catch (err) { next(err); }
});
// For later (2026-10-22): a private bookmark list (artists, labels, channels), newest first.
// GET /me/later -> { items: [{ kind, name, created_at }] };  PUT /me/later { kind, name, on } -> the same list.
router.get('/me/later', requireAuth, (req, res, next) => {
  try { res.json({ items: laterOf(req.user.id) }); } catch (err) { next(err); }
});
router.put('/me/later', requireAuth, (req, res, next) => {
  try {
    const { kind, name, on } = req.body || {};
    if (!setLater(req.user.id, kind, name, !!on)) return res.status(400).json({ error: 'Save an artist, label or channel for later.' });
    res.json({ items: laterOf(req.user.id) });
  } catch (err) { next(err); }
});
router.put('/me/favourites', requireAuth, (req, res, next) => {
  try {
    const { kind, name, on } = req.body || {};
    if (!setFavourite(req.user.id, kind, name, !!on)) return res.status(400).json({ error: 'Favourite an artist, label or channel.' });
    res.json(favouritesOf(req.user.id));
  } catch (err) { next(err); }
});

// Show one of your playlists on your profile, or hide it. Shown means
// readable by its share link, so one is made if it has none.
router.put('/me/playlists/:id', requireAuth, (req, res, next) => {
  try {
    const p = db.prepare('SELECT * FROM playlists WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
    if (!p) return res.status(404).json({ error: 'Playlist not found.' });
    if (p.kind === 'collection' || p.kind === 'wantlist') return res.status(400).json({ error: 'Your Discogs lists are private for now — showing them on your profile isn’t switched on yet.' });
    const shown = !!req.body?.shown;
    if (shown && !p.share_token) db.prepare('UPDATE playlists SET share_token = ? WHERE id = ?').run(newShareToken(), p.id);
    db.prepare('UPDATE playlists SET on_profile = ? WHERE id = ?').run(shown ? 1 : 0, p.id);
    res.json({ shown });
  } catch (err) { next(err); }
});

// A wall's header: whose it is, how many posts, whether you follow it.
// Also how /u/<name> (the wall's address, 2026-10-22) is resolved: the name is matched without regard to case, `username` is the real
// spelling and `path` the address to show, so /u/AMY can be tidied to /u/amy; an unknown name is a 404 for the page to say "no such person".
router.get('/:username', (req, res, next) => {
  try {
    const owner = userByName(req.params.username);
    if (!owner) return res.status(404).json({ error: 'No such person.' });
    const me = req.user?.id || null;
    const isOwner = me === owner.id;
    const profile = db.prepare('SELECT display_name, avatar_url FROM users WHERE id = ?').get(owner.id);
    res.json({
      user_id: owner.id, username: owner.username,
      path: `/u/${encodeURIComponent(owner.username)}`, exact: owner.username === req.params.username,
      display_name: profile?.display_name || null, avatar_url: profile?.avatar_url || null,
      post_count: wallStats(owner.id).post_count,
      is_owner: isOwner,
      following: !!(me && db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(me, owner.id)),
      follower_count: db.prepare('SELECT COUNT(*) c FROM follows WHERE followee_id = ?').get(owner.id).c,
    });
  } catch (err) { next(err); }
});

export default router;
