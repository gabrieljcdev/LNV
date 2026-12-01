// Share links (29 Nov 2026): /p/<id> is the address a post's "share" button copies. People are sent straight on to the post, but link previews
// (WhatsApp, Discord, iMessage, Facebook, X...) read its tags and show the share card: /api/share/<id>.jpg (services/shareCard.js).
import express from 'express';
import db from '../db/database.js';
import { renderShareCard, sharePageHtml, cleanSlot } from '../services/shareCard.js';
import { wallNumberOf } from '../services/collectionsService.js';

export const imageRouter = express.Router();

// A public post, with just what the card and the page need. Spotlights are not posts.
function postForShare(id) {
  if (!Number.isInteger(id) || id < 1) return null;
  const p = db.prepare('SELECT id, user_id, wall_user_id, title, post_title, notes, post_type, cover_image, thumb_image, created_at FROM posts WHERE id = ? AND COALESCE(is_spotlight, 0) = 0').get(id);
  if (!p) return null;
  // Whose feed it sits on (the poster's), and its number there: a post's number depends on the feed, so a shared one says which.
  const owner = db.prepare('SELECT username FROM users WHERE id = ?').get(p.wall_user_id || p.user_id);
  p.feed_owner = owner?.username || null;
  p.feedNumber = (p.feed_owner && wallNumberOf(p.wall_user_id || p.user_id, id)) || p.id;
  p.artists = db.prepare('SELECT artist_name FROM post_artists WHERE post_id = ? LIMIT 1').all(id);
  return p;
}

// Made once, kept for a while: a few hundred cards at about 80 KB each. A card is redrawn if the post's words or cover change.
const cache = new Map();
const CACHE_MAX = 300;
let busy = 0;
const waiting = [];
async function render(post, slot) {
  const key = `${slot}|${post.id}|${post.feedNumber}|${post.feed_owner}|${post.title}|${post.post_title}|${post.notes}|${post.cover_image}|${post.artists[0]?.artist_name || ''}`;
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  while (busy >= 2) await new Promise(r => waiting.push(r)); // two cards at a time at most
  busy++;
  try {
    const buf = await renderShareCard(post, slot);
    cache.set(key, buf);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return buf;
  } finally { busy--; waiting.shift()?.(); }
}

imageRouter.get('/:id.jpg', async (req, res, next) => {
  try {
    const post = postForShare(Number(req.params.id));
    if (!post) return res.status(404).type('text/plain').send('No such post');
    const buf = await render(post, cleanSlot(req.query.t));
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' });
    res.send(buf);
  } catch (err) { next(err); }
});

export function sharePage(req, res, next) {
  try {
    const post = postForShare(Number(req.params.id));
    const base = (process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    if (!post) return res.redirect(302, '/');
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
    res.send(sharePageHtml(post, base, req.query.t));
  } catch (err) { next(err); }
}
