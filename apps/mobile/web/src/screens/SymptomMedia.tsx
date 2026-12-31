import { phoneWords } from '../ui/phoneWords'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AlbumStats, CaptureSource } from '../bridge/media'
import { useApp } from '../app/context'
import { setting } from '../data/settings'
import {
  canCapture,
  clock,
  deleteAlbum,
  deletePhotos,
  deleteVideo,
  dropMediaNotes,
  syncMediaNote,
  refreshMedia,
  keepPhotos,
  loadPhoto,
  phoneMedia,
  type Media,
  type Photo,
} from '../data/symptomMedia'
import { Badge, ICONS, Sheet } from '../ui/kit'
import type { ColorIconName } from '../ui/colorIcons'

/**
 * 아픈 곳 사진 · 동영상(명세 S1 · S1m · S1p · S1v · X7d, FR-SYE-006). 서버에 올리지 않고 찍은 폰에만 있다.
 */

/** 기록하기 전에 골라 둔 것 */
export type Picked = { photos: string[]; video: { ms: number; bytes: number; cut: boolean } | null }
const NOTHING: Picked = { photos: [], video: null }

const LONG_PRESS_MS = 600
/** 이만큼 옆으로 밀면 다음 사진 */
const SWIPE_PX = 40

/** S1 '기록하기' 옆 사진 · 동영상: 고르기 시트와 골라 둔 것 */
export function usePicked() {
  const [picked, setPicked] = useState<Picked>(NOTHING)
  const hasVideo = useRef(false)
  useEffect(() => {
    hasVideo.current = picked.video !== null
  }, [picked])
  // 기록하지 않고 나가면 고르던 영상을 지운다
  useEffect(
    () => () => {
      if (hasVideo.current) void phoneMedia()?.videoDraftDrop()
    },
    [],
  )
  return {
    picked,
    setPicked,
    any: picked.photos.length > 0 || picked.video !== null,
    /** 기록에 붙이기(기록을 쓰기 전에). 못 붙이면 던진다 — 화면은 기록하지 않고 알린다 */
    async attach(recordId: string) {
      if (picked.video) {
        await phoneMedia()?.videoKeep({ recordId })
        hasVideo.current = false
      }
      await keepPhotos(recordId, picked.photos)
    },
  }
}

const failText = (e: unknown) => (e instanceof Error && e.message ? e.message : '다시 해 주세요')

