import { useState, useEffect } from 'react'
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useLayout } from '../context/LayoutContext'
import { releaseTag, roleGroup, ROLE_PILL, cleanLabelName } from '../lib/catalogue'
import { FavHeart, LaterButton } from './Collect'
import ReleasePreview from './ReleasePreview'
import { useDiscogsRecords, discogsPseudoPosts, useCatalogueTotals } from '../lib/discogsAccount'
import { browseQueryOptions } from '../lib/drawerPrefetch'
import { COMMUNITY_RULES } from '../lib/communityRules'
import { openWall, openPlaylistFeed } from '../lib/collections'
import { authHeaders, isLoggedIn } from '../lib/auth'
import { rightSizedCover } from '../lib/covers'

// ── Browse drawers (2026-10-01) ───────────────────────────────────────────────
// Artists, labels, genres, live sets and About — rendered inside ContentPanel
// via openD3(id, { filter: name }), where `filter` opens straight to that
// name's detail. Built from the "LNV Drawers" mockup gabriel approved:
// one header (title, count, filter box, sort chips), rows instead of pill
// walls, and every post shown with its number, jumping the feed to it.
//
// All four lists come from one call (GET /posts/browse, every post as a
// compact summary) and are grouped here. Its query key starts with 'posts',
// so anything that refreshes the feed after a post/edit/delete refreshes
// these too.

const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api'
const SANS = "'Barlow', sans-serif", MONO = "'IBM Plex Mono', monospace"
const PRI = 'var(--theme-text-pri)', SEC = 'var(--theme-text-sec)', TER = 'var(--theme-text-ter)', LINE = 'var(--theme-border)'
const FILL = 'color-mix(in srgb, var(--theme-text-pri) 7%, transparent)'
const HOVER = 'color-mix(in srgb, var(--theme-accent) 14%, transparent)'
const PADX = 34

// Discogs' top-level genres; every other tag a post carries is a style.
const TOP_GENRES = new Set(['Blues', 'Brass & Military', "Children's", 'Classical', 'Electronic', 'Folk, World, & Country', 'Funk / Soul', 'Hip Hop', 'Jazz', 'Latin', 'Non-Music', 'Pop', 'Reggae', 'Rock', 'Stage & Screen'])
const isVarious = n => /^various( artists)?$/i.test((n || '').trim())
const pad = n => '#' + String(n).padStart(2, '0')
const uniq = a => [...new Set(a.filter(Boolean))]
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

function useBrowse() {
  return useQuery(browseQueryOptions)
}

// Same rule as Feed.jsx's isLiveSetPost: typed as one, or titled like one.
const isLiveSet = p => p.post_type ? p.post_type === 'livemix' : /\|\s*.+\d{4}|\bb2b\b|dj set|live at|session/i.test(p.title || '')

// Who played, where, and when — from the channel field when the poster
// filled it in, otherwise read out of the title, which is where older sets
// keep it:  "DJ | Where - Date",  "DJ / Date / Time" (artist = the venue),
// "Where in-store session with DJ".
function liveInfo(p) {
  const artist = p.artists[0] || ''
  const t = p.title || ''
  let dj = artist, where = p.channel || '', date = ''
  if (t.includes('|')) {
    const [a, rest] = [t.slice(0, t.indexOf('|')).trim(), t.slice(t.indexOf('|') + 1).trim()]
    dj = a || artist
    const m = rest.match(/^(.*?)\s+-\s+(.*)$/)
    if (!where) where = m ? m[1] : rest
    date = m ? m[2] : ''
  } else if (/\swith\s/i.test(t)) {
    dj = t.split(/\swith\s/i).pop().trim()
    where = where || artist
  } else if (t.includes(' / ')) {
    const parts = t.split(' / ').map(s => s.trim())
    dj = parts[0]; where = where || artist; date = parts.slice(1).join(' · ')
  }
  return { dj: dj || artist || t, where: where || '—', date }
}

// ── shared pieces ─────────────────────────────────────────────────────────────

function useDrawerNav() {
  const { closeD3, openD3, jumpToPost } = useLayout() || {}
  return { close: closeD3, open: openD3, jump: id => jumpToPost?.(id) }
}

export function DrawerHead({ title, count, crumb, onBack, filter, setFilter, action, children }) {
  const { close } = useDrawerNav()
  return (
    <div data-region="drawer-head" data-chrome="" style={{ padding: `28px 30px 6px ${PADX}px`, display: 'grid', gap: 14, flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        {crumb && (
          <button onClick={onBack} style={{ border: `1px solid ${LINE}`, background: 'none', borderRadius: 99, padding: '3px 10px', fontFamily: MONO, fontSize: 12.5, color: SEC, cursor: 'pointer', flexShrink: 0 }}>← {crumb}</button>
        )}
        <h2 style={{ margin: 0, fontFamily: SANS, fontWeight: 900, fontSize: 34.5, letterSpacing: '-0.02em', lineHeight: 1.05, color: PRI, flex: 1, minWidth: 0, overflow: 'hidden', overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{title}</h2>
        {action}
        <span style={{ fontFamily: MONO, fontSize: 12.5, color: TER, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{count}</span>
        <button onClick={close} aria-label="Close" style={{ width: 30, height: 30, borderRadius: '50%', border: `1px solid ${LINE}`, background: FILL, color: SEC, cursor: 'pointer', fontSize: 17, flexShrink: 0, alignSelf: 'center' }}>×</button>
      </div>
      {setFilter && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, background: FILL, border: `1px solid ${LINE}`, borderRadius: 99, padding: '7px 14px' }}>
          <span aria-hidden="true" style={{ color: TER }}>⌕</span>
          <input autoFocus value={filter} onChange={e => setFilter(e.target.value)} placeholder={`Filter ${title.toLowerCase()}…`} aria-label={`Filter ${title.toLowerCase()}`}
            style={{ border: 0, outline: 0, background: 'none', flex: 1, minWidth: 0, fontFamily: SANS, fontSize: 15, color: PRI }} />
          {filter && <button onClick={() => setFilter('')} aria-label="Clear filter" style={{ border: 0, background: 'none', color: TER, cursor: 'pointer', padding: 0 }}>×</button>}
        </label>
      )}
      {children}
    </div>
  )
}

export function DrawerBody({ children }) {
  return <div data-inner-scroll="" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: `6px 30px 34px ${PADX}px`, scrollbarWidth: 'thin', scrollbarColor: `${LINE} transparent`, overscrollBehavior: 'contain' }}>{children}</div>
}

function Chips({ options, value, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k}
          style={{ border: `1px solid ${value === k ? PRI : LINE}`, background: value === k ? PRI : 'none', color: value === k ? 'var(--theme-bg)' : SEC, borderRadius: 99, padding: '3px 10px', fontFamily: SANS, fontSize: 13, cursor: 'pointer' }}>{label}</button>
      ))}
    </div>
  )
}

const SectionHead = ({ left, right }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: SANS, fontWeight: 600, fontSize: 11, letterSpacing: '0.2em', textTransform: 'uppercase', color: TER, margin: '20px 0 6px' }}><span>{left}</span><span>{right}</span></div>
)

function Row({ onClick, children, style }) {
  const [h, setH] = useState(false)
  return (
    <button onClick={onClick} onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: 'calc(100% + 20px)', margin: '0 -10px', padding: '8px 10px', border: 0, borderRadius: 12, background: h ? HOVER : 'none', textAlign: 'left', cursor: 'pointer', color: PRI, ...style, ...(style?.background === undefined ? { background: h ? HOVER : 'none' } : null) /* a caller passing background: undefined must not leave a button its default light grey (white text on it was unreadable) */ }}>
      {typeof children === 'function' ? children(h) : children}
    </button>
  )
}

const Cover = ({ src, size, radius = 10, round }) => (
  <span style={{ width: size, height: size, flexShrink: 0, borderRadius: round ? '50%' : radius, background: src ? `var(--theme-dark2) center/cover no-repeat url("${rightSizedCover(src, size)}")` : 'linear-gradient(135deg, var(--theme-dark2), var(--theme-dark1))' }} />
)

function CoverStack({ posts }) {
  return (
    <span style={{ display: 'flex', flexShrink: 0 }}>
      {posts.slice(0, 3).map((p, i) => (
        <span key={p.id} style={{ width: 26, height: 26, borderRadius: 7, marginLeft: i ? -9 : 0, border: '2px solid var(--theme-bg)', background: p.cover ? `var(--theme-dark2) center/cover no-repeat url("${rightSizedCover(p.cover, 26)}")` : 'var(--theme-dark2)' }} />
      ))}
    </span>
  )
}

