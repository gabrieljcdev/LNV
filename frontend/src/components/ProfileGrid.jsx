// The growing-grid profile (1 Dec 2026, gabriel: mockups 74-80). Behind ?profile=grid (remembered; ?profile=old goes back).
// An identity box on top, then two rows of boxes: hover or focus one and it grows (with its row), the last one stays open. The first box is the
// SHOWCASE: it scrolls itself through panels (latest posts, the shelf), a few seconds each; pick a panel to lock it; the owner chooses which panels
// visitors see, or hides the whole box (PUT /walls/me/showcase). The other boxes reuse the sections WallCard already builds, passed in as `boxes`.
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { authHeaders, isLoggedIn } from '../lib/auth'
import { AddToPlaylistButton } from './Collect'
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
function useBesideDrawer(ref) {
  useEffect(() => {
    const so = document.getElementById('scroll-outer')
    const drawer = document.getElementById('lnv-drawer')
    if (!so || !drawer) return
    let saved = null, timer = null
    const left = () => ref.current?.getBoundingClientRect().left ?? null
    const apply = () => {
      const open = drawer.getAttribute('aria-hidden') === 'false'
      clearTimeout(timer)
      if (open && saved === null) {
        const l = left(), r = ref.current?.getBoundingClientRect().right
        if (l === null || r < 0 || l > window.innerWidth || l >= DRAWER_RIGHT() - 4) return // not in view, or already beside it
        saved = so.scrollTop
        so.scrollTop = Math.max(0, so.scrollTop - (DRAWER_RIGHT() - l) / 1.5)
        timer = setTimeout(() => { const l2 = left(); if (l2 !== null && Math.abs(l2 - DRAWER_RIGHT()) > 6) so.scrollTop = Math.max(0, so.scrollTop - (DRAWER_RIGHT() - l2) / 1.5) }, 900)
      } else if (!open && saved !== null) { so.scrollTop = saved; saved = null }
    }
    const mo = new MutationObserver(apply)
    mo.observe(drawer, { attributes: true, attributeFilter: ['aria-hidden'] })
    return () => { mo.disconnect(); clearTimeout(timer) }
  }, [ref])
}

const MONO = "'IBM Plex Mono', ui-monospace, monospace"
const PANELS = [['shelf', 'Shelf'], ['hl', 'Highlights'], ['pin', 'On repeat']]
const ROTATE_MS = 7000