/** S1m 사진 · 동영상 더하기 */
export function PickSheet(props: { picked: Picked; onChange: (p: Picked) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const { photos, video } = props.picked
  const max = setting('symptom_photo_max')
  const seconds = setting('symptom_video_seconds')
  const long = seconds === 60 ? '1분' : `${seconds}초`
  async function take(source: CaptureSource) {
    setBusy(true)
    setNote('')
    try {
      const c = await phoneMedia()!.capture({ source, seconds })
      if (c.cancelled) return
      if (c.kind === 'video')
        props.onChange({ photos, video: { ms: c.ms ?? 0, bytes: c.bytes ?? 0, cut: Boolean(c.cut) } })
      else if (c.jpeg && photos.length < max) props.onChange({ photos: [...photos, c.jpeg], video })
      else setNote(`사진은 ${max}장까지예요`)
    } catch (e) {
      setNote(failText(e))
    } finally {
      setBusy(false)
    }
  }
  const way = (source: CaptureSource, icon: ColorIconName, title: string, sub: string, off = false) => (
    <button className="media-way" data-testid={`S1m-${source}`} disabled={busy || off} onClick={() => take(source)}>
      <Badge color={icon} small />
      <span className="grow">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
    </button>
  )
  return (
    <Sheet title="사진 · 동영상 더하기" screenId="S1m" closeX className="media-sheet" onClose={props.onClose}>
      {way('photo', 'camera', '사진 찍기', `${max}장까지 · 이 폰에만 저장해요`, photos.length >= max)}
      {way('video', 'video', '동영상 찍기', `${long}까지 · 이 폰에만 저장해요`)}
      {way('gallery', 'image', '사진첩에서 고르기', `사진이나 동영상 · 긴 동영상은 앞 ${long}만`)}
      {busy && (
        <p className="sub" role="status">
          준비하고 있어요 · 동영상은 조금 걸려요
        </p>
      )}
      {note && (
        <p className="notice" role="alert" data-testid="S1m-note">
          {note}
        </p>
      )}
      <PickedRow picked={props.picked} onChange={props.onChange} />
      <button className="btn pri" disabled={busy} onClick={props.onClose}>
        다 골랐어요
      </button>
    </Sheet>
  )
}

/** 골라 둔 것(빼기) */
export function PickedRow(props: { picked: Picked; onChange: (p: Picked) => void }) {
  const { photos, video } = props.picked
  if (!photos.length && !video) return null
  return (
    <div className="media-picked" data-testid="S1-picked">
      {photos.map((p, i) => (
        <span key={i} className="media-thumb">
          <img src={`data:image/jpeg;base64,${p}`} alt={`고른 사진 ${i + 1}`} />
          <button
            aria-label={`사진 ${i + 1} 빼기`}
            onClick={() => props.onChange({ photos: photos.filter((_, n) => n !== i), video })}
          >
            ×
          </button>
        </span>
      ))}
      {video && (
        <span className="media-chip">
          <MediaIcon d={ICONS.video} />
          동영상 {clock(video.ms)}
          {video.cut && ' · 앞부분만'}
          <button
            aria-label="동영상 빼기"
            onClick={() => {
              void phoneMedia()?.videoDraftDrop()
              props.onChange({ photos, video: null })
            }}
          >
            ×
          </button>
        </span>
      )}
    </div>
  )
}

function MediaIcon(props: { d: string }) {
  return (
    <svg className="media-icon" viewBox="0 0 24 24" aria-hidden>
      <path d={props.d} />
    </svg>
  )
}

/** 기록 줄(C2) · 기록 카드(R1) 아래: 사진 n장 · 동영상 */
export function MediaLine(props: { recordId: string; media?: Media }) {
  const [open, setOpen] = useState<'photo' | 'video' | 'delete' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const photos = props.media?.photos ?? []
  const video = props.media?.video
  const stopPress = () => clearTimeout(timer.current)
  if (!photos.length && !video && !open) return null
  const seen = photos.filter((p) => p.here).length
  // '가족에게 보내기'는 줄 옆에서 바로(희성님 12/26 14:17). 갤러리에서 지워졌으면 줄을 다시 읽는다
  const send = (how: 'photosShare' | 'videoShare') =>
    phoneMedia()
      ?.[how]({ recordId: props.recordId })
      .then((r) => r.gone && refreshMedia())
      .catch(() => setOpen(how === 'photosShare' ? 'photo' : 'video'))
  return (
    <span className="media-line">
      {photos.length > 0 && (
        <span className="media-pair">
          <button className="media-chip" data-testid="media-photos" onClick={() => setOpen('photo')}>
            <MediaIcon d={ICONS.image} />
            {seen ? `사진 ${seen}장 · 이 폰에만` : '이 폰에 사진이 없어요'}
          </button>
          {seen > 0 && (
            <button className="btn xs" data-testid="media-photos-send" onClick={() => send('photosShare')}>
              가족에게 보내기
            </button>
          )}
        </span>
      )}
      {video && (
        <span className="media-pair">
          <button
            className="media-chip"
            data-testid="media-video"
            onPointerDown={() => {
              held.current = false
              timer.current = setTimeout(() => {
                held.current = true
                setOpen('delete')
              }, LONG_PRESS_MS)
            }}
            onPointerUp={stopPress}
            onPointerLeave={stopPress}
            onPointerCancel={stopPress}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => !held.current && setOpen('video')}
          >
            <MediaIcon d={ICONS.video} />
            {video.here ? `동영상 ${clock(video.ms)} · 이 폰에만` : '이 폰에 영상이 없어요'}
          </button>
          {video.here && (
            <button className="btn xs" data-testid="media-video-send" onClick={() => send('videoShare')}>
              가족에게 보내기
            </button>
          )}
        </span>
      )}
      {open === 'photo' && <PhotoSheet recordId={props.recordId} photos={photos} onClose={() => setOpen(null)} />}
      {(open === 'video' || open === 'delete') && (
        <VideoSheet
          recordId={props.recordId}
          here={Boolean(video?.here)}
          asking={open === 'delete'}
          onClose={() => setOpen(null)}
        />
      )}
    </span>
  )
}

/** 누르면 되돌릴 수 없는 지우기 물음 */
function Sure(props: { children: ReactNode; yes: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <>
      <p className="sub">{props.children}</p>
      <button className="btn warn" data-testid="media-sure" disabled={props.busy} onClick={props.onYes}>
        {props.yes}
      </button>
      <button className="btn" onClick={props.onNo}>
        그대로 둘게요
      </button>
    </>
  )
}

/** 여러 번 누르지 않게 막고, 실패하면 알린다 */
function useWork() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setNote('')
    try {
      await work()
    } catch (e) {
      setNote(failText(e))
    } finally {
      setBusy(false)
    }
  }
  const alert = note && (
    <p className="notice" role="alert">
      {note}
    </p>
  )
  return { busy, run, alert }
}

