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

// The card wears the site's time-of-day palette (frontend/src/services/themeService.js: eight palettes, three hours each): the one on the sharer's screen when they
// pressed share, carried in the link as ?t=0..7. Same order as the site's palettes. paper = the palette's background, ink/mut = its text, acc = its accent (lightened
// where the palette's own accent is too dim to read on its background).
const LOOKS = [
  { name: 'Deep Night',   paper: '#08090B', ink: '#E8EBF0', mut: '#8F97A5', acc: '#9AA3B2', onAcc: '#111' },
  { name: 'Pre-dawn',     paper: '#0A0D14', ink: '#E6EAF5', mut: '#8C97B8', acc: '#7488C8', onAcc: '#0A0D14' },
  { name: 'First Light',  paper: '#DCE8F0', ink: '#12304A', mut: '#3F5C73', acc: '#1A4A6B', onAcc: '#fff' },
  { name: 'Morning',      paper: '#E4E0D6', ink: '#1C2E1E', mut: '#4E6050', acc: '#2C4A2E', onAcc: '#fff' },
  { name: 'Midday',       paper: '#FFEA61', ink: '#8B1A1A', mut: '#8A4A2A', acc: '#8B1A1A', onAcc: '#FFEA61' },
  { name: 'Afternoon',    paper: '#E8E2D8', ink: '#1A1612', mut: '#5A5148', acc: '#C4391A', onAcc: '#fff' },
  { name: 'Evening',      paper: '#2A1A4E', ink: '#FFF1D8', mut: '#D9B9CE', acc: '#FD9367', onAcc: '#2A1A4E' },
  { name: 'Late Evening', paper: '#1B1928', ink: '#ECE8F5', mut: '#A9A4C2', acc: '#B58BC7', onAcc: '#1B1928' },
];
// Which palette it is right now (London time, the same 3-hour slots the site uses).
export const slotNow = () => {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/London' }).format(new Date()));
  return Math.min(7, Math.floor(hour / 3));
};
export const cleanSlot = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 7 ? n : slotNow(); };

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

export async function renderShareCard(post, slot) {
  const look = LOOKS[cleanSlot(slot)];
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
      h('div', { position: 'absolute', right: 34, bottom: 34, width: 104, height: 104, borderRadius: 52, background: look.acc, color: look.onAcc, alignItems: 'center', justifyContent: 'center' },
        { type: 'div', props: { style: { display: 'flex', width: 0, height: 0, marginLeft: 8, borderLeft: `36px solid ${look.onAcc}`, borderTop: '22px solid transparent', borderBottom: '22px solid transparent' } } })),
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
export function sharePageHtml(post, base, slot) {
  const artist = artistOf(post);
  const title = [artist, post.title].filter(Boolean).join(' – ');
  const quote = quoteOf(post);
  const where = post.feed_owner ? `№${post.feedNumber ?? post.id} on ${post.feed_owner}’s feed` : `Post ${post.feedNumber ?? post.id}`;
  const desc = cut(quote ? `${where} · “${quote}”` : `${where} on Chewing the Ceiling`, 200);
  const url = `${base}/p/${post.id}`;
  const t = cleanSlot(slot);
  const img = `${base}/api/share/${post.id}.jpg?t=${t}`;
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