// A shelf cover: click to jump to the post; hover for its title and an "Add to" (the post is fetched when the pointer arrives, so the add menu has its tracks).
function ShelfTile({ x, open }) {
  const [near, setNear] = useState(false)
  const { data: full } = useQuery({
    queryKey: ['post', x.id], enabled: near && isLoggedIn(), staleTime: 5 * 60_000,
    queryFn: async () => { const r = await fetch(`${API}/posts/${x.id}`, { headers: authHeaders() }); if (!r.ok) throw new Error('post'); return r.json() },
  })
  return (
    <div className="lnv-shelf-k" onMouseEnter={() => setNear(true)} onFocus={() => setNear(true)}
      style={{ position: 'relative', aspectRatio: '1', borderRadius: 10, overflow: 'hidden', background: x.cover ? `var(--theme-dark2) center/cover no-repeat url("${x.cover}")` : 'var(--theme-dark2)', color: '#fff' }}>
      <button onClick={() => open?.(x.id)} title={`${x.title}${x.artist ? ' · ' + x.artist : ''}`} aria-label={`Open ${x.title} as a playlist`} style={{ position: 'absolute', inset: 0, border: 0, padding: 0, background: 'none', cursor: 'pointer' }} />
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

function Showcase({ p, owner, jump, refresh }) {
  const { openD3 } = useLayout() || {}
  const [panel, setPanel] = useState('shelf')
  const [auto, setAuto] = useState(true)
  const [paused, setPaused] = useState(false)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const sc = p.showcase || { on: true, panels: { recent: true, shelf: true, hl: true, pin: true } }
  const shelf = p.shelf || []
  const hls = p.highlights || []
  const pinned = p.pinned
  const [picking, setPicking] = useState(false)
  // A panel with nothing to show is left out for visitors (On repeat before anything is pinned).
  const shown = k => sc.panels[k] && (k !== 'pin' || !!pinned)
  const visible = PANELS.filter(([k]) => owner || shown(k))
  const cur = visible.some(([k]) => k === panel) ? panel : visible[0]?.[0]
  const typing = q !== ''
  // The scroll-through: one timer per panel shown (restarts when the panel changes or hold ends); hovering holds it.
  useEffect(() => {
    const live = PANELS.filter(([k]) => shown(k))
    if (!auto || paused || typing || live.length < 2) return
    const t = setTimeout(() => { const i = live.findIndex(([k]) => k === cur); setPanel(live[(i + 1) % live.length][0]) }, ROTATE_MS)
    return () => clearTimeout(t)
  }, [auto, paused, typing, cur, sc.panels.recent, sc.panels.shelf, sc.panels.hl, sc.panels.pin, !!pinned]) // eslint-disable-line react-hooks/exhaustive-deps
  async function save(patch) {
    setBusy(true)
    try { await profileApi.showcase(patch); await refresh() } catch (err) { window.alert(err.message) }
    setBusy(false)
  }
  const link = { background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', fontSize: 14, fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: 4, cursor: 'pointer' }
  if (!cur) return <div style={{ opacity: 0.6, fontSize: 14 }}>Nothing is shown here yet.</div>
  const rows = shelf.filter(x => !q || `${x.title} ${x.artist} ${x.label}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div role="tablist" style={{ display: 'flex', gap: 18, alignItems: 'center', fontSize: 14, fontWeight: 500, marginBottom: 4 }}>
        {visible.map(([k, name]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, opacity: k === cur ? 1 : sc.panels[k] ? 0.55 : 0.3, borderBottom: `2px solid ${k === cur ? 'currentColor' : 'transparent'}`, textDecoration: owner && !sc.panels[k] ? 'line-through' : 'none' }}>
            <button role="tab" aria-selected={k === cur} onClick={() => { setPanel(k); setAuto(false) }} style={{ ...link, textDecoration: 'none', fontSize: 14 }}>{name}</button>
            {owner && <button disabled={busy} onClick={() => save({ panels: { [k]: !sc.panels[k] } })} title={sc.panels[k] ? 'Shown to visitors: click to hide' : 'Hidden from visitors: click to show'} aria-label={`${name}: ${sc.panels[k] ? 'shown to visitors' : 'hidden from visitors'}`} style={{ ...link, textDecoration: 'none', fontSize: 11 }}>{sc.panels[k] ? '●' : '○'}</button>}
          </span>
        ))}
      </div>
      <div aria-hidden="true" style={{ height: 3, borderRadius: 2, background: 'color-mix(in srgb, currentColor 16%, transparent)', margin: '0 0 12px', overflow: 'hidden' }}>
        {auto && !typing && PANELS.filter(([k]) => shown(k)).length > 1 && <div key={cur} style={{ height: '100%', background: 'currentColor', animation: `lnv-prog ${ROTATE_MS}ms linear forwards`, animationPlayState: paused ? 'paused' : 'running' }} />}
      </div>
      <style>{'@keyframes lnv-prog{from{width:0}to{width:100%}}'}</style>
      <div data-inner-scroll style={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'thin' }}>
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
        {cur === 'pin' && (picking || !pinned
          ? (shelf.length === 0
            ? <div style={{ fontSize: 15, opacity: 0.65 }}>Post a record, then pin the one you want everyone to hear first.</div>
            : <>
              <div style={{ fontSize: 15, marginBottom: 12, opacity: 0.8 }}>Pick the record to pin to the top of your profile{pinned ? <> · <button onClick={() => setPicking(false)} style={link}>Cancel</button></> : ''}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 12 }}>
                {shelf.slice(0, 36).map(x => (
                  <button key={x.id} disabled={busy} onClick={async () => { await save({ pinned: x.id }); setPicking(false) }} title={`Pin ${x.title}`} aria-label={`Pin ${x.title}`}
                    style={{ aspectRatio: '1', border: 0, padding: 0, borderRadius: 10, cursor: 'pointer', background: x.cover ? `var(--theme-dark2) center/cover no-repeat url("${x.cover}")` : 'var(--theme-dark2)' }} />
                ))}
              </div>
            </>)
          : <div style={{ display: 'flex', gap: 22, alignItems: 'flex-start' }}>
            <button onClick={() => jump?.(pinned.postId)} aria-label={`Jump to ${pinned.title}`} style={{ border: 0, padding: 0, flex: 'none', width: 190, height: 190, borderRadius: 12, cursor: 'pointer', background: pinned.cover ? `var(--theme-dark2) center/cover no-repeat url("${pinned.cover}")` : 'var(--theme-dark2)' }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', opacity: 0.6 }}>{owner ? 'You pinned this' : 'Pinned'}</div>
              <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1, margin: '8px 0 6px' }}>{pinned.title}</div>
              <div style={{ fontSize: 17 }}>{pinned.artist}</div>
              <div style={{ fontSize: 14, opacity: 0.65, marginTop: 2 }}>{[pinned.label, pinned.year].filter(Boolean).join(' · ')}</div>
              {pinned.quote && <div style={{ fontSize: 15, lineHeight: 1.45, marginTop: 14, opacity: 0.8 }}>“{pinned.quote}”</div>}
              <div style={{ marginTop: 14, display: 'flex', gap: 22 }}>
                <button onClick={() => jump?.(pinned.postId)} style={link}>Open post</button>
                {owner && <button onClick={() => setPicking(true)} style={link}>Change pinned record</button>}
                {owner && <button disabled={busy} onClick={() => save({ pinned: null })} style={link}>Unpin</button>}
              </div>
            </div>
          </div>)}
        {cur === 'shelf' && (shelf.length === 0
          ? <div style={{ fontSize: 15, opacity: 0.65 }}>{owner ? 'Your shelf fills as you post.' : 'Nothing posted yet.'}</div>
          : <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the shelf" aria-label="Search the shelf" style={{ borderRadius: 99, border: '1px solid color-mix(in srgb, currentColor 22%, transparent)', background: 'color-mix(in srgb, currentColor 8%, transparent)', color: 'inherit', padding: '8px 16px', fontSize: 15, width: 240 }} />
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.6, marginLeft: 'auto' }}>Newest first · {rows.length} of {shelf.length}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 12 }}>
              {rows.map(x => <ShelfTile key={x.id} x={x} open={id => openD3?.('record', { postId: id })} />)}
              {rows.length === 0 && <div style={{ gridColumn: '1 / -1', fontSize: 15, opacity: 0.65 }}>Nothing matches.</div>}
            </div>
            <style>{'.lnv-shelf-t{opacity:0;transition:opacity .15s}.lnv-shelf-k:hover .lnv-shelf-t,.lnv-shelf-k:focus-within .lnv-shelf-t{opacity:1}.lnv-shelf-k:hover{outline:3px solid var(--theme-accent);outline-offset:-3px}'}</style>
          </>)}
      </div>
      <div style={{ display: 'flex', gap: 26, alignItems: 'center', marginTop: 12, flex: 'none' }}>
        <button onClick={() => setAuto(a => !a)} style={link}>Auto-scroll: {auto ? 'on' : 'off'}</button>
        {owner && <button disabled={busy} onClick={() => save({ on: !sc.on })} style={link}>Visitors see this box: {sc.on ? 'on' : 'off'}</button>}
      </div>
    </div>
  )
}

// A box that grows. `body` shows when open; closed it shows the count and a one-line teaser.
function GrowBox({ bg, title, count, teaser, open, onOpen, children, wide }) {
  return (
    <div onMouseEnter={onOpen} onFocus={onOpen} onClick={onOpen} tabIndex={0}
      style={{ flex: open ? (wide || 3.4) : 1, minWidth: 0, minHeight: 0, display: 'flex', transition: 'flex .38s cubic-bezier(.3,.8,.3,1)', outline: 'none' }}>
      <Blk bg={bg} style={{ flex: 1, minWidth: 0, minHeight: 0, padding: '22px 24px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</div>
        {!open && <>
          <div style={{ fontSize: 64, fontWeight: 200, lineHeight: 0.9, letterSpacing: '-0.05em', marginTop: 18 }}>{String(count).padStart(2, '0')}</div>
          <div style={{ fontFamily: MONO, fontSize: 12, opacity: 0.6, marginTop: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{teaser}</div>
        </>}
        {open && <div data-inner-scroll style={{ flex: 1, minHeight: 0, marginTop: 14, overflowY: 'auto', scrollbarWidth: 'thin', display: 'flex', flexDirection: 'column' }}>{children}</div>}
      </Blk>
    </div>
  )
}

export function ProfileGrid({ p, username, owner, tone, identity, ownerExtras, commonSection, labels, artists, channels, playlists, follows, followers, jump }) {
  const qc = useQueryClient()
  const rootRef = useRef(null)
  useBesideDrawer(rootRef)
  const refresh = () => qc.invalidateQueries({ queryKey: ['wall', username, 'profile'] })
  const sc = p.showcase || { on: true, panels: { recent: true, shelf: true, hl: true, pin: true } }
  const showShowcase = owner || (sc.on && PANELS.some(([k]) => sc.panels[k]) && (p.shelf || []).length > 0)
  const [open, setOpen] = useState(showShowcase ? 'show' : 'fav')
  const fav = (labels || artists || channels) ? true : false
  const boxes = [
    showShowcase && { k: 'show', bg: tone('accent'), title: owner ? 'Your shelf' : 'Their shelf', count: (p.shelf || []).length, teaser: (p.shelf || []).slice(0, 2).map(x => x.title).join(' · ') || 'nothing yet', wide: 4.2,
      body: <Showcase p={p} owner={owner} jump={jump} refresh={refresh} /> },
    fav && { k: 'fav', bg: tone('light2'), title: 'Labels, artists, channels', count: p.labels.length + p.artists.length + (p.channels || []).length, teaser: `${p.labels.filter(x => x.favourite).length + p.artists.filter(x => x.favourite).length + (p.channels || []).length} favourites`,
      body: <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>{labels}{artists}{channels}</div> },
    playlists && { k: 'pl', bg: tone('dark3'), title: 'Playlists', count: owner ? (p.allPlaylists || []).length : p.playlists.length, teaser: owner ? `${p.playlists.length} on your profile` : 'listen', body: playlists },
    { k: 'fol', bg: tone('light1'), title: 'Following', count: p.follows.total, teaser: p.follows.names.slice(0, 2).join(', ') || 'nobody yet', body: follows },
    { k: 'fan', bg: tone('accent'), title: 'Followers', count: (p.followers || { total: 0 }).total, teaser: (p.followers?.names || []).slice(0, 2).join(', ') || 'nobody yet', body: followers },
    owner ? { k: 'me', bg: tone('showcase'), title: 'Only you see this', count: 3, teaser: 'hearts · replies · settings', body: ownerExtras }
      : commonSection && { k: 'com', bg: tone('dark3'), title: 'In common with you', count: 0, teaser: 'open to see', body: commonSection, noCount: true },
  ].filter(Boolean)
  const cur = boxes.some(b => b.k === open) ? open : boxes[0].k
  const r1 = boxes.slice(0, 3), r2 = boxes.slice(3)
  const row = list => (
    <div style={{ display: 'flex', gap: 8, flex: list.some(b => b.k === cur) ? 3.4 : 1, minHeight: 0, transition: 'flex .38s cubic-bezier(.3,.8,.3,1)' }}>
      {list.map(b => <GrowBox key={b.k} bg={b.bg} title={b.title} count={b.count} teaser={b.teaser} wide={b.wide} open={b.k === cur} onOpen={() => setOpen(b.k)}>{b.body}</GrowBox>)}
    </div>
  )
  return (
    <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%', minHeight: 640 }}>
      <div style={{ flex: 'none' }}>{identity}</div>
      {row(r1)}
      {r2.length > 0 && row(r2)}
    </div>
  )
}
