// The growing-grid profile (1 Dec 2026, gabriel: mockups 74-80). Behind ?profile=grid (remembered; ?profile=old goes back).
// An identity box on top, then two rows of boxes: hover or focus one and it grows (with its row), the last one stays open. The first box is the
// SHOWCASE: it scrolls itself through panels (latest posts, the shelf), a few seconds each; pick a panel to lock it; the owner chooses which panels
// visitors see, or hides the whole box (PUT /walls/me/showcase). The other boxes reuse the sections WallCard already builds, passed in as `boxes`.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { authHeaders, isLoggedIn } from '../lib/auth'
import { AddToPlaylistButton } from './Collect'
import TrackPlayer from './TrackPlayer'
import { playableTracks } from '../lib/collections'
import { queue, queueEmbed } from '../lib/queue'
import { toEmbedSrc } from '../lib/embeds'
import { SOURCE_NAME, useSourcePref } from '../lib/sources'
import { useDiscogsAccount } from '../lib/discogsAccount'
import { DiscogsConnect } from './DiscogsConnect'
import { useLayout } from '../context/LayoutContext'
import { Blk } from './Blocks'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api'
// The owner's showcase choice: { on?, panels?: { recent?, shelf? } }.
const profileApi = {
  showcase: async body => {
    const r = await fetch(`${API}/walls/me/showcase`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify(body) })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.')
    return data
  },
}

// Profile and drawer side by side (gabriel, 1 Dec 2026): the drawer is an overlay over the left 108 + 640 px, so when one opens and the profile
// is under it, the feed slides along until the profile's left edge sits at the drawer's right edge, and slides back when the drawer closes.
// The feed's sideways position is its #scroll-outer scrollTop (about 1.5 px of card movement per px of scrollTop), so the move is measured and trimmed once.
const DRAWER_RIGHT = () => 108 + Math.min(640, window.innerWidth - 108) + 8
// While it is beside the drawer the profile stays live (gabriel, 1 Dec 2026): no scrim over it, so a shelf cover can be clicked to swap the drawer to that record.
// Ways out: the drawer's ×, Esc, another playlist, or a hard scroll (a lot of wheel in a short time closes the drawer and carries on scrolling).
const HARD_SCROLL_PX = 900
function useBesideDrawer(ref, closeDrawer) {
  const closeRef = useRef(closeDrawer)
  useEffect(() => { closeRef.current = closeDrawer }) // read at call time, so a new function each render doesn't restart the effect below
  useEffect(() => {
    const so = document.getElementById('scroll-outer')
    const drawer = document.getElementById('lnv-drawer')
    if (!so || !drawer) return
    let saved = null, timer = null, active = false, acc = 0, accTimer = null
    const left = () => ref.current?.getBoundingClientRect().left ?? null
    const onWheel = e => {
      if (e.target.closest?.('#lnv-drawer')) return // the drawer's own list scrolls on its own
      acc += Math.abs(e.deltaX) + Math.abs(e.deltaY)
      clearTimeout(accTimer); accTimer = setTimeout(() => { acc = 0 }, 350)
      if (acc > HARD_SCROLL_PX) { acc = 0; closeRef.current?.() }
    }
    const apply = () => {
      const open = drawer.getAttribute('aria-hidden') === 'false'
      clearTimeout(timer)
      if (open && !active) {
        const l = left(), r = ref.current?.getBoundingClientRect().right
        if (l === null || r < 0 || l > window.innerWidth) return // the profile is not on screen: the drawer works as it always did
        active = true; acc = 0
        document.body.dataset.besideDrawer = '1'
        window.addEventListener('wheel', onWheel, { passive: true })
        if (l < DRAWER_RIGHT() - 4 && saved === null) {
          saved = so.scrollTop
          so.scrollTop = Math.max(0, so.scrollTop - (DRAWER_RIGHT() - l) / 1.5)
          timer = setTimeout(() => { const l2 = left(); if (l2 !== null && Math.abs(l2 - DRAWER_RIGHT()) > 6) so.scrollTop = Math.max(0, so.scrollTop - (DRAWER_RIGHT() - l2) / 1.5) }, 900)
        }
      } else if (!open && active) {
        active = false
        delete document.body.dataset.besideDrawer
        window.removeEventListener('wheel', onWheel)
        clearTimeout(accTimer)
        if (saved !== null) { so.scrollTop = saved; saved = null }
      }
    }
    const mo = new MutationObserver(apply)
    mo.observe(drawer, { attributes: true, attributeFilter: ['aria-hidden'] })
    return () => { mo.disconnect(); clearTimeout(timer); clearTimeout(accTimer); window.removeEventListener('wheel', onWheel); delete document.body.dataset.besideDrawer }
  }, [ref])
}