// A post: number, cover, artist / title, something on the right. Jumps the
// feed to it (and closes the drawer).
function PostRow({ post, right }) {
  const { jump } = useDrawerNav()
  // A "Various" release says who is on it: the artists named on its tracks ("A, B, C +4").
  const named = post.artists.filter(a => !isVarious(a))[0]
  const onIt = !named && post.track_artists?.length ? post.track_artists : null
  const artist = onIt ? onIt.slice(0, 3).join(', ') + (onIt.length > 3 ? ` +${onIt.length - 3}` : '') : (named || post.artists[0] || '')
  return (
    <Row onClick={() => jump(post.id)}>
      {h => <>
        <span style={{ fontFamily: MONO, fontSize: 14, color: TER, minWidth: 34, fontVariantNumeric: 'tabular-nums' }}>{pad(post.id)}</span>
        <Cover src={post.cover} size={42} />
        <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artist || post.title}</span>
          <span style={{ fontFamily: SANS, fontStyle: 'italic', fontSize: 15, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artist ? post.title : ''}</span>
        </span>
        <span style={{ textAlign: 'right', fontFamily: MONO, fontSize: 12, color: TER, whiteSpace: 'nowrap', lineHeight: 1.5 }}>
          {right}<br /><span style={{ color: 'var(--theme-accent)', opacity: h ? 1 : 0 }}>go to post →</span>
        </span>
      </>}
    </Row>
  )
}

function Tags({ names, kind = 'genres' }) {
  const { open } = useDrawerNav()
  if (!names.length) return null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
      {names.map(n => (
        <button key={n.name ?? n} onClick={() => open(kind, { filter: n.name ?? n })}
          style={{ fontFamily: SANS, fontSize: 12.5, padding: '3px 10px', borderRadius: 99, background: FILL, color: SEC, border: 0, cursor: 'pointer' }}>
          {n.name ?? n}{n.count != null && <span style={{ opacity: 0.6 }}> {n.count}</span>}
        </button>
      ))}
    </div>
  )
}

const Empty = ({ children }) => <p style={{ fontFamily: SANS, fontSize: 15, color: SEC, padding: '20px 0', margin: 0 }}>{children}</p>
const SKEL = 'color-mix(in srgb, var(--theme-text-pri) 14%, transparent)' // visible on every theme (FILL, at 7%, vanished on the light ones)
// A drawer waiting for its data shows the shape of what is coming (pulsing rows), not a blank panel.
const SkeletonRows = ({ n = 9 }) => (
  <div role="status" aria-label="Loading" style={{ display: 'grid', gap: 4 }}>
    <style>{'@keyframes lnvPulse { 0%, 100% { opacity: 0.45 } 50% { opacity: 1 } }'}</style>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 0', animation: `lnvPulse 1.4s ease-in-out ${i * 0.08}s infinite` }}>
        <span style={{ width: 42, height: 42, borderRadius: 10, background: SKEL, flexShrink: 0 }} />
        <span style={{ flex: 1, display: 'grid', gap: 7 }}>
          <span style={{ height: 12, width: `${48 + (i * 17) % 34}%`, borderRadius: 6, background: SKEL }} />
          <span style={{ height: 10, width: `${28 + (i * 23) % 30}%`, borderRadius: 5, background: SKEL }} />
        </span>
      </div>
    ))}
  </div>
)
const Loading = () => <div style={{ padding: `18px 30px 0 ${PADX}px` }}><SkeletonRows /></div>

const matches = (q, ...fields) => !q || fields.some(f => String(f || '').toLowerCase().includes(q.toLowerCase()))