/** S1p 아픈 곳 사진: 한 장씩 넘겨 보기 · 가족에게 보내기(모두) · 보이는 사진 지우기 */
function PhotoSheet(props: { recordId: string; photos: Photo[]; onClose: () => void }) {
  const [ask, setAsk] = useState<Photo | null>(null)
  const [shared, setShared] = useState(true)
  const [at, setAt] = useState(0)
  const startX = useRef<number | null>(null)
  const { busy, run, alert } = useWork()
  const { store } = useApp()
  const photos = props.photos.filter((p) => p.here)
  // 마지막 장을 지웠으면 그 앞 장을 보인다
  const n = Math.min(at, Math.max(0, photos.length - 1))
  const now = photos[n]
  const go = (step: number) => setAt(Math.max(0, Math.min(photos.length - 1, n + step)))
  const gone = !photos.length || !shared
  const remove = (ids: string[], last: boolean) =>
    run(async () => {
      await deletePhotos(ids)
      await syncMediaNote(store, props.recordId)
      setAsk(null)
      if (last) props.onClose()
    })
  return (
    <Sheet
      title={ask ? '이 사진을 지울까요?' : '아픈 곳 사진'}
      screenId="S1p"
      closeX
      className="media-sheet"
      onClose={props.onClose}
    >
      {ask ? (
        <Sure
          yes="사진 지우기"
          busy={busy}
          onNo={() => setAsk(null)}
          onYes={() => remove([ask.id], props.photos.length <= 1)}
        >
          {phoneWords().mediaDelete} 아픈 곳 기록은 그대로 있어요.
        </Sure>
      ) : gone ? (
        <>
          <p className="sub">이 폰에 사진이 없어요.{phoneWords().mediaGone} 아픈 곳 기록은 그대로 있어요.</p>
          <button
            className="btn"
            data-testid="S1p-clear"
            disabled={busy}
            onClick={() =>
              remove(
                props.photos.map((p) => p.id),
                true,
              )
            }
          >
            기록에서 이 줄 빼기
          </button>
        </>
      ) : (
        <>
          <p className="sub">이 사진은 {phoneWords().mediaOnly}</p>
          {/* 한 장씩: 옆으로 밀거나 ‹ ›로 넘긴다(희성님 12/26 14:15 '1번으로') */}
          <figure
            className="media-photo"
            data-testid="S1p-photo"
            onPointerDown={(e) => {
              startX.current = e.clientX
            }}
            onPointerUp={(e) => {
              const moved = startX.current === null ? 0 : e.clientX - startX.current
              startX.current = null
              if (Math.abs(moved) >= SWIPE_PX) go(moved < 0 ? 1 : -1)
            }}
            onPointerCancel={() => {
              startX.current = null
            }}
          >
            <PhotoImage key={now.id} id={now.id} n={n + 1} />
          </figure>
          {photos.length > 1 && (
            <div className="media-pager">
              <button className="btn sq" aria-label="이전 사진" disabled={n === 0} onClick={() => go(-1)}>
                ‹
              </button>
              <span role="status" data-testid="S1p-count">
                {n + 1} / {photos.length}
              </span>
              <button
                className="btn sq"
                aria-label="다음 사진"
                disabled={n === photos.length - 1}
                onClick={() => go(1)}
              >
                ›
              </button>
            </div>
          )}
          <button className="btn xs media-del" aria-label={`사진 ${n + 1} 지우기`} onClick={() => setAsk(now)}>
            지우기
          </button>
          <button
            className="btn"
            data-testid="S1p-share"
            disabled={busy}
            onClick={() =>
              run(async () => setShared(!(await phoneMedia()!.photosShare({ recordId: props.recordId })).gone))
            }
          >
            가족에게 보내기
          </button>
        </>
      )}
      {alert}
    </Sheet>
  )
}

function PhotoImage(props: { id: string; n: number }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  const { id } = props
  useEffect(() => {
    let live = true
    loadPhoto(id)
      .catch(() => null)
      .then((s) => live && setSrc(s))
    return () => {
      live = false
    }
  }, [id])
  if (src) return <img src={src} alt={`아픈 곳 사진 ${props.n}`} draggable={false} />
  return (
    <p className="sub" role="status">
      {src === undefined ? '사진을 여는 중이에요' : '이 폰에 사진이 없어요'}
    </p>
  )
}