// The profile holds still when you scroll onto it (gabriel, 5 Dec 2026, option A): it catches with its right edge at the window's right edge, so the feed is out of sight
// and the clock card is still showing on the left. It stays put while you use the shelf and a prompt says how to carry on. A few wheel clicks, a big drag or a click on the
// prompt let go (so a wheel with the pointer off the shelf can't make a mess). The nav strip is told this is where it must be fully collapsed (window.lnvCollapseBy, read by
// LayoutProvider's handleFeedScroll). Scrolling inside a box that can still scroll, and an open drawer, are left alone. It does not catch again until the profile has left its place.
const RAIL_LEFT = 116, PIN_GAP = 12, PIN_NEAR = 260, PIN_HOLD_PX = 320, PIN_DRAG_PX = 150, PX_PER_SCROLL = 1.5
function usePinProfile(ref, feedRef) {
  const [hint, setHint] = useState(false)
  const goRef = useRef(null)
  useEffect(() => {
    const so = document.getElementById('scroll-outer'), el = ref.current
    if (!so || !el) return undefined
    let pinned = false, free = false, acc = 0, accTimer = null, at = 0, quietUntil = 0
    const scroller = () => { const fr = feedRef?.current; if (fr) return fr; for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if ((o === 'hidden' || o === 'auto' || o === 'scroll') && n.scrollWidth > n.clientWidth + 2) return n } return null }
    // The #scroll-outer position that puts the profile's right edge PIN_GAP from the window's right edge (null while the feed can't be measured). It scales with the window:
    // the edge is measured against the live window width, never above where the feed can scroll to, and never so far that the profile's left edge goes under the rail.
    const restTop = () => {
      const f = scroller(); if (!f) return null
      const r = el.getBoundingClientRect()
      const wantRight = Math.max(window.innerWidth - PIN_GAP, RAIL_LEFT + r.width)
      const x = Math.min(r.right + f.scrollLeft - wantRight, Math.max(0, f.scrollWidth - f.clientWidth))
      return Math.max(0, x / PX_PER_SCROLL)
    }
    const tell = () => { const t = restTop(); if (t === null) delete window.lnvCollapseBy; else window.lnvCollapseBy = t * PX_PER_SCROLL }
    tell()
    const poll = setInterval(tell, 400) // posts and pictures loading ahead of the profile move it
    const ro = new ResizeObserver(tell); ro.observe(el)
    window.addEventListener('resize', tell)
    const off = () => { pinned = false; acc = 0; setHint(false) }
    goRef.current = () => { if (!pinned) return; off(); free = true; so.scrollTop = at + 520 }
    const onWheel = e => {
      if (e.target.closest?.('#lnv-drawer, #lnv-drawer-backdrop, [data-overlay]')) return
      // The shelf is isolated (gabriel, 5 Dec 2026): the wheel over it scrolls the shelf and never the feed, even at the top or bottom of the shelf.
      const zone = e.target.closest?.('[data-isolate-scroll]')
      if (zone && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        let can = false
        for (let n = e.target; n && !can; n = n === zone ? null : n.parentElement) {
          const o = getComputedStyle(n).overflowY
          if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 1) can = (e.deltaY > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1) || (e.deltaY < 0 && n.scrollTop > 0)
        }
        e.stopImmediatePropagation()
        if (!can) e.preventDefault()
        return
      }
      if (document.body.dataset.besideDrawer) return
      let dy = e.deltaY
      if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= window.innerHeight
      if (!dy || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const inner = e.target.closest?.('[data-inner-scroll]')
      if (inner && ((dy > 0 && inner.scrollTop + inner.clientHeight < inner.scrollHeight - 1) || (dy < 0 && inner.scrollTop > 0))) return
      const t = restTop()
      if (t === null) return
      const d = (t - so.scrollTop) * PX_PER_SCROLL // feed px still to go to the resting place (+ forward)
      if (!pinned) {
        if (free) { if (Math.abs(d) > PIN_NEAR + 100) free = false; return }
        if (Math.abs(d) < PIN_NEAR && ((dy > 0 && d > 0) || (dy < 0 && d < 0))) {
          pinned = true; acc = 0; at = t; quietUntil = performance.now() + 250; so.scrollTop = t; setHint(true)
          e.preventDefault(); e.stopImmediatePropagation()
        }
        return
      }
      acc += dy
      clearTimeout(accTimer); accTimer = setTimeout(() => { acc = 0 }, 700)
      if (Math.abs(acc) > PIN_HOLD_PX) { off(); free = true; return } // a few clicks: this wheel carries on as normal
      e.preventDefault(); e.stopImmediatePropagation()
    }
    // Something else moved the feed while it is held: a big drag (or a jump to a post) lets go; a small drag springs back.
    const onScroll = () => {
      if (!pinned || performance.now() < quietUntil) return
      const diff = Math.abs(so.scrollTop - at)
      if (diff > PIN_DRAG_PX) { off(); free = true } else if (diff > 1) so.scrollTop = at
    }
    window.addEventListener('wheel', onWheel, { passive: false, capture: true })
    so.addEventListener('scroll', onScroll)
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true }); so.removeEventListener('scroll', onScroll); window.removeEventListener('resize', tell)
      ro.disconnect(); clearInterval(poll); clearTimeout(accTimer); goRef.current = null; delete window.lnvCollapseBy
    }
  }, [ref, feedRef])
  return { hint, go: () => goRef.current?.() }
}