// Artists or labels: A–Z with letter headings, most posted, or recently posted.
// `totalOf(name, posts)`: the size of that artist's / label's Discogs catalogue, when it's known.
const postCount = ps => ps.reduce((n, p) => n + (p.discogsOnly ? 0 : 1), 0)
function NameList({ groups, sort, filter, sub, onOpen, noun, totalOf }) {
  let rows = [...groups.entries()].filter(([name, ps]) => matches(filter, name, sub(ps)))
  rows.sort(sort === 'count' ? (a, b) => postCount(b[1]) - postCount(a[1]) || a[0].localeCompare(b[0])
    : sort === 'new' ? (a, b) => b[1][0].id - a[1][0].id  // real posts come first in a group; imported records have negative ids
    : (a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
  if (!rows.length) return <Empty>No {noun} match “{filter}”.</Empty>
  let last = ''
  return rows.map(([name, ps]) => {
    const L = sort === 'az' ? (name.normalize('NFD')[0] || '').toUpperCase() : ''
    const letter = L && L !== last ? <div key={'L' + L} style={{ fontFamily: SANS, fontWeight: 900, fontSize: 25.5, color: TER, margin: '16px 0 2px' }}>{L}</div> : null
    if (L) last = L
    return [letter, (
      <Row key={name} onClick={() => onOpen(name)}>
        <CoverStack posts={ps} />
        <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          <span style={{ fontFamily: SANS, fontSize: 14, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub(ps)}</span>
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12.5, color: TER, textAlign: 'right', whiteSpace: 'nowrap', lineHeight: 1.5, fontVariantNumeric: 'tabular-nums' }}>
          {(() => {
            const total = totalOf?.(name, ps)
            return <>{plural(postCount(ps), 'post')}<br />{total != null ? `${total.toLocaleString('en-GB')} in catalogue` : ''}</>
          })()}
        </span>
      </Row>
    )]
  })
}

function group(posts, keys) {
  const m = new Map()
  for (const p of posts) for (const k of uniq(keys(p))) { if (!m.has(k)) m.set(k, []); m.get(k).push(p) }
  return m // posts arrive newest first, so each group is too
}

const SORTS = [['az', 'A–Z'], ['count', 'Most posted'], ['new', 'Recently posted']]

function Facts({ lines }) {
  return <div style={{ fontFamily: MONO, fontSize: 12.5, color: SEC, lineHeight: 1.7, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{lines.filter(Boolean).map((l, i) => <div key={i}>{l}</div>)}</div>
}
const yearSpan = ps => { const ys = uniq(ps.map(p => p.year)).sort(); return ys.length > 1 ? `${ys[0]} – ${ys[ys.length - 1]}` : ys[0] || '' }

// ── Discography (2026-10-02) ──────────────────────────────────────────────────
// "The artist should show everything they've done": under an artist's or
// label's own LNV posts, their WHOLE Discogs catalogue — from the backend's
// catalogue crawl (GET /discogs/{artist|label}/:id/releases), 100 at a time,
// searchable. Same type tags and role pills as the spotlight list
// (lib/catalogue). A release already on LNV jumps to its post; anything else
// opens on Discogs.

// The Discogs id behind a name, from any post that carries it.
function discogsIdOf(kind, name, posts) {
  for (const p of posts) {
    const id = kind === 'artist' ? p.artist_ids?.[name] : p.labels.find(l => l.name === name)?.id
    if (id) return id
  }
  return null
}

function rolePillStyle(group) {
  const base = { fontFamily: SANS, fontWeight: 600, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap', border: '1px solid transparent', justifySelf: 'start' }
  if (group === 'main') return { ...base, background: 'var(--theme-accent)', color: '#fff' }
  return { ...base, color: group === 'guest' ? TER : PRI, borderColor: group === 'guest' ? LINE : SEC, borderStyle: group === 'prod' ? 'dashed' : 'solid' }
}

function Discography({ kind, id: idFromPosts, name, allPosts }) {
  const { jump } = useDrawerNav()
  // A track artist or remixer has no Discogs id on the post: look the name up (exact single match only).
  const { data: found } = useQuery({
    queryKey: ['discogs-artist-id', name],
    queryFn: async () => { const r = await fetch(`${API}/discogs/artist-id?name=${encodeURIComponent(name)}`); return r.ok ? (await r.json()).id : null },
    enabled: kind === 'artist' && !idFromPosts && !!name,
    staleTime: Infinity,
  })
  const id = idFromPosts || found || null
  const [openRel, setOpenRel] = useState(null) // 'type:id' of the release open in place
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [jumpTo, setJumpTo] = useState(null) // a decade chip: 1990 | 'unknown' | null (from the top)
  useEffect(() => { const t = setTimeout(() => setQ(query.trim()), 300); return () => clearTimeout(t) }, [query])

  const qc = useQueryClient()
  const pages = useInfiniteQuery({
    queryKey: ['drawer-discography', kind, id, q, jumpTo],
    queryFn: async ({ pageParam }) => {
      const qs = new URLSearchParams({ offset: String(pageParam), limit: '100', q })
      // The first page also asks for the count per decade (the chips); with a chip picked it starts at that decade, and the next pages follow on from there.
      if (pageParam === 0) { qs.set('decades', '1'); if (jumpTo != null) qs.set('decade', String(jumpTo)) }
      const r = await fetch(`${API}/discogs/${kind}/${id}/releases?${qs}`)
      if (!r.ok) throw new Error(`Discogs catalogue: ${r.status}`)
      return r.json()
    },
    // A failed load (Discogs down, a network blip) retries once by itself,
    // then offers "Try again" (2026-10-06).
    retry: 1,
    retryDelay: 2000,
    initialPageParam: 0,
    getNextPageParam: last => {
      if (!last) return undefined
      const next = last.pagination.offset + last.releases.length
      return next < last.pagination.matched ? next : undefined
    },
    enabled: !!id,
    staleTime: 60_000,
    refetchInterval: qy => (qy.state.data?.pages?.[0]?.crawl?.done === false ? 6000 : false),
  })
  const first = pages.data?.pages?.[0]
  const rows = (pages.data?.pages || []).flatMap(pg => pg?.releases || [])

  // Masters come without format/label: their main release's, from the same
  // slow background queue the spotlight uses.
  const infoIds = rows.filter(r => r.type === 'master' && r.mainRelease).map(r => r.mainRelease).slice(0, 300)
  const { data: info } = useQuery({
    queryKey: ['spotlight-release-info', infoIds.join(',')],
    queryFn: async () => { const r = await fetch(`${API}/discogs/release-info?ids=${infoIds.join(',')}`); return r.ok ? r.json() : { info: {} } },
    enabled: infoIds.length > 0,
    staleTime: Infinity,
    refetchInterval: qy => (qy.state.data?.pending > 0 ? 5000 : false),
  })

  const postByRelease = new Map(allPosts.filter(p => p.discogs_id).map(p => [p.discogs_id, p]))
  const total = first?.pagination?.items || 0
  const crawl = first?.crawl
  const right = !first ? '' : crawl && !crawl.done
    ? `collecting ${crawl.have.toLocaleString('en-GB')} of ${crawl.total.toLocaleString('en-GB')}`
    : `${total.toLocaleString('en-GB')} on Discogs`
  // Decade chips (2026-10-22): jump straight to a decade of a long catalogue. The server counts releases per decade and, given `decade`, starts there.
  const decadeList = first?.decades || []
  const decadeChips = total > 100 && decadeList.length > 1 ? (
    <div role="group" aria-label="Jump to a decade" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '0 0 10px' }}>
      {[{ key: null, label: 'All' }, ...decadeList.map(d => ({ key: d.decade == null ? 'unknown' : d.decade, label: d.decade == null ? 'Undated' : `${d.decade}s`, n: d.n }))].map(c => {
        const on = jumpTo === c.key
        return (
          <button key={String(c.key)} onClick={() => setJumpTo(c.key)} aria-pressed={on} title={c.n ? `${c.n.toLocaleString('en-GB')} releases` : 'From the newest'}
            style={{ border: `1px solid ${on ? PRI : LINE}`, borderRadius: 99, padding: '4px 12px', background: on ? PRI : 'transparent', color: on ? 'var(--theme-showcase)' : SEC, fontFamily: SANS, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{c.label}</button>
        )
      })}
    </div>
  ) : null
  const COLS = kind === 'artist' ? '50px minmax(0, 1fr) 76px 40px' : '50px minmax(0, 1fr) 40px'

  if (!id) return <>
    <SectionHead left={kind === 'artist' ? 'Discography' : 'Full catalogue'} />
    <Empty>{name} isn't linked to Discogs yet, so there's no full {kind === 'artist' ? 'discography' : 'catalogue'} to show.</Empty>
  </>

  return <>
    <SectionHead left={kind === 'artist' ? 'Discography' : 'Full catalogue'} right={right} />
    {total > 20 && (
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, background: FILL, border: `1px solid ${LINE}`, borderRadius: 99, padding: '6px 14px', margin: '2px 0 8px' }}>
        <span aria-hidden="true" style={{ color: TER }}>⌕</span>
        <input id={`discography-search-${kind}-${id}`} value={query} onChange={e => setQuery(e.target.value)}
          placeholder={`Search ${total.toLocaleString('en-GB')} releases`} aria-label={`Search ${name}'s releases`}
          style={{ border: 0, outline: 0, background: 'none', flex: 1, minWidth: 0, fontFamily: SANS, fontSize: 15, color: PRI }} />
        {q && first && <span style={{ fontFamily: MONO, fontSize: 12, color: TER }}>{first.pagination.matched.toLocaleString('en-GB')} found</span>}
      </label>
    )}
    {decadeChips}
    {!first ? (pages.isLoading || pages.isFetching ? <><Empty>Pulling the Discogs catalogue…</Empty><SkeletonRows n={5} /></> : (
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '20px 0' }}>
        <span style={{ fontFamily: SANS, fontSize: 15, color: SEC }}>Couldn’t load the catalogue — Discogs didn’t answer.</span>
        {/* A fresh start, not refetch(): a retry paused while the tab was hidden would just keep waiting. */}
        <button onClick={() => qc.resetQueries({ queryKey: ['drawer-discography', kind, id, q, jumpTo] })}
          style={{ border: `1px solid ${LINE}`, borderRadius: 99, padding: '7px 16px', background: FILL, color: PRI, fontFamily: SANS, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Try again</button>
      </div>
    ))
      : !rows.length ? <Empty>{q ? `No releases match “${q}”.` : 'Nothing found on Discogs.'}</Empty>
      : rows.map(r => {
          const mi = r.type === 'master' ? info?.info?.[r.mainRelease] : null
          const group = kind === 'artist' ? roleGroup(r.role || '') : null
          const onSite = r.type !== 'master' ? postByRelease.get(r.id) : null
          // "· 609 versions": pressings the duplicate comber folded into this row.
          const versions = r.versions > 1 ? `${r.versions.toLocaleString('en-GB')} versions` : ''
          // The artist and label names in the sub-line open their own drawers (2026-10-23).
          const subParts = kind === 'label'
            ? [r.artist && <NameLinks key="a" kind="artist" names={r.artist} />, r.catno && !/^none$/i.test(r.catno) ? r.catno : '', versions]
            : [group !== 'main' && r.artist && <NameLinks key="a" kind="artist" names={r.artist} />, cleanLabelName(r.label || mi?.label || '') && <NameLinks key="l" kind="label" names={[cleanLabelName(r.label || mi?.label || '')]} />, versions]
          const sub = subParts.filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))
          // On LNV: go to the post. Otherwise open it here — tracklist and
          // players, like the spotlights (2026-10-06; it used to open Discogs).
          const rk = `${r.type}:${r.id}`, isOpen = openRel === rk
          const open = () => onSite ? jump(onSite.id) : setOpenRel(isOpen ? null : rk)
          return (<div key={rk}>
            <Row onClick={open} style={{ display: 'grid', gridTemplateColumns: COLS, gap: 12, padding: '7px 10px', ...(isOpen ? { background: HOVER } : null) }}>
              <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', textAlign: 'center', border: `1px solid ${TER}`, borderRadius: 5, padding: '2px 0', color: PRI }}>{releaseTag(r.format || mi?.format || '', r.title)}</span>
              <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {onSite && <span title={`On LNV as ${pad(onSite.id)}`} style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: 'var(--theme-accent)', marginRight: 7, verticalAlign: 'middle' }} />}
                  {r.title}
                </span>
                {sub.length > 0 && <span style={{ fontFamily: SANS, fontStyle: 'italic', fontSize: 13.5, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub.map((x, i) => <span key={i}>{x}</span>)}</span>}
              </span>
              {kind === 'artist' && <span style={rolePillStyle(group)}>{ROLE_PILL[group]}</span>}
              <span style={{ fontFamily: MONO, fontSize: 12, color: TER, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.year || ''}</span>
            </Row>
            {isOpen && <ReleasePreview release={r} artistName={kind === 'artist' ? name : r.artist || ''} digRef={name} />}
          </div>)
        })}
    {pages.hasNextPage && (
      <button onClick={() => pages.fetchNextPage()} disabled={pages.isFetchingNextPage}
        style={{ marginTop: 10, border: `1px solid ${LINE}`, background: 'none', borderRadius: 99, padding: '5px 14px', fontFamily: SANS, fontSize: 13, color: SEC, cursor: 'pointer' }}>
        {pages.isFetchingNextPage ? 'Loading…' : 'Show 100 more'}
      </button>
    )}
  </>
}

