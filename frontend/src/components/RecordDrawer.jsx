// A record opened as a playlist in the drawer (1 Dec 2026, gabriel: click a cover on the profile shelf and it opens as a playlist): its tracklist, played
// straight through by the queue (lib/queue) like any playlist, with "+ add to" for the whole record and a way back to its post.
import { useQuery } from '@tanstack/react-query'
import { useLayout } from '../context/LayoutContext'
import { authHeaders } from '../lib/auth'
import { playableTracks } from '../lib/collections'
import { queue, useQueue, currentTrack } from '../lib/queue'
import { DrawerHead, DrawerBody, Row, Cover, Empty, Loading, NameLinks } from './Drawers'
import { AddToPlaylistButton } from './Collect'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api'
const SANS = "'Barlow', sans-serif", MONO = "'IBM Plex Mono', monospace"
const SEC = 'var(--theme-text-sec)', TER = 'var(--theme-text-ter)', LINE = 'var(--theme-border)'
const pill = { borderWidth: 1, borderStyle: 'solid', borderColor: LINE, background: 'none', borderRadius: 99, padding: '4px 12px', fontFamily: SANS, fontSize: 13, color: SEC, cursor: 'pointer', whiteSpace: 'nowrap' }
const pillOn = { ...pill, background: 'var(--theme-accent)', borderColor: 'var(--theme-accent)', color: '#fff' }

export function RecordDrawer({ postId }) {
  const { jumpToPost, closeD3 } = useLayout() || {}
  const q = useQueue()
  const { data: post, isLoading, error } = useQuery({
    queryKey: ['post', postId], enabled: !!postId, staleTime: 5 * 60_000,
    queryFn: async () => { const r = await fetch(`${API}/posts/${postId}`, { headers: authHeaders() }); if (!r.ok) throw new Error('That record could not be opened.'); return r.json() },
  })
  if (error) return <><DrawerHead title="Record" count="" /><DrawerBody><Empty>{error.message}</Empty></DrawerBody></>
  if (isLoading || !post) return <><DrawerHead title="Record" count="" /><Loading /></>
  const tracks = playableTracks(post)
  const artist = post.artists?.[0]?.artist_name || post.artists?.[0]?.name || ''
  const list = { name: post.title }
  const playingUrl = currentTrack(q)?.url
  const play = (i = 0) => queue.start(list, tracks, i)
  return <>
    <DrawerHead title={post.title} count={`${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}`}>
      <div style={{ fontFamily: SANS, fontSize: 13.5, color: SEC }}>{[artist, post.year].filter(Boolean).join(' · ')}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button onClick={() => play(0)} disabled={!tracks.length} style={{ ...pillOn, opacity: tracks.length ? 1 : 0.5 }} title="Plays straight through, one track after another">▶ play all</button>
        <button onClick={() => { if (!q.shuffle) queue.toggleShuffle(); play(Math.floor(Math.random() * tracks.length)) }} disabled={!tracks.length} style={{ ...pill, opacity: tracks.length ? 1 : 0.5 }}>⇄ shuffle</button>
        <button onClick={() => { closeD3?.(); setTimeout(() => jumpToPost?.(post.id), 500) /* after the drawer is shut: the profile slides back first, then the feed goes to the post */ }} style={pill}>open post</button>
        <AddToPlaylistButton post={post} label="+ add all to a playlist" up={false} style={{ ...pill, color: SEC }} />
      </div>
    </DrawerHead>
    <DrawerBody>
      {!tracks.length && <Empty>No playable tracks on this record yet.</Empty>}
      {tracks.map((t, i) => (
        <div key={t.url + i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Row onClick={() => play(i)} style={{ flex: 1, minWidth: 0, width: 'auto', margin: '0 0 0 -10px', padding: '6px 14px', borderRadius: 12, background: t.url === playingUrl ? 'color-mix(in srgb, var(--theme-accent) 14%, transparent)' : undefined }}>
            <span style={{ fontFamily: MONO, fontSize: 12, color: t.url === playingUrl ? 'var(--theme-accent)' : TER, minWidth: 24 }}>{t.url === playingUrl ? '▶' : t.position || i + 1}</span>
            <Cover src={t.cover} size={34} radius={8} />
            <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
              <span style={{ fontFamily: SANS, fontStyle: 'italic', fontSize: 13.5, color: SEC, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><NameLinks kind="artist" names={t.artist} /></span>
            </span>
            <span style={{ fontFamily: MONO, fontSize: 12, color: TER }}>{t.duration || ''}</span>
          </Row>
        </div>
      ))}
    </DrawerBody>
  </>
}