// The grow / shrink of the boxes (gabriel, 1 Dec 2026: slower, with more weight): a slow start and a soft landing, and the contents fade in after the box has opened.
// Muted scrollbar: a thin thumb in a faint tint of the text colour, no track.
const SBC = 'color-mix(in srgb, currentColor 14%, transparent) transparent'
const GROW = 'flex .75s cubic-bezier(.65, 0, .2, 1)'
const FADE_IN = 'lnv-grow-in .5s ease-out .3s both'
const OPEN_DELAY_MS = 110 // the pointer has to rest on a box a moment before it opens, so skimming across the grid doesn't flicker it

const MONO = "'IBM Plex Mono', ui-monospace, monospace"
const PANELS = [['shelf', 'Shelf'], ['hl', 'Highlights'], ['repeat', 'On repeat']]

// The player that opens inside the shelf (gabriel, 1 Dec 2026): a full-width panel under the clicked cover's row; the rows below slide down to make room.
// It plays the record's tracks in the page's own players (TrackPlayer: a started player stops every other one, so only one thing plays) and moves on when a track ends.
function ShelfPanel({ postId, leaving, onGone, onClose, jump }) {
  const [mounted, setMounted] = useState(false)
  const on = mounted && !leaving // open once mounted (so it can grow in), closing as soon as it is asked to leave
  const [i, setI] = useState(0)
  const ref = useRef(null)
  const { data: post } = useQuery({
    queryKey: ['post', postId], staleTime: 5 * 60_000,
    queryFn: async () => { const r = await fetch(`${API}/posts/${postId}`, { headers: authHeaders() }); if (!r.ok) throw new Error('post'); return r.json() },
  })
  useEffect(() => { queue.close() }, []) // the floating queue player gives way to this one
  useEffect(() => { const f = requestAnimationFrame(() => setMounted(true)); return () => cancelAnimationFrame(f) }, [])
  useEffect(() => {
    if (!leaving) return undefined
    const t = setTimeout(onGone, 650)
    return () => clearTimeout(t)
  }, [leaving]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!on) return undefined
    const t = setTimeout(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 400)
    return () => clearTimeout(t)
  }, [on])
  const tracks = post ? playableTracks(post) : []
  const t = tracks[i]
  // The queue's players are YouTube, SoundCloud, Mixcloud and Bandcamp; Spotify (and Deezer, Apple) come from the feed's embed list.
  const embed = t ? (queueEmbed(t) || (toEmbedSrc(t.url) ? { src: toEmbedSrc(t.url), h: 152 } : null)) : null
  const artist = post?.artists?.[0]?.artist_name || post?.artists?.[0]?.name || ''
  const link = { background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', fontSize: 14, fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: 4, cursor: 'pointer' }
  return (
    <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateRows: on ? '1fr' : '0fr', transition: 'grid-template-rows .6s cubic-bezier(.65, 0, .2, 1), opacity .5s', opacity: on ? 1 : 0 }}>
      <div ref={ref} style={{ overflow: 'hidden', minHeight: 0 }}>
        <div style={{ display: 'flex', gap: 18, padding: 16, borderRadius: 14, background: 'color-mix(in srgb, currentColor 9%, transparent)', alignItems: 'flex-start' }}>
          <span aria-hidden="true" style={{ flex: 'none', width: 120, height: 120, borderRadius: 10, background: post?.thumb_image || post?.cover_image ? `var(--theme-dark2) center/cover no-repeat url("${post.thumb_image || post.cover_image}")` : 'var(--theme-dark2)' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{post?.title || '…'}</div>
                <div style={{ fontSize: 14, opacity: 0.7 }}>{[artist, post?.year].filter(Boolean).join(' · ')}</div>
              </div>
              {post && <button onClick={() => jump?.(post.id)} style={link}>Open post</button>}
              {post && isLoggedIn() && <AddToPlaylistButton post={post} label="+ Add to" up={false} align="right" style={{ color: 'inherit', fontSize: 14, fontWeight: 500 }} />}
              <button onClick={onClose} aria-label="Close the player" style={{ ...link, textDecoration: 'none', fontSize: 20, lineHeight: 1 }}>×</button>
            </div>
            <div style={{ marginTop: 10, borderRadius: 10, overflow: 'hidden', height: embed ? Math.max(embed.h, 84) : 'auto', background: embed ? 'var(--theme-dark2)' : 'none' }}>
              {!post ? <div style={{ fontSize: 14, opacity: 0.6 }}>Loading…</div>
                : !t ? <div style={{ fontSize: 14, opacity: 0.7 }}>No playable track on this record yet. Open the post to add a link.</div>
                : embed ? <TrackPlayer key={embed.src} src={embed.src} title={t.title} autoplay onEnded={() => setI(n => (n + 1 < tracks.length ? n + 1 : n))} />
                : <div style={{ fontSize: 14, opacity: 0.8, padding: 10 }}>This link can’t play inside the shelf. {t.url && <a href={t.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Open it on its own site ↗</a>}</div>}
            </div>
            {tracks.length > 1 && (
              <div data-inner-scroll style={{ marginTop: 8, maxHeight: 132, overflowY: 'auto', scrollbarWidth: 'thin', scrollbarColor: SBC, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0 14px' }}>
                {tracks.map((x, n) => (
                  <button key={x.url + n} onClick={() => setI(n)} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '5px 8px', borderRadius: 8, border: 0, background: n === i ? 'color-mix(in srgb, var(--theme-accent) 18%, transparent)' : 'none', color: 'inherit', textAlign: 'left', cursor: 'pointer', fontSize: 14 }}>
                    <span style={{ fontFamily: MONO, fontSize: 11, opacity: 0.6, minWidth: 22 }}>{n === i ? '▶' : x.position || n + 1}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// A shelf cover: click to jump to the post; hover for its title and an "Add to" (the post is fetched when the pointer arrives, so the add menu has its tracks).
function ShelfTile({ x, open, selected }) {
  const [near, setNear] = useState(false)
  const { data: full } = useQuery({
    queryKey: ['post', x.id], enabled: near && isLoggedIn(), staleTime: 5 * 60_000,
    queryFn: async () => { const r = await fetch(`${API}/posts/${x.id}`, { headers: authHeaders() }); if (!r.ok) throw new Error('post'); return r.json() },
  })
  return (
    <div className="lnv-shelf-k" onMouseEnter={() => setNear(true)} onFocus={() => setNear(true)}
      style={{ position: 'relative', aspectRatio: '1', borderRadius: 10, overflow: 'hidden', outline: selected ? '3px solid var(--theme-accent)' : undefined, outlineOffset: -3, background: x.cover ? `var(--theme-dark2) center/cover no-repeat url("${x.cover}")` : 'var(--theme-dark2)', color: '#fff' }}>
      <button onClick={() => open?.(x.id)} title={`${x.title}${x.artist ? ' · ' + x.artist : ''}`} aria-label={`Play ${x.title}`} style={{ position: 'absolute', inset: 0, border: 0, padding: 0, background: 'none', cursor: 'pointer' }} />
      <span className="lnv-shelf-t" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '22px 8px 7px', background: 'linear-gradient(transparent, rgba(0,0,0,.78))', fontSize: 12, fontWeight: 600, lineHeight: 1.15, textAlign: 'left', pointerEvents: 'none' }}>{x.title}</span>
      {isLoggedIn() && !x.live && (
        <span className="lnv-shelf-t" style={{ position: 'absolute', top: 6, right: 6, borderRadius: 99, background: 'rgba(0,0,0,.72)', padding: '3px 10px', fontSize: 12 }}>
          {full ? <AddToPlaylistButton post={full} label="+ Add to" align="right" up={false} style={{ color: '#fff', fontSize: 12, fontWeight: 600 }} /> : <span style={{ opacity: 0.6 }}>+ Add to</span>}
        </span>
      )}
    </div>
  )
}

function Cover({ src, size, radius = 10 }) {
  return <span aria-hidden="true" style={{ display: 'block', width: size, height: size, flex: 'none', borderRadius: radius, background: src ? `var(--theme-dark2) center/cover no-repeat url("${src}")` : 'var(--theme-dark2)' }} />
}

function Showcase({ p, owner, jump, refresh, onPlaying }) {
  const { openD3 } = useLayout() || {}
  const [playing, setPlaying] = useState(null) // the record whose player is open in the shelf
  const [leave, setLeave] = useState(false)
  // While a player is open the other boxes stop opening on hover (they need a click).
  useEffect(() => { onPlaying?.(!!playing); return () => onPlaying?.(false) }, [playing, onPlaying])
  const [panel, setPanel] = useState('shelf')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const sc = p.showcase || { on: true, panels: { recent: true, shelf: true, hl: true, repeat: true } }
  const shelf = p.shelf || []
  const hls = p.highlights || []
  const top = p.topPlays || []
  // A panel with nothing to show is left out of the rotation (On repeat before there are plays).
  const shown = k => sc.panels[k] && (k !== 'repeat' || top.length > 0)
  const visible = PANELS.filter(([k]) => owner || shown(k))
  const cur = visible.some(([k]) => k === panel) ? panel : visible[0]?.[0]
  async function save(patch) {
    setBusy(true)
    try { await profileApi.showcase(patch); await refresh() } catch (err) { window.alert(err.message) }
    setBusy(false)
  }
  const link = { background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', fontSize: 14, fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: 4, cursor: 'pointer' }
  if (!cur) return <div style={{ opacity: 0.6, fontSize: 14 }}>Nothing is shown here yet.</div>
  const rows = shelf.filter(x => !q || `${x.title} ${x.artist} ${x.label}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div role="tablist" style={{ display: 'flex', gap: 18, alignItems: 'center', fontSize: 14, fontWeight: 500, marginBottom: 4 }}>
        {visible.map(([k, name]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, opacity: k === cur ? 1 : sc.panels[k] ? 0.55 : 0.3, borderBottom: `2px solid ${k === cur ? 'currentColor' : 'transparent'}`, textDecoration: owner && !sc.panels[k] ? 'line-through' : 'none' }}>
            <button role="tab" aria-selected={k === cur} onClick={() => setPanel(k)} style={{ ...link, textDecoration: 'none', fontSize: 14 }}>{name}</button>
            {owner && <button disabled={busy} onClick={() => save({ panels: { [k]: !sc.panels[k] } })} title={sc.panels[k] ? 'Shown to visitors: click to hide' : 'Hidden from visitors: click to show'} aria-label={`${name}: ${sc.panels[k] ? 'shown to visitors' : 'hidden from visitors'}`} style={{ ...link, textDecoration: 'none', fontSize: 11 }}>{sc.panels[k] ? '●' : '○'}</button>}
          </span>
        ))}
      </div>
      <div style={{ height: 1, background: 'color-mix(in srgb, currentColor 16%, transparent)', margin: '0 0 12px' }} />
      <div data-inner-scroll data-isolate-scroll style={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'thin', scrollbarColor: SBC }}>
        {cur === 'hl' && (hls.length === 0
          ? <div style={{ fontSize: 15, opacity: 0.65 }}>{owner ? 'Tracks you highlight with the star on a post show here.' : 'No highlights yet.'}</div>
          : hls.map(x => (
            <button key={x.trackId} onClick={() => jump?.(x.postId)} style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '8px 12px', borderRadius: 12, background: 'none', border: 0, color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
              <Cover src={x.cover} size={40} radius={8} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</span>
                <span style={{ display: 'block', fontSize: 13, opacity: 0.65, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[x.artist, x.record].filter(Boolean).join(' · ')}</span>
              </span>
              {x.position && <span style={{ fontFamily: MONO, fontSize: 12, opacity: 0.6 }}>{x.position}</span>}
            </button>
          )))}
        {cur === 'repeat' && (top.length === 0
          ? <div style={{ fontSize: 15, lineHeight: 1.5, opacity: 0.75, maxWidth: 460 }}>{owner
            ? (p.listening ? 'Nothing played yet. Your most played tracks show here.' : <>Your most played tracks show here once you keep a listening history. <button onClick={() => openD3?.('activity')} style={link}>Turn it on in Your data</button></>)
            : 'Nothing played yet.'}</div>
          : <>
            {top.map((x, i) => (
              <button key={(x.trackId || 'p') + '-' + x.postId} onClick={() => openD3?.('record', { postId: x.postId })} title="Open this record as a playlist" style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '8px 12px', borderRadius: 12, background: 'none', border: 0, color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                <span style={{ fontFamily: MONO, fontSize: 12, opacity: 0.6, width: 22 }}>{String(i + 1).padStart(2, '0')}</span>
                <Cover src={x.cover} size={40} radius={8} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</span>
                  <span style={{ display: 'block', fontSize: 13, opacity: 0.65, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[x.artist, x.record !== x.title ? x.record : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {x.plays != null && <>
                  <span aria-hidden="true" style={{ height: 8, borderRadius: 4, background: 'currentColor', width: Math.max(8, Math.round((x.plays / top[0].plays) * 110)) }} />
                  <span style={{ fontFamily: MONO, fontSize: 12, opacity: 0.75, width: 64, textAlign: 'right' }}>{x.plays} {x.plays === 1 ? 'play' : 'plays'}</span>
                </>}
              </button>
            ))}
            {owner && <div style={{ fontFamily: MONO, fontSize: 11, opacity: 0.55, margin: '10px 12px 0' }}>From your own listening history. You choose below whether visitors see the panel and the play counts.</div>}
          </>)}
        {cur === 'shelf' && (shelf.length === 0
          ? <div style={{ fontSize: 15, opacity: 0.65 }}>{owner ? 'Your shelf fills as you post.' : 'Nothing posted yet.'}</div>
          : <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the shelf" aria-label="Search the shelf" style={{ borderRadius: 99, border: '1px solid color-mix(in srgb, currentColor 22%, transparent)', background: 'color-mix(in srgb, currentColor 8%, transparent)', color: 'inherit', padding: '8px 16px', fontSize: 15, width: 240 }} />
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.6, marginLeft: 'auto' }}>Newest first · {rows.length} of {shelf.length}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 12 }}>
              {(() => {
                // The player panel sits after the end of the clicked cover's row, so the rows below move down for it.
                const at = playing ? rows.findIndex(x => x.id === playing) : -1
                const after = at < 0 ? -1 : Math.min(rows.length, (Math.floor(at / 6) + 1) * 6)
                const out = rows.map(x => <ShelfTile key={x.id} x={x} selected={x.id === playing} open={id => { if (playing === id && !leave) setLeave(true); else { setLeave(false); setPlaying(id) } }} />)
                if (playing) out.splice(after < 0 ? 0 : after, 0, <ShelfPanel key={'panel-' + playing} postId={playing} leaving={leave} jump={jump} onClose={() => setLeave(true)} onGone={() => { setPlaying(null); setLeave(false) }} />)
                return out
              })()}
              {rows.length === 0 && <div style={{ gridColumn: '1 / -1', fontSize: 15, opacity: 0.65 }}>Nothing matches.</div>}
            </div>
            <style>{'.lnv-shelf-t{opacity:0;transition:opacity .15s}.lnv-shelf-k:hover .lnv-shelf-t,.lnv-shelf-k:focus-within .lnv-shelf-t{opacity:1}.lnv-shelf-k:hover{outline:3px solid var(--theme-accent);outline-offset:-3px}'}</style>
          </>)}
      </div>
      <div style={{ display: 'flex', gap: 26, alignItems: 'center', marginTop: 12, flex: 'none' }}>
        {owner && <button disabled={busy} onClick={() => save({ on: !sc.on })} style={link}>Visitors see this box: {sc.on ? 'on' : 'off'}</button>}
        {owner && cur === 'repeat' && <button disabled={busy} onClick={() => save({ counts: !sc.counts })} style={link}>Show play counts: {sc.counts === false ? 'off' : 'on'}</button>}
      </div>
    </div>
  )
}

// Two small boxes that sit under Favourites and Playlists on your own profile (gabriel, 5 Dec 2026), about a fifth of the column each.
const chipStyle = (on, idle) => ({ border: '1px solid color-mix(in srgb, currentColor ' + (on ? 65 : 26) + '%, transparent)', background: on ? 'color-mix(in srgb, currentColor 18%, transparent)' : 'none', color: 'inherit', borderRadius: 99, padding: '3px 10px', fontFamily: 'inherit', fontSize: 12, fontWeight: 500, cursor: idle ? 'default' : 'pointer', opacity: idle ? 0.45 : 1, whiteSpace: 'nowrap' })
const footTitle = { fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', whiteSpace: 'nowrap', flex: 'none' }
// Closed it is one line (the box is a fifth of the column tall); opened it grows UP, over the box above, and the chips wrap.
const footChips = open => ({ display: 'flex', flexWrap: open ? 'wrap' : 'nowrap', gap: 6, flex: open ? 'none' : 1, minWidth: 0, overflow: 'hidden' })
const footNote = { fontSize: 13, lineHeight: 1.45, opacity: 0.7, animation: FADE_IN }

// Accounts: Discogs connects for real (its own dialog); the others need approval from each service first, so they wait here, greyed.
function AccountsFoot({ open, mini }) {
  const { data: st } = useDiscogsAccount()
  const [dlg, setDlg] = useState(false)
  const waiting = [['spotify', 'Spotify'], ['youtube', 'YouTube'], ['soundcloud', 'SoundCloud'], ['bandcamp', 'Bandcamp'], ['apple', 'Apple Music']]
  return <>
    <div style={footTitle}>Accounts</div>
    {!mini && <div style={footChips(open)}>
      <button onClick={e => { e.stopPropagation(); setDlg(true) }} style={chipStyle(!!st?.linked, false)} title={st?.linked ? 'Discogs is connected: manage it' : 'Connect your Discogs account'}>{st?.linked ? '✓ ' : ''}Discogs</button>
      {waiting.map(([k, name]) => <button key={k} disabled style={chipStyle(false, true)} title={`${name} sign-in is waiting on ${name}'s approval`}>{name}</button>)}
    </div>}
    {open && <div style={footNote}>Discogs connects now. The others are waiting on each service's approval before they can sign you in.</div>}
    {dlg && createPortal(<DiscogsConnect onClose={() => setDlg(false)} />, document.body)}
  </>
}

// Listen on: the platform tried first when a track has more than one link (the same choice the nav tool makes, lib/sources.js).
function ListenFoot({ open, mini }) {
  const [pref, setPref] = useSourcePref()
  return <>
    <div style={footTitle}>Listen on</div>
    {!mini && <div style={footChips(open)}>
      {Object.entries(SOURCE_NAME).map(([k, name]) => <button key={k} onClick={e => { e.stopPropagation(); setPref(pref === k ? '' : k) }} aria-pressed={pref === k} style={chipStyle(pref === k, false)} title={pref === k ? 'Your first choice: click to clear' : `Try ${name} first`}>{name}</button>)}
    </div>}
    {open && <div style={footNote}>The platform tried first when a track has more than one link. Click it again to clear.</div>}
  </>
}

// A box that grows. `body` shows when open; closed it shows the count and a one-line teaser.
function GrowBox({ bg, title, count, teaser, open, onOpen, children, wide, clickOnly, foot }) {
  const timer = useRef(null)
  const [footOpen, setFootOpen] = useState(false)
  useEffect(() => () => clearTimeout(timer.current), [])
  // Opening this box folds the small box under it back to just its title.
  const openMe = () => { setFootOpen(false); onOpen() }
  const soon = () => { clearTimeout(timer.current); timer.current = setTimeout(openMe, OPEN_DELAY_MS) }
  const now = () => { clearTimeout(timer.current); openMe() }
  return (
    <div onMouseEnter={clickOnly ? undefined : soon} onMouseLeave={() => clearTimeout(timer.current)} onFocus={now} onClick={now} tabIndex={0}
      style={{ flex: open ? (wide || 3.4) : 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, transition: GROW, outline: 'none', cursor: clickOnly && !open ? 'pointer' : undefined }}>
      <Blk bg={bg} style={{ flex: 1, minWidth: 0, minHeight: 0, padding: '22px 24px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</div>
        {!open && <>
          <div style={{ fontSize: 64, fontWeight: 200, lineHeight: 0.9, letterSpacing: '-0.05em', marginTop: 18, animation: FADE_IN }}>{String(count).padStart(2, '0')}</div>
          <div style={{ fontFamily: MONO, fontSize: 12, opacity: 0.6, marginTop: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', animation: FADE_IN }}>{teaser}</div>
        </>}
        {open && <div data-inner-scroll style={{ flex: 1, minHeight: 0, marginTop: 14, overflowY: 'auto', scrollbarWidth: 'thin', scrollbarColor: SBC, display: 'flex', flexDirection: 'column', animation: FADE_IN }}>{children}</div>}
      </Blk>
      {foot && (
        <div onClick={e => { e.stopPropagation(); if (!open) setFootOpen(v => !v) }} onFocus={e => e.stopPropagation()} style={{ flex: open ? '0 0 46px' : footOpen ? '0 0 58%' : '0 0 20%', minHeight: open ? 0 : 54, minWidth: 0, display: 'flex', transition: GROW, cursor: open ? 'default' : 'pointer' }}>
          <Blk bg={foot.bg} style={{ flex: 1, minWidth: 0, minHeight: 0, padding: open ? '0 16px' : '8px 16px', display: 'flex', flexDirection: footOpen && !open ? 'column' : 'row', alignItems: footOpen && !open ? 'stretch' : 'center', gap: footOpen && !open ? 12 : 14, overflow: 'hidden' }}>{foot.render(footOpen && !open, open)}</Blk>
        </div>
      )}
    </div>
  )
}

export function ProfileGrid({ p, username, owner, tone, identity, ownerExtras, commonSection, labels, artists, channels, playlists, follows, followers, jump }) {
  const qc = useQueryClient()
  const rootRef = useRef(null)
  const { closeD3, feedRef } = useLayout() || {}
  useBesideDrawer(rootRef, closeD3)
  const pin = usePinProfile(rootRef, feedRef)
  const refresh = () => qc.invalidateQueries({ queryKey: ['wall', username, 'profile'] })
  const sc = p.showcase || { on: true, panels: { recent: true, shelf: true, hl: true, repeat: true } }
  const showShowcase = owner || (sc.on && PANELS.some(([k]) => sc.panels[k]) && (p.shelf || []).length > 0)
  const [lock, setLock] = useState(false)
  const [open, setOpen] = useState(showShowcase ? 'show' : 'fav')
  const fav = (labels || artists || channels) ? true : false
  const boxes = [
    showShowcase && { k: 'show', bg: tone('accent'), title: owner ? 'Your shelf' : 'Their shelf', count: (p.shelf || []).length, teaser: (p.shelf || []).slice(0, 2).map(x => x.title).join(' · ') || 'nothing yet', wide: 4.2,
      body: <Showcase p={p} owner={owner} jump={jump} refresh={refresh} onPlaying={setLock} /> },
    fav && { k: 'fav', clickOnly: true, bg: tone('light2'), title: 'Favourites', count: p.labels.length + p.artists.length + (p.channels || []).length, teaser: `${p.labels.filter(x => x.favourite).length + p.artists.filter(x => x.favourite).length + (p.channels || []).length} favourites`,
      body: <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>{labels}{artists}{channels}</div>,
      foot: owner && { bg: tone('dark3'), render: (open, mini) => <AccountsFoot open={open} mini={mini} /> } },
    playlists && { k: 'pl', clickOnly: true, bg: tone('dark3'), title: 'Playlists', count: owner ? (p.allPlaylists || []).length : p.playlists.length, teaser: owner ? `${p.playlists.length} on your profile` : 'listen', body: playlists,
      foot: owner && { bg: tone('light2'), render: (open, mini) => <ListenFoot open={open} mini={mini} /> } },
    { k: 'fol', bg: tone('light1'), title: 'Following', count: p.follows.total, teaser: p.follows.names.slice(0, 2).join(', ') || 'nobody yet', body: follows },
    { k: 'fan', bg: tone('accent'), title: 'Followers', count: (p.followers || { total: 0 }).total, teaser: (p.followers?.names || []).slice(0, 2).join(', ') || 'nobody yet', body: followers },
    owner ? { k: 'me', bg: tone('showcase'), title: 'Only you see this', count: 3, teaser: 'hearts · replies · settings', body: ownerExtras }
      : commonSection && { k: 'com', bg: tone('dark3'), title: 'In common with you', count: 0, teaser: 'open to see', body: commonSection, noCount: true },
  ].filter(Boolean)
  const cur = boxes.some(b => b.k === open) ? open : boxes[0].k
  const r1 = boxes.slice(0, 3), r2 = boxes.slice(3)
  const row = list => (
    <div style={{ display: 'flex', gap: 8, flex: list.some(b => b.k === cur) ? 3.4 : 1, minHeight: 0, transition: GROW }}>
      {list.map(b => <GrowBox key={b.k} bg={b.bg} title={b.title} count={b.count} teaser={b.teaser} wide={b.wide} clickOnly={b.clickOnly || lock} foot={b.foot || null} open={b.k === cur} onOpen={() => setOpen(b.k)}>{b.body}</GrowBox>)}
    </div>
  )
  return (
    <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%', minHeight: 640 }}>
      <style>{'@keyframes lnv-grow-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){[data-profile-card] *{transition-duration:.01s !important;animation-duration:.01s !important}}'}</style>
      <div style={{ flex: 'none' }}>{identity}</div>
      {row(r1)}
      {r2.length > 0 && row(r2)}
      {createPortal(
        <button onClick={pin.go} tabIndex={pin.hint ? 0 : -1} aria-hidden={!pin.hint}
          style={{ position: 'fixed', left: '50%', bottom: 26, transform: 'translateX(-50%)', zIndex: 40, padding: '8px 20px', borderRadius: 99, border: '1px solid var(--theme-border)', background: 'var(--theme-dark3)', color: 'var(--theme-text-pri)', fontFamily: "'Barlow', sans-serif", fontSize: 14, cursor: 'pointer', opacity: pin.hint ? 1 : 0, pointerEvents: pin.hint ? 'auto' : 'none', transition: 'opacity .35s ease' }}>
          Keep scrolling for the feed ›
        </button>, document.body)}
    </div>
  )
}
