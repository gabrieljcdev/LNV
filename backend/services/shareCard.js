// The share card (29 Nov 2026, gabriel: "when I share a link to WhatsApp or Discord or a text I want the share card to appear"): a 1200x630 picture of a post —
// its cover, number, artist, title and the poster's line — made on the server, and the little web page (/p/<id>) that carries it to link previews.
// Made with satori (a layout engine that draws to SVG) and resvg (SVG to PNG); the font files ship with the @fontsource/barlow package, so nothing
// has to be installed on the server's system.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import fetch from 'node-fetch';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import jpeg from 'jpeg-js';

const require = createRequire(import.meta.url);
const fontDir = require.resolve('@fontsource/barlow/package.json').replace(/package\.json$/, 'files/');
const font = (w) => fs.readFileSync(`${fontDir}barlow-latin-${w}-normal.woff`);
let fonts = null;
const getFonts = () => fonts || (fonts = [
  { name: 'Barlow', data: font(400), weight: 400, style: 'normal' },
  { name: 'Barlow', data: font(600), weight: 600, style: 'normal' },
  { name: 'Barlow', data: font(700), weight: 700, style: 'normal' },
]);

// A few looks (paper, ink, accent, mid), taken by the post's number so a feed of cards has some variety. Every pair passes 4.5:1.
const LOOKS = [
  { paper: '#eceefa', ink: '#16193a', mut: '#555a7d', acc: '#ff8a5b' },
  { paper: '#f1ede2', ink: '#25301f', mut: '#5f6a54', acc: '#d9772b' },
  { paper: '#1b2150', ink: '#f2f3ff', mut: '#b8bde6', acc: '#ff8a5b' },
  { paper: '#3a1f17', ink: '#fbf1ea', mut: '#dcbfae', acc: '#e8985f' },
  { paper: '#1f3b27', ink: '#eff6ee', mut: '#b5cdb9', acc: '#e0b341' },
  { paper: '#f6e8d9', ink: '#3a1f17', mut: '#7a5a4a', acc: '#c4501b' },
];

const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter(c => c !== null && c !== undefined && c !== false) } });
const txt = (style, s) => ({ type: 'div', props: { style: { display: 'flex', ...style }, children: String(s) } });

const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/[\s,.;:-]+$/, '') + '…' : s; };

export function artistOf(post) { return post.artists?.[0]?.artist_name || post.artists?.[0]?.name || post.artist_name || ''; }
export function coverOf(post) { return post.cover_image || post.thumb_image || ''; }
export function quoteOf(post) { return String(post.post_title || post.notes || '').replace(/\s+/g, ' ').trim(); }