// ── Artists ───────────────────────────────────────────────────────────────────
export function ArtistsDrawer({ filter: initial, _n }) {
  const { data, isLoading } = useBrowse()
  const { data: mine } = useDiscogsRecords()   // your imported Discogs records join the list (2026-10-09)
  const { data: totals } = useCatalogueTotals()
  const [selected, setSelected] = useState(initial || null)
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState('az')
  // A name clicked elsewhere (a card, a profile) arrives as a new command number: show it. A plain open keeps where you were.
  const [cmd, setCmd] = useState(_n)
  if (_n !== cmd) { setCmd(_n); if (initial) { setSelected(initial); setFilter('') } }
  if (isLoading || !data) return <><DrawerHead title="Artists" count="" /><Loading /></>
  const records = [...data.filter(p => !isLiveSet(p)), ...discogsPseudoPosts(mine?.records)]
  // A compilation sits under every artist on its tracks too, not only the post's own artist.
  const groups = group(records, p => [...p.artists, ...(p.track_artists || [])].filter(a => !isVarious(a)))

  if (selected) {
    const ps = groups.get(selected) || []
    const real = ps.filter(p => !p.discogsOnly), fromDiscogs = ps.filter(p => p.discogsOnly)
    const enc = encodeURIComponent(selected)
    return <>
      <DrawerHead title={selected} count={plural(real.length, 'post')} crumb="Artists" onBack={() => setSelected(null)} action={!/^various( artists)?$/i.test(selected) && <span style={{ display: 'flex', gap: 10, alignSelf: 'center' }}><FavHeart kind="artist" name={selected} size={24} style={{ color: SEC }} /><LaterButton kind="artist" name={selected} size={22} style={{ color: SEC }} /></span>} />
      <DrawerBody>
        <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', gap: 16, alignItems: 'end', margin: '6px 0 4px' }}>
          <Cover src={ps[0]?.cover} size={96} radius={18} />
          <div style={{ display: 'grid', gap: 8 }}>
            <Facts lines={[uniq(ps.flatMap(p => p.labels.map(l => l.name))).join(' · '), yearSpan(ps)]} />
            <Tags names={uniq(ps.flatMap(p => p.genres)).slice(0, 8)} />
          </div>
        </div>
        <SectionHead left="On the feed" right="newest first" />
        {real.length ? real.map(p => <PostRow key={p.id} post={p} right={<>{p.labels[0]?.name || ''}{p.year ? <><br />{p.year}</> : null}</>} />) : <Empty>No posts by {selected} yet.</Empty>}
        {fromDiscogs.length > 0 && <><SectionHead left="On your Discogs" /><MineRows records={fromDiscogs} /></>}
        <Discography kind="artist" id={discogsIdOf('artist', selected, ps)} name={selected} allPosts={data} />
        <SectionHead left="Elsewhere" />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <ExtLink href={`https://www.discogs.com/search/?q=${enc}&type=artist`}>◈ Discogs</ExtLink>
          <ExtLink href={`https://www.youtube.com/results?search_query=${enc}`}>▶ YouTube</ExtLink>
        </div>
      </DrawerBody>
    </>
  }
  return <>
    <DrawerHead title="Artists" count={plural(groups.size, 'artist')} filter={filter} setFilter={setFilter}><Chips options={SORTS} value={sort} onChange={setSort} /></DrawerHead>
    <DrawerBody><NameList groups={groups} sort={sort} filter={filter} noun="artists" onOpen={setSelected} sub={ps => uniq(ps.flatMap(p => p.labels.map(l => l.name))).join(' · ')} totalOf={(name, ps) => totals?.artist?.[discogsIdOf('artist', name, ps)] ?? null} /></DrawerBody>
  </>
}

// Your imported Discogs records under an artist or label: open one in place, like the discography rows.
function MineRows({ records }) {
  const [open, setOpen] = useState(null)
  return records.map(p => (
    <div key={p.id}>
      <Row onClick={() => setOpen(open === p.discogs_id ? null : p.discogs_id)} style={{ display: 'grid', gridTemplateColumns: '40px minmax(0, 1fr) auto', gap: 12, alignItems: 'center', padding: '7px 10px', ...(open === p.discogs_id ? { background: HOVER } : null) }}>
        <Cover src={p.cover} size={40} radius={8} />
        <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
          <span style={{ fontFamily: SANS, fontStyle: 'italic', fontSize: 13.5, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[p.artists.join(', '), p.labels[0]?.name, p.labels[0]?.catno].filter(Boolean).join(' · ')}</span>
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: TER }}>{p.year || ''}{p.lists?.includes('wantlist') && !p.lists.includes('collection') ? ' · want' : ''}</span>
      </Row>
      {open === p.discogs_id && <ReleasePreview release={{ id: p.discogs_id, type: 'release', thumb: p.cover, year: p.year }} artistName={p.artists[0] || ''} digRef="your Discogs" />}
    </div>
  ))
}

const ExtLink = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" style={{ border: `1px solid ${LINE}`, borderRadius: 99, padding: '3px 10px', fontFamily: SANS, fontSize: 13, color: SEC, textDecoration: 'none' }}>{children}</a>
)

// ── Labels added from Bandcamp (2026-10-22) ───────────────────────────────────
// A label that is not on Discogs (or not findable there): paste its Bandcamp page, check what we read
// and whether it is one we already know ("Is this the label you meant?"), then confirm. Nothing is saved
// until the confirm. Backend: services/customLabels.js (/api/custom-labels).
function useCustomLabels() {
  return useQuery({
    queryKey: ['custom-labels'],
    queryFn: async () => { const r = await fetch(`${API}/custom-labels`, { headers: authHeaders() }); return r.ok ? (await r.json()).labels : [] },
    staleTime: 60_000,
  })
}
async function labelPost(path, body) {
  const r = await fetch(`${API}/custom-labels/${path}`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), { status: r.status })
  return j
}

const smallBtn = (primary, disabled) => ({ border: `1px solid ${primary ? 'transparent' : LINE}`, background: primary ? 'var(--theme-accent)' : 'none', color: primary ? '#fff' : SEC, borderRadius: 99, padding: '6px 16px', fontFamily: SANS, fontWeight: 600, fontSize: 14, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1 })