/** S1v 아픈 곳 동영상: 보기 · 가족에게 보내기 · 영상만 지우기 */
function VideoSheet(props: { recordId: string; here: boolean; asking: boolean; onClose: () => void }) {
  const [asking, setAsking] = useState(props.asking)
  const [gone, setGone] = useState(!props.here)
  const { busy, run, alert } = useWork()
  const { store } = useApp()
  const recordId = props.recordId
  const send = (how: 'videoOpen' | 'videoShare') =>
    run(async () => setGone((await phoneMedia()![how]({ recordId })).gone))
  const remove = () =>
    run(async () => {
      await deleteVideo(recordId)
      await syncMediaNote(store, recordId)
      props.onClose()
    })
  return (
    <Sheet
      title={asking && !gone ? '영상만 지울까요?' : '아픈 곳 동영상'}
      screenId="S1v"
      closeX
      className="media-sheet"
      onClose={props.onClose}
    >
      {gone ? (
        <>
          <p className="sub">이 폰에 영상이 없어요.{phoneWords().mediaGone} 아픈 곳 기록은 그대로 있어요.</p>
          <button className="btn" data-testid="S1v-clear" disabled={busy} onClick={remove}>
            기록에서 이 줄 빼기
          </button>
        </>
      ) : asking ? (
        <Sure yes="영상 지우기" busy={busy} onYes={remove} onNo={props.onClose}>
          {phoneWords().mediaDelete} 아픈 곳 기록은 그대로 있어요.
        </Sure>
      ) : (
        <>
          <p className="sub">이 영상은 {phoneWords().mediaOnly}</p>
          <button className="btn pri" data-testid="S1v-open" disabled={busy} onClick={() => send('videoOpen')}>
            영상 보기
          </button>
          <button className="btn" data-testid="S1v-share" disabled={busy} onClick={() => send('videoShare')}>
            가족에게 보내기
          </button>
          <button className="btn" data-testid="S1v-delete" disabled={busy} onClick={() => setAsking(true)}>
            영상만 지우기
          </button>
        </>
      )}
      {alert}
    </Sheet>
  )
}

/** X7d '폰 바꾸기 · 동기화' › 사진 · 영상 삭제: 갤러리 '다나' 앨범을 한꺼번에 지우기 */
export function DeviceAlbum() {
  const { store, me } = useApp()
  const [stats, setStats] = useState<AlbumStats | null>(null)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const read = () =>
    phoneMedia()
      ?.albumStats()
      .then(setStats)
      .catch(() => undefined)
  useEffect(() => {
    void read()
  }, [])
  if (!canCapture() || !stats) return null
  const count = [stats.photos && `사진 ${stats.photos}장`, stats.videos && `영상 ${stats.videos}개`]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <div className="card pf-rows">
        <button className="list-row" data-testid="X7d-album" disabled={!count} onClick={() => setAsk(true)}>
          <span className="grow">
            <strong>사진 · 영상 삭제</strong>
            <small>{count ? '다나 앱에서 저장된 사진 · 영상을 모두 삭제합니다' : '아직 없어요'}</small>
            <small>사진 · 영상 위치 : {phoneWords().albumAt}</small>
            <small>지우면 못 되살려요. 기록은 남아요</small>
          </span>
          {count && (
            <span className="chev" aria-hidden>
              ›
            </span>
          )}
        </button>
      </div>
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      {ask && (
        <Sheet title="모두 지울까요?" screenId="X7dv" onClose={() => setAsk(false)}>
          <Sure
            yes="모두 지우기"
            busy={busy}
            onNo={() => setAsk(false)}
            onYes={async () => {
              setBusy(true)
              const ok = await deleteAlbum().then(
                () => true,
                () => false,
              )
              if (ok && me) await dropMediaNotes(store, me)
              await read()
              setBusy(false)
              setAsk(false)
              setNote(ok ? '모두 지웠어요' : `모두 지우지 못했어요 · ${phoneWords().albumFail}`)
            }}
          >
            {phoneWords().albumAll(count)} 아픈 곳 기록은 그대로 있어요.
          </Sure>
        </Sheet>
      )}
    </>
  )
}

/** 찍은 폰이 아닌 곳(가족 폰)의 '있어요' 줄: 누르면 보내 달라고 하라는 안내만 */
export function FamilyMediaLine(props: { text: string; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="media-line">
      <button className="media-chip" data-testid="media-family" onClick={() => setOpen(true)}>
        <MediaIcon d={ICONS.image} />
        {props.text} · {props.name} 폰에 있어요
      </button>
      {open && (
        <Sheet title="아픈 곳 사진 · 영상" screenId="S1f" closeX className="media-sheet" onClose={() => setOpen(false)}>
          <p className="sub">
            {props.name} 폰에만 있어요. 서버에는 올리지 않아요. 보고 싶으면 {props.name} 폰에서 '가족에게 보내기'를 눌러
            달라고 해 주세요.
          </p>
        </Sheet>
      )}
    </span>
  )
}