// The cover as a data URI satori can draw, or null (no cover, a slow or odd server, a format satori can't read).
async function coverData(url) {
  if (!/^https:\/\//i.test(url || '')) return null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'ChewingTheCeiling/1.0 (share card)' } });
    clearTimeout(t);
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(jpeg|png|gif)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 6_000_000) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

export async function renderShareCard(post) {
  const look = LOOKS[Number(post.id) % LOOKS.length];
  const num = String(post.feedNumber ?? post.id);
  const artist = cut(artistOf(post), 40);
  const title = cut(post.title, 120);
  const quote = cut(quoteOf(post), 110);
  const live = post.post_type === 'livemix';
  const kind = live ? 'live set' : (post.post_type && post.post_type !== 'album' ? post.post_type : 'album');
  const when = (() => { const d = new Date(String(post.created_at || '').replace(' ', 'T') + 'Z'); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); })();
  const cover = await coverData(coverOf(post));
  const titleSize = title.length > 80 ? 34 : title.length > 60 ? 40 : title.length > 36 ? 52 : 64;

  const art = cover
    ? { type: 'img', props: { src: cover, width: 630, height: 630, style: { width: 630, height: 630, objectFit: 'cover' } } }
    : h('div', { width: 630, height: 630, background: `linear-gradient(160deg, ${look.acc}, ${look.paper})` });

  const tree = h('div', { width: 1200, height: 630, background: look.paper, color: look.ink, fontFamily: 'Barlow' },
    h('div', { position: 'relative', width: 630, height: 630 },
      art,
      h('div', { position: 'absolute', left: 0, top: 0, width: 630, height: 630, background: 'rgba(6,8,24,0.18)' }),
      h('div', { position: 'absolute', right: 34, bottom: 34, width: 104, height: 104, borderRadius: 52, background: look.acc, color: '#111', alignItems: 'center', justifyContent: 'center' },
        { type: 'div', props: { style: { display: 'flex', width: 0, height: 0, marginLeft: 8, borderLeft: '36px solid #111', borderTop: '22px solid transparent', borderBottom: '22px solid transparent' } } })),
    h('div', { flexDirection: 'column', width: 474, height: 546, margin: '44px 48px 40px 48px', justifyContent: 'space-between' },
      h('div', { flexDirection: 'column' },
        h('div', { justifyContent: 'space-between', alignItems: 'flex-start' },
          txt({ fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }, 'chewing the ceiling'),
          h('div', { flexDirection: 'column', alignItems: 'flex-end' },
            txt({ fontSize: 120, fontWeight: 700, lineHeight: 0.9, letterSpacing: -4 }, num),
            txt({ fontSize: 17, fontWeight: 600, letterSpacing: 2.5, textTransform: 'uppercase', color: look.mut, marginTop: 6 }, kind + (when ? ` · ${when}` : '')),
            post.feed_owner ? txt({ fontSize: 19, fontWeight: 700, color: look.ink, marginTop: 10, borderBottom: `3px solid ${look.acc}` }, `${cut(post.feed_owner, 22)}’s feed`) : null)),
        artist ? txt({ fontSize: 26, fontWeight: 600, color: look.mut, marginTop: 28 }, artist) : null,
        txt({ fontSize: titleSize, fontWeight: 700, lineHeight: 1.04, letterSpacing: -1.2, marginTop: 6 }, title)),
      h('div', { flexDirection: 'column' },
        quote ? txt({ fontSize: 24, lineHeight: 1.35, color: look.ink, fontWeight: 400 }, `“${quote}”`) : null,
        txt({ fontSize: 20, fontWeight: 700, color: look.ink, marginTop: quote ? 18 : 0, borderBottom: `3px solid ${look.acc}`, alignSelf: 'flex-start' }, 'chewingtheceiling.com'))));

  const svg = await satori(tree, { width: 1200, height: 630, fonts: getFonts() });
  // JPEG, not PNG: a photo makes a 400 KB PNG, and some apps (WhatsApp) drop preview pictures over about 300 KB.
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render();
  return jpeg.encode({ data: r.pixels, width: r.width, height: r.height }, 82).data;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The /p/<id> page: link previews read its tags; people are sent straight on to the post.
export function sharePageHtml(post, base) {
  const artist = artistOf(post);
  const title = [artist, post.title].filter(Boolean).join(' – ');
  const quote = quoteOf(post);
  const where = post.feed_owner ? `№${post.feedNumber ?? post.id} on ${post.feed_owner}’s feed` : `Post ${post.feedNumber ?? post.id}`;
  const desc = cut(quote ? `${where} · “${quote}”` : `${where} on Chewing the Ceiling`, 200);
  const url = `${base}/p/${post.id}`;
  const img = `${base}/api/share/${post.id}.jpg`;
  const go = `/?${post.feed_owner ? `feed=${encodeURIComponent(post.feed_owner)}&` : ''}post=${post.id}`; // opens the poster's feed, at the post
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(title)} · Chewing the Ceiling</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Chewing the Ceiling">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<meta http-equiv="refresh" content="0;url=${esc(go)}">
<link rel="canonical" href="${esc(url)}">
</head><body><script>location.replace(${JSON.stringify(go)})</script>
<p><a href="${esc(go)}">Open ${esc(title)} on Chewing the Ceiling</a></p></body></html>`;
}