function AddLabelPanel({ onDone, onCancel }) {
  const qc = useQueryClient()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [pv, setPv] = useState(null)
  const [pick, setPick] = useState(null)    // 'new' | 'd<discogsId>'
  const [name, setName] = useState('')
  const reset = () => { setPv(null); setPick(null); setErr('') }

  if (!isLoggedIn()) return <div style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: 14, margin: '8px 0', fontFamily: SANS, fontSize: 15, color: SEC }}>Sign in to add a label. <button onClick={onCancel} style={smallBtn(false)}>Close</button></div>

  const lookUp = async e => {
    e?.preventDefault()
    if (!url.trim() || busy) return
    setBusy(true); setErr('')
    try {
      const out = await labelPost('preview', { url: url.trim() })
      if (out.alreadyAdded) { qc.invalidateQueries({ queryKey: ['custom-labels'] }); onDone(out.alreadyAdded.id); return }
      setPv(out); setName(out.label.name); setPick(null)
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  const confirm = async () => {
    if (!pick || busy) return
    setBusy(true); setErr('')
    try {
      const body = pick === 'new' ? { previewId: pv.previewId, action: 'new', name } : { previewId: pv.previewId, action: 'link', discogsId: Number(pick.slice(1)), name }
      const { label } = await labelPost('confirm', body)
      qc.invalidateQueries({ queryKey: ['custom-labels'] })
      onDone(label.id)
    } catch (ex) {
      setErr(ex.message)
      if (ex.status === 410) reset()   // the preview expired: start again
    } finally { setBusy(false) }
  }

  const box = { border: `1px solid ${LINE}`, borderRadius: 14, padding: 14, margin: '8px 0 4px', display: 'grid', gap: 12 }
  const input = { flex: 1, minWidth: 0, border: `1px solid ${LINE}`, background: FILL, borderRadius: 99, padding: '7px 14px', fontFamily: SANS, fontSize: 15, color: PRI, outline: 0 }
  const L = pv?.label
  return (
    <div style={box}>
      {!pv ? <>
        <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 16 }}>Add a label from Bandcamp</div>
        <div style={{ fontFamily: SANS, fontSize: 14, color: SEC }}>Paste the label's own Bandcamp page. We read its releases once, you check it is the right label, then it joins the list.</div>
        <form onSubmit={lookUp} style={{ display: 'flex', gap: 8 }}>
          <input autoFocus value={url} onChange={e => setUrl(e.target.value)} placeholder="https://name.bandcamp.com" aria-label="Bandcamp page of the label" style={input} />
          <button type="submit" disabled={busy || !url.trim()} style={smallBtn(true, busy || !url.trim())}>{busy ? 'Reading…' : 'Look it up'}</button>
          <button type="button" onClick={onCancel} style={smallBtn(false)}>Cancel</button>
        </form>
      </> : <>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Cover src={L.image} size={64} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 19 }}>{L.name}</div>
            <div style={{ fontFamily: MONO, fontSize: 12.5, color: TER, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{[L.location, plural(L.releaseCount, 'release')].filter(Boolean).join(' · ')}</div>
            <a href={L.url} target="_blank" rel="noopener noreferrer" style={{ fontFamily: SANS, fontSize: 13, color: SEC }}>View on Bandcamp ↗</a>
          </div>
        </div>
        {pv.sample.length > 0 && <div style={{ fontFamily: SANS, fontSize: 14, color: SEC, display: 'grid', gap: 2 }}>
          {pv.sample.slice(0, 4).map(s => <div key={s.link} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><b style={{ color: PRI }}>{s.title}</b>{s.artist ? ` · ${s.artist}` : ''}</div>)}
          {L.releaseCount > 4 && <div style={{ color: TER }}>+ {L.releaseCount - 4} more</div>}
        </div>}
        <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 16 }}>{pv.question}</div>
        {pv.matches.length > 0 && <div style={{ fontFamily: SANS, fontSize: 14, color: SEC }}>Discogs has labels with similar names. Pick the right one so two different labels don't get mixed up.</div>}
        <div role="radiogroup" aria-label={pv.question} style={{ display: 'grid', gap: 6 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontFamily: SANS, fontSize: 15, cursor: 'pointer' }}>
            <input type="radio" name="label-pick" checked={pick === 'new'} onChange={() => setPick('new')} />
            <span><b>Yes, add “{L.name}” as a new label</b>{pv.matches.length > 0 ? ' (it is none of the ones below)' : ''}</span>
          </label>
          {pv.matches.filter(m => m.source === 'discogs').slice(0, 4).map(m => (
            <label key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontFamily: SANS, fontSize: 15, cursor: 'pointer' }}>
              <input type="radio" name="label-pick" checked={pick === 'd' + m.id} onChange={() => setPick('d' + m.id)} />
              <span>It is the same label as <b>{m.name}</b> on Discogs{m.sameBandcamp ? <i style={{ color: 'var(--theme-accent)' }}> · Discogs lists this Bandcamp page</i> : null}{' '}
                {m.url && <a href={m.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ color: SEC, fontSize: 13 }}>open ↗</a>}</span>
            </label>
          ))}
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontFamily: SANS, fontSize: 14, color: SEC }}>Name shown <input value={name} onChange={e => setName(e.target.value)} maxLength={80} style={input} /></label>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={confirm} disabled={!pick || busy} style={smallBtn(true, !pick || busy)}>{busy ? 'Adding…' : pick ? 'Confirm' : 'Pick one to confirm'}</button>
          <button onClick={reset} style={smallBtn(false)}>No, not this one</button>
        </div>
      </>}
      {err && <div role="alert" style={{ fontFamily: SANS, fontSize: 14, color: 'var(--theme-accent)' }}>{err}</div>}
    </div>
  )
}

function CustomLabelRows({ labels, filter, onOpen }) {
  const shown = (labels || []).filter(l => matches(filter, l.name))
  if (!shown.length) return null
  return <>
    <SectionHead left="Added from Bandcamp" right={plural(shown.length, 'label')} />
    {shown.map(l => (
      <Row key={l.id} onClick={() => onOpen(l.id)}>
        <Cover src={l.image} size={40} radius={9} />
        <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
          <span style={{ fontFamily: SANS, fontSize: 14, color: SEC }}>{l.location || 'Bandcamp'}</span>
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12.5, color: TER, whiteSpace: 'nowrap' }}>{plural(l.releaseCount, 'release')}</span>
      </Row>
    ))}
  </>
}

function CustomLabelDetail({ id, onBack }) {
  const qc = useQueryClient()
  const { data: labels } = useCustomLabels()
  const label = (labels || []).find(l => l.id === id)
  const { data: cat, isLoading } = useQuery({
    queryKey: ['custom-label-releases', id],
    queryFn: async () => { const r = await fetch(`${API}/discogs/label/${-id}/releases?limit=200`); return r.ok ? r.json() : { releases: [] } },
    staleTime: 60_000,
  })
  const [err, setErr] = useState('')
  const remove = async () => {
    if (!window.confirm(`Remove ${label.name} from the site? Its releases here go too (the Bandcamp page is untouched).`)) return
    try {
      const r = await fetch(`${API}/custom-labels/${id}`, { method: 'DELETE', headers: authHeaders() })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not remove it.')
      qc.invalidateQueries({ queryKey: ['custom-labels'] }); onBack()
    } catch (ex) { setErr(ex.message) }
  }
  if (!label) return <><DrawerHead title="Label" count="" crumb="Labels" onBack={onBack} /><Loading /></>
  const rows = cat?.releases || []
  return <>
    <DrawerHead title={label.name} count={plural(label.releaseCount, 'release')} crumb="Labels" onBack={onBack} />
    <DrawerBody>
      <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', gap: 16, alignItems: 'end', margin: '6px 0 4px' }}>
        <Cover src={label.image} size={96} round />
        <div style={{ display: 'grid', gap: 8 }}>
          <Facts lines={[label.location, 'Added from Bandcamp']} />
          {label.bio && <div style={{ fontFamily: SANS, fontSize: 14, color: SEC, whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{label.bio}</div>}
        </div>
      </div>
      <SectionHead left="Releases" right="on Bandcamp" />
      {isLoading ? <Loading /> : rows.length ? rows.map(r => (
        <a key={r.id} href={r.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
          <Row style={{ pointerEvents: 'none' }}>
            <Cover src={r.thumb} size={40} radius={9} />
            <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
              <span style={{ fontFamily: SANS, fontSize: 14, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.artist || ''}</span>
            </span>
            <span style={{ fontFamily: MONO, fontSize: 12.5, color: TER }}>↗</span>
          </Row>
        </a>
      )) : <Empty>No releases were found on that page.</Empty>}
      <SectionHead left="Elsewhere" />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <ExtLink href={label.url}>◈ Bandcamp</ExtLink>
        {label.discogsId && <ExtLink href={`https://www.discogs.com/label/${label.discogsId}`}>◈ Discogs</ExtLink>}
        {label.mine && <button onClick={remove} style={{ ...smallBtn(false), fontSize: 13 }}>Remove this label</button>}
      </div>
      {err && <div role="alert" style={{ fontFamily: SANS, fontSize: 14, color: 'var(--theme-accent)', marginTop: 8 }}>{err}</div>}
    </DrawerBody>
  </>
}

// On a Discogs label's page: "also on Bandcamp" when someone linked that label's Bandcamp page.
function BandcampAlso({ discogsId, onOpen }) {
  const { data } = useQuery({
    queryKey: ['custom-label-lookup', discogsId],
    queryFn: async () => { const r = await fetch(`${API}/custom-labels/lookup?discogs_id=${discogsId}`); return r.ok ? (await r.json()).label : null },
    enabled: !!discogsId, staleTime: 5 * 60_000,
  })
  return data ? <button onClick={() => onOpen(data.id)} style={{ border: `1px solid ${LINE}`, background: 'none', borderRadius: 99, padding: '3px 10px', fontFamily: SANS, fontSize: 13, color: SEC, cursor: 'pointer' }}>◈ Bandcamp releases</button> : null
}

// ── Labels ────────────────────────────────────────────────────────────────────
export function LabelsDrawer({ filter: initial, _n }) {
  const { data, isLoading } = useBrowse()
  const { data: mine } = useDiscogsRecords()   // your imported Discogs records join the list (2026-10-09)
  const { data: totals } = useCatalogueTotals()
  const { data: custom } = useCustomLabels()
  const [selected, setSelected] = useState(initial || null)
  const [customId, setCustomId] = useState(null)   // a label added from Bandcamp, open
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState('az')
  // A name clicked elsewhere (a card, a profile) arrives as a new command number: show it. A plain open keeps where you were.
  const [cmd, setCmd] = useState(_n)
  if (_n !== cmd) { setCmd(_n); if (initial) { setSelected(initial); setCustomId(null); setFilter('') } }
  if (customId != null) return <CustomLabelDetail id={customId} onBack={() => setCustomId(null)} />
  if (isLoading || !data) return <><DrawerHead title="Labels" count="" /><Loading /></>
  const records = [...data.filter(p => !isLiveSet(p)), ...discogsPseudoPosts(mine?.records)]
  const groups = group(records, p => p.labels.map(l => l.name))
  const artistsOf = ps => uniq(ps.flatMap(p => p.artists.filter(a => !isVarious(a))))

  if (selected) {
    const ps = [...(groups.get(selected) || [])].sort((a, b) => (a.year || 9999) - (b.year || 9999) || a.id - b.id)
    const real = ps.filter(p => !p.discogsOnly), fromDiscogs = ps.filter(p => p.discogsOnly)
    return <>
      <DrawerHead title={selected} count={plural(real.length, 'post')} crumb="Labels" onBack={() => setSelected(null)} action={<span style={{ display: 'flex', gap: 10, alignSelf: 'center' }}><FavHeart kind="label" name={selected} size={24} style={{ color: SEC }} /><LaterButton kind="label" name={selected} size={22} style={{ color: SEC }} /></span>} />
      <DrawerBody>
        <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', gap: 16, alignItems: 'end', margin: '6px 0 4px' }}>
          <Cover src={ps[0]?.cover} size={96} round />
          <div style={{ display: 'grid', gap: 8 }}>
            <Facts lines={[artistsOf(ps).join(' · '), yearSpan(ps)]} />
            <Tags names={uniq(ps.flatMap(p => p.genres)).slice(0, 8)} />
          </div>
        </div>
        <SectionHead left="On the feed" right="by year" />
        {real.length ? real.map(p => <PostRow key={p.id} post={p} right={<>{p.labels.find(l => l.name === selected)?.catno || ''}{p.year ? <><br />{p.year}</> : null}</>} />) : <Empty>No posts on {selected} yet.</Empty>}
        {fromDiscogs.length > 0 && <><SectionHead left="On your Discogs" /><MineRows records={fromDiscogs} /></>}
        <Discography kind="label" id={discogsIdOf('label', selected, ps)} name={selected} allPosts={data} />
        <SectionHead left="Elsewhere" />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExtLink href={`https://www.discogs.com/search/?q=${encodeURIComponent(selected)}&type=label`}>◈ Discogs</ExtLink>
          <BandcampAlso discogsId={discogsIdOf('label', selected, ps)} onOpen={setCustomId} />
        </div>
      </DrawerBody>
    </>
  }
  const openCustom = id => { setAdding(false); setCustomId(id) }
  const addButton = <button onClick={() => setAdding(a => !a)} aria-expanded={adding} style={{ ...smallBtn(false), fontSize: 13, padding: '3px 12px' }}>＋ Add a label</button>
  return <>
    <DrawerHead title="Labels" count={plural(groups.size + (custom?.length || 0), 'label')} filter={filter} setFilter={setFilter}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}><Chips options={SORTS} value={sort} onChange={setSort} />{addButton}</div>
    </DrawerHead>
    <DrawerBody>
      {adding && <AddLabelPanel onDone={openCustom} onCancel={() => setAdding(false)} />}
      <NameList groups={groups} sort={sort} filter={filter} noun="labels" onOpen={setSelected} sub={ps => artistsOf(ps).slice(0, 3).join(' · ')} totalOf={(name, ps) => totals?.label?.[discogsIdOf('label', name, ps)] ?? null} />
      <CustomLabelRows labels={custom} filter={filter} onOpen={openCustom} />
    </DrawerBody>
  </>
}

// ── Genres ────────────────────────────────────────────────────────────────────
// Grouped the way Discogs does it: each genre with a bar for its share of
// the feed, and the styles posted under it beneath.
export function GenresDrawer({ filter: initial, _n }) {
  const { data, isLoading } = useBrowse()
  const [selected, setSelected] = useState(initial || null)
  const [filter, setFilter] = useState('')
  // A name clicked elsewhere (a card, a profile) arrives as a new command number: show it. A plain open keeps where you were.
  const [cmd, setCmd] = useState(_n)
  if (_n !== cmd) { setCmd(_n); if (initial) { setSelected(initial); setFilter('') } }
  if (isLoading || !data) return <><DrawerHead title="Genres" count="" /><Loading /></>
  const records = data.filter(p => !isLiveSet(p))
  const groups = group(records, p => p.genres)

  if (selected) {
    const ps = groups.get(selected) || []
    const alongside = [...group(ps, p => p.genres.filter(g => g !== selected)).entries()]
      .sort((a, b) => b[1].length - a[1].length).map(([name, l]) => ({ name, count: l.length }))
    return <>
      <DrawerHead title={selected} count={plural(ps.length, 'post')} crumb="Genres" onBack={() => setSelected(null)} />
      <DrawerBody>
        {alongside.length > 0 && <><SectionHead left={TOP_GENRES.has(selected) ? 'Styles' : 'Alongside it'} /><Tags names={alongside} /></>}
        <SectionHead left="On the feed" right="newest first" />
        {ps.length ? ps.map(p => <PostRow key={p.id} post={p} right={<>{p.labels[0]?.name || ''}{p.year ? <><br />{p.year}</> : null}</>} />) : <Empty>Nothing tagged {selected} yet.</Empty>}
      </DrawerBody>
    </>
  }

  const tops = [...groups.entries()].filter(([g]) => TOP_GENRES.has(g)).sort((a, b) => b[1].length - a[1].length)
  const max = Math.max(1, ...tops.map(t => t[1].length))
  const loose = [...groups.keys()].filter(g => !TOP_GENRES.has(g) && !tops.some(([, ps]) => ps.some(p => p.genres.includes(g))))
  const blocks = tops.map(([g, ps]) => {
    const styles = [...group(ps, p => p.genres.filter(s => !TOP_GENRES.has(s))).entries()]
      .filter(([s]) => matches(filter, s, g)).sort((a, b) => b[1].length - a[1].length)
    if (!matches(filter, g) && !styles.length) return null
    return (
      <div key={g} style={{ marginBottom: 10 }}>
        <Row onClick={() => setSelected(g)} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px' }}>
          <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 17 }}>{g}</span>
          <span style={{ fontFamily: MONO, fontSize: 12.5, color: TER }}>{plural(ps.length, 'post')}</span>
          <span style={{ gridColumn: '1 / -1', height: 4, borderRadius: 2, background: FILL, overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.round(ps.length / max * 100)}%`, background: 'var(--theme-accent)', borderRadius: 2 }} />
          </span>
        </Row>
        <div style={{ marginTop: 4 }}><Tags names={styles.map(([name]) => ({ name, count: groups.get(name).length }))} /></div>
      </div>
    )
  }).filter(Boolean)
  const looseShown = loose.filter(g => matches(filter, g))
  const styleCount = [...groups.keys()].filter(g => !TOP_GENRES.has(g)).length
  return <>
    <DrawerHead title="Genres" count={`${plural(tops.length, 'genre')} · ${plural(styleCount, 'style')}`} filter={filter} setFilter={setFilter} />
    <DrawerBody>
      {blocks}
      {looseShown.length > 0 && <><SectionHead left="Other tags" /><Tags names={looseShown.map(name => ({ name, count: groups.get(name).length }))} /></>}
      {!blocks.length && !looseShown.length && <Empty>No genres match “{filter}”.</Empty>}
    </DrawerBody>
  </>
}

// ── Live sets ─────────────────────────────────────────────────────────────────
// `filter` (2026-10-02): a live-set card's DJ name opens the drawer
// already filtered to that DJ's sets.
export function LiveDrawer({ filter: initial, _n }) {
  const { data, isLoading } = useBrowse()
  const { jump } = useDrawerNav()
  const [filter, setFilter] = useState(initial || '')
  const [where, setWhere] = useState('all')
  const [sort, setSort] = useState('dj') // 'dj' = grouped by DJ, 'new' = one list, newest first
  const [cmd, setCmd] = useState(_n)
  if (_n !== cmd) { setCmd(_n); if (initial) setFilter(initial) }
  if (isLoading || !data) return <><DrawerHead title="Live sets" count="" /><Loading /></>
  const sets = data.filter(isLiveSet).map(p => ({ ...p, ...liveInfo(p) }))
  // Same DJ, place and date posted more than once: flag the later ones.
  const seen = new Map()
  for (const s of [...sets].sort((a, b) => a.id - b.id)) {
    const k = [s.dj, s.where, s.date].join('|').toLowerCase()
    if (s.date && seen.has(k)) s.dupOf = seen.get(k); else seen.set(k, s.id)
  }
  const places = uniq(sets.map(s => s.where).filter(w => w !== '—'))
  const shown = sets.filter(s => (where === 'all' || s.where === where) && matches(filter, s.dj, s.where, s.title))
  // Sets arrive newest first, so each group (and the flat list) already is.
  const byDj = sort === 'new'
    ? (shown.length ? [['Recently posted', shown]] : [])
    : [...group(shown, s => [s.dj]).entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  return <>
    <DrawerHead title="Live sets" count={plural(sets.length, 'set')} filter={filter} setFilter={setFilter}>
      <Chips options={[['dj', 'By DJ'], ['new', 'Recently posted']]} value={sort} onChange={setSort} />
      {places.length > 1 && <Chips options={[['all', 'All'], ...places.map(p => [p, p])]} value={where} onChange={setWhere} />}
    </DrawerHead>
    <DrawerBody>
      {!sets.length && <Empty>No live sets posted yet.</Empty>}
      {sets.length > 0 && !shown.length && <Empty>No sets match.</Empty>}
      {byDj.map(([dj, list]) => (
        <div key={dj}>
          <SectionHead left={dj} right={plural(list.length, 'set')} />
          {list.map(s => {
            const yt = (s.stream_url || '').match(/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/)?.[1]
            const thumb = yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : s.cover
            return (
              <Row key={s.id} onClick={() => jump(s.id)} style={{ display: 'grid', gridTemplateColumns: '168px minmax(0, 1fr)', gap: 14 }}>
                {h => <>
                  <span style={{ position: 'relative', aspectRatio: '16 / 9', borderRadius: 14, overflow: 'hidden', background: thumb ? `#000 center/cover no-repeat url("${thumb}")` : 'linear-gradient(135deg, var(--theme-dark2), var(--theme-dark1))' }}>
                    <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'rgba(255,255,255,0.9)', fontSize: 20.5, textShadow: '0 1px 6px rgba(0,0,0,0.5)' }}>▶</span>
                  </span>
                  <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={{ fontFamily: MONO, fontSize: 14, color: TER }}>
                      {pad(s.id)}
                      {s.dupOf && <span title={`Same set as ${pad(s.dupOf)}`} style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--theme-accent)', border: '1px solid currentColor', borderRadius: 4, padding: '0 4px', marginLeft: 6 }}>duplicate of {pad(s.dupOf)}?</span>}
                    </span>
                    <span style={{ fontFamily: SANS, fontWeight: 800, fontSize: 19.5, letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.dj}</span>
                    <span style={{ fontFamily: SANS, fontStyle: 'italic', fontSize: 15, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[s.where !== '—' && s.where, s.date].filter(Boolean).join(' · ')}</span>
                    <span style={{ fontFamily: MONO, fontSize: 11.5, color: 'var(--theme-accent)', opacity: h ? 1 : 0 }}>go to set →</span>
                  </span>
                </>}
              </Row>
            )
          })}
        </div>
      ))}
    </DrawerBody>
  </>
}

// ── About (absorbed the old readme, 2026-10-01) ───────────────────────────────
export function AboutDrawer() {
  const h3 = { fontFamily: SANS, fontSize: 15, fontWeight: 700, color: PRI, margin: '22px 0 6px' }
  const p = { fontFamily: SANS, fontSize: 16, lineHeight: 1.55, color: SEC, margin: '0 0 8px', maxWidth: '46ch' }
  const kbd = { fontFamily: MONO, fontSize: 12.5, border: `1px solid ${LINE}`, borderRadius: 4, padding: '0 5px' }
  return <>
    <DrawerHead title="About" count="est. 2026" />
    <DrawerBody>
      <p style={{ ...p, fontSize: 19.5, color: PRI, marginTop: 6 }}>Chewing the Ceiling is a record shelf you scroll sideways, and the best way to see what other people are digging. Someone posts a record they love and says why; the site files it by artist, label and genre, links it to Discogs, and lets you play it right there.</p>
      <h3 style={h3}>Discover users and listen to their collections</h3>
      <p style={p}>Open anyone’s name to see their whole shelf: what they’ve posted, kept and highlighted, and the playlists they’ve made. Follow the people whose taste you trust and their records turn up in your feed. Friends’ shelves are the quickest way to find something you didn’t know you wanted, and the big catalogue is there for when you want to go deep.</p>
      <p style={p}>Make playlists, share them, and connect your Discogs name: your collection and wantlist come in as playlists you can dig through (private to you for now; sharing them with friends is next).</p>
      <h3 style={h3}>A database the community builds</h3>
      <p style={p}>Discogs gives every record its details, but the music itself is a link somebody found. Finding a playable link for every track is more than any one site can pay for, so this shelf is built by the people who use it. If a track has no player, look for <b style={{ color: PRI }}>Know where this is? Add a link</b> under it and paste a YouTube, SoundCloud or Spotify link.</p>
      <p style={p}>We check the link’s own title against the track. A good match plays for everyone straight away, with your name on it; an unsure one waits for two other people to say it’s right. Posting a record, adding a link, confirming one, highlighting a track and building a playlist all help the next person dig.</p>
      <h3 style={h3}>Finding your way</h3>
      <ul style={{ margin: 0, paddingLeft: 18, color: SEC, fontFamily: SANS, fontSize: 16, lineHeight: 1.7 }}>
        <li>Scroll or drag to move along the feed.</li>
        <li>Every post has a number, like a page. Press <kbd style={kbd}>/</kbd> and type <kbd style={kbd}>54</kbd> to go straight to it.</li>
        <li>The search finds artists, labels, genres, tracks and catalogue numbers.</li>
        <li>Click a cover to play it, or a track to play that one. ▶ on the strip plays something at random.</li>
      </ul>
      <h3 style={h3}>Highlights and replies</h3>
      <p style={p}>Tap ☆ on a track to highlight it. The poster picks the track they’re posting the record for, and everyone else can highlight the one they’d play, so a record’s best moments show up on the card. Replies sit under the post; the 🔒 sends one privately to whoever posted it. You can delete your own replies.</p>
      <h3 style={h3}>Playlists and your Discogs shelf</h3>
      <p style={p}>Add any track to a playlist with +. Playlists on a profile show up on the posts they contain (“In playlists”). Connect your Discogs name and your collection and wantlist become private playlists of their own.</p>
      {/* 2026-12-01: the profile's On repeat panel shows top plays (backend collectionsService profileOf / listeningHistory topPlays). Keep in step. */}
      <h3 style={h3}>Your data, and what your profile shows</h3>
      <p style={p}>Nothing about how you use the site is recorded unless you switch it on, under <b style={{ color: PRI }}>Your data</b> (your initial at the bottom of the strip). Switch on a listening history and it is yours: you can read it, take a copy and clear it any time.</p>
      <p style={p}>One place it can show: your profile’s <b style={{ color: PRI }}>On repeat</b> panel lists the tracks you play most, with how many times you’ve played each. It only exists if you keep a listening history, and visitors see it unless you hide it: hide the whole panel (the dot beside its name), just the play counts (“Show play counts”), or the whole showcase box. Nothing else about your listening is ever shown, and it never decides what plays or what turns up in anyone’s feed.</p>
      {/* 2026-10-04: the players are the platforms' own, ads included — so
          point people at the ways to hear them without. No ad-blocker
          suggestions: the YouTube embed terms forbid encouraging that. */}
      <h3 style={h3}>Listening without interruptions</h3>
      <p style={p}>The players here are each platform’s own, so their ads come with them. A few ways to keep the music going:</p>
      <ul style={{ margin: '0 0 8px', paddingLeft: 18, color: SEC, fontFamily: SANS, fontSize: 16, lineHeight: 1.7, maxWidth: '46ch' }}>
        <li><b style={{ color: PRI }}>Sign in to your platforms</b> in this browser — YouTube, SoundCloud, Mixcloud, Spotify. Your own account and settings follow you into the players here.</li>
        <li><b style={{ color: PRI }}>YouTube Premium</b> removes YouTube’s ads in these players too, as long as you’re signed in to YouTube.</li>
        <li><b style={{ color: PRI }}>Bandcamp has no ads</b> — and buying there pays artists directly. Look for the BUY ↗ link on a card.</li>
      </ul>
      <h3 style={h3}>Posting</h3>
      <p style={p}>Hit + on the feed, paste a Discogs, YouTube, SoundCloud, Bandcamp, Apple Music, Deezer or Tidal link, and the form fills itself in. Then say something about it: a line is enough, and it’s what starts the conversation. Prefer to write more? Choose “write a full post” for a title and a description.</p>
      {/* 2026-10-05: the introductions' rules, in full (Collect.jsx IntroCard,
          backend collectionsService introductionsFor). Keep them in step. */}
      <h3 style={h3}>Introductions <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 600, letterSpacing: '0.12em', border: `1px solid ${LINE}`, borderRadius: 99, padding: '1px 7px', verticalAlign: 'middle' }}>α ALPHA</span></h3>
      <p style={p}>Now and then your feed introduces someone you might like to follow. It's a fixed set of rules, written here in full. Nothing learns from you, and nothing is tuned to keep you scrolling.</p>
      <ol style={{ margin: '0 0 8px', paddingLeft: 20, color: SEC, fontFamily: SANS, fontSize: 16, lineHeight: 1.6, maxWidth: '46ch' }}>
        <li><b style={{ color: PRI }}>Your feed's order never changes.</b> Posts stay newest first; an introduction slots in between, at most once every eight cards and never before the eighth.</li>
        <li><b style={{ color: PRI }}>Every introduction says why:</b> people you follow follow them, you both post the same artists, labels or records — or both.</li>
        <li><b style={{ color: PRI }}>Only what people choose to post counts</b> — their posts and the records they ♥. Likes, plays, replies and time spent are never used.</li>
        <li><b style={{ color: PRI }}>Rarer is stronger.</b> Sharing a small label says more than sharing a big one.</li>
        <li><b style={{ color: PRI }}>Only people with at least 5 posts</b> are introduced, and nobody is suggested to more than 20 people a week.</li>
        <li><b style={{ color: PRI }}>× means no, for good.</b> Undo it on your profile.</li>
        <li><b style={{ color: PRI }}>Turn them off</b> any time — the switch is on your profile, under Friends' posts.</li>
      </ol>
      {/* 2026-10-06: the Community boards' rules, in full (lib/communityRules). */}
      <h3 style={h3}>Community boards <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 600, letterSpacing: '0.12em', border: `1px solid ${LINE}`, borderRadius: 99, padding: '1px 7px', verticalAlign: 'middle' }}>α ALPHA</span></h3>
      <p style={p}>The boards show who’s been digging in a style, so you can find people worth following. They’re fixed rules — nothing is tuned to keep you posting.</p>
      <ol style={{ margin: '0 0 8px', paddingLeft: 20, color: SEC, fontFamily: SANS, fontSize: 16, lineHeight: 1.6, maxWidth: '46ch' }}>
        {COMMUNITY_RULES.map(([b, rest]) => <li key={b}><b style={{ color: PRI }}>{b}</b> {rest}</li>)}
      </ol>
      <h3 style={h3}>Contact</h3>
      <p style={p}>hello@chewingtheceiling.com</p>
      <h3 style={h3}>Built with</h3>
      <p style={{ ...p, fontFamily: MONO, fontSize: 14 }}>React · Node · SQLite · Discogs API · YouTube Data API</p>
    </DrawerBody>
  </>
}

// "In playlists" / "Kept by" on a post card (2026-10-12): who has this record. Each row opens that person's feed or that
// public playlist, so people can find each other through the records they share.
export function PostListDrawer({ kind, title, post, lists = [], people = [] }) {
  const { close } = useDrawerNav()
  const isLists = kind === 'playlists'
  const rows = isLists ? lists : people
  const go = fn => { fn(); close?.() }
  const rowStyle = { display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '12px 4px', background: 'none', border: 'none', borderBottom: `1px solid ${LINE}`, cursor: 'pointer', textAlign: 'left', fontFamily: SANS, color: PRI }
  return (
    <>
      <DrawerHead title={title} count={`${rows.length}`}>
        {post && <div style={{ fontFamily: MONO, fontSize: 12.5, letterSpacing: '0.04em', textTransform: 'uppercase', color: SEC }}>{post}</div>}
      </DrawerHead>
      <DrawerBody>
        {rows.length === 0 && <div style={{ padding: '20px 4px', fontFamily: SANS, fontSize: 15, color: SEC }}>{isLists ? 'Not in any public playlist yet.' : 'Nobody has kept this yet.'}</div>}
        {isLists ? lists.map(pl => (
          <button key={pl.id} onClick={() => go(() => openPlaylistFeed({ token: pl.token, id: pl.id, name: pl.name }))} style={rowStyle}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block', fontWeight: 800, fontSize: 18, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pl.name}</b>
              <small style={{ fontFamily: MONO, fontSize: 12, color: TER }}>by {pl.owner} · {pl.track_count} track{pl.track_count === 1 ? '' : 's'}</small>
            </span>
            <span style={{ fontFamily: MONO, fontSize: 12, color: 'var(--theme-accent)' }}>open →</span>
          </button>
        )) : people.map(n => (
          <button key={n} onClick={() => go(() => openWall(n))} style={rowStyle}>
            <i style={{ width: 34, height: 34, borderRadius: '50%', background: SEC, color: 'var(--theme-bg)', display: 'grid', placeItems: 'center', font: '800 15px sans-serif', fontStyle: 'normal', flexShrink: 0 }}>{n[0]?.toUpperCase()}</i>
            <b style={{ flex: 1, fontWeight: 800, fontSize: 18 }}>{n}</b>
            <span style={{ fontFamily: MONO, fontSize: 12, color: 'var(--theme-accent)' }}>their feed →</span>
          </button>
        ))}
        {isLists && rows.length > 0 && <div style={{ padding: '14px 4px', fontFamily: MONO, fontSize: 11.5, color: TER }}>Public playlists only.</div>}
      </DrawerBody>
    </>
  )
}

// Shared with the walls and playlists drawers (CollectionDrawers.jsx).
// Names in a drawer row that open their own drawer (2026-10-23, "artist and label names must be clickable everywhere"): artist names to the artists drawer,
// label names to the labels drawer. `names` is a list, or one string with several names split at commas. Not for "Various".
function NameLinks({ kind, names, sep = ', ', style }) {
  const { openD3 } = useLayout() || {}
  const list = (Array.isArray(names) ? names : String(names || '').split(/\s*,\s+/)).map(n => String(n).trim()).filter(Boolean)
  const drawer = kind === 'label' ? 'labels' : 'artists'
  return list.map((n, i) => (
    <span key={n + i}>{i > 0 && sep}
      {/^various( artists)?$/i.test(n) ? n : (
        <span role="link" tabIndex={0} title={`Open ${n} in the ${drawer} drawer`}
          onClick={e => { e.stopPropagation(); openD3?.(drawer, { filter: n }) }} onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); openD3?.(drawer, { filter: n }) } }}
          style={{ cursor: 'pointer', textDecoration: 'underline dotted', textUnderlineOffset: 3, ...style }}>{n}</span>)}
    </span>
  ))
}

export { Chips, SectionHead, Row, Cover, Empty, Loading, ExtLink, NameLinks }
