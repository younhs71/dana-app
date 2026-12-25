import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp, useCanWrite, useRows } from '../app/context'
import type { CaptureSource } from '../bridge/media'
import { setting } from '../data/settings'
import {
  canCapture,
  clock,
  deleteAllVideos,
  deletePhoto,
  deleteVideo,
  keepPhotos,
  loadPhoto,
  megabytes,
  phoneMedia,
  photoConsent,
  sendPhotos,
  type Media,
  type Photo,
} from '../data/symptomMedia'
import { Badge, ICONS, Sheet } from '../ui/kit'

/**
 * 아픈 곳 사진 · 동영상(명세 S1 · S1m · S1p · S1v · X7d, FR-SYE-006). 사진은 가족도 보고, 동영상은 찍은 폰에만 있다.
 */

/** 기록하기 전에 골라 둔 것 */
export type Picked = { photos: string[]; video: { ms: number; bytes: number; cut: boolean } | null }
const NOTHING: Picked = { photos: [], video: null }

const LONG_PRESS_MS = 600
/** 기록 줄이 먼저 서버로 간 뒤에 사진을 올린다 */
const SEND_AFTER_MS = 5000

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
    async attach(recordId: string, personId: string) {
      if (picked.video) {
        await phoneMedia()?.videoKeep({ recordId })
        hasVideo.current = false
      }
      await keepPhotos(recordId, personId, picked.photos)
      if (picked.photos.length) setTimeout(() => void sendPhotos(), SEND_AFTER_MS)
    },
  }
}

const failText = (e: unknown) => (e instanceof Error && e.message ? e.message : '다시 해 주세요')

/** S1m 사진 · 동영상 더하기 */
export function PickSheet(props: {
  person: string
  picked: Picked
  onChange: (p: Picked) => void
  onClose: () => void
}) {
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
  const way = (source: CaptureSource, icon: string, title: string, sub: string, off = false) => (
    <button className="media-way" data-testid={`S1m-${source}`} disabled={busy || off} onClick={() => take(source)}>
      <Badge d={icon} small />
      <span className="grow">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
    </button>
  )
  return (
    <Sheet title="사진 · 동영상 더하기" screenId="S1m" closeX className="media-sheet" onClose={props.onClose}>
      {way('photo', ICONS.camera, '사진 찍기', `${max}장까지 · 가족도 봐요`, photos.length >= max)}
      {way('video', ICONS.video, '동영상 찍기', `${long}까지 · 이 폰에만 저장해요`)}
      {way('gallery', ICONS.image, '사진첩에서 고르기', `사진이나 동영상 · 긴 동영상은 앞 ${long}만`)}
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
      {photos.length > 0 && <ConsentNote person={props.person} />}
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

function useConsent(person: string | null) {
  return photoConsent(useRows('consent', person ? { person_id: person } : null), person)
}

/** 사진을 서버에 두려면 사진이 든 새 문구(dana-1.2)에 동의해야 한다. 안 하면 사진은 이 폰에만 */
function ConsentNote(props: { person: string }) {
  const app = useApp()
  const state = useConsent(props.person)
  const canWrite = useCanWrite(props.person)
  const [busy, setBusy] = useState(false)
  if (state === 'ok') return null
  if (state === 'off')
    return (
      <p className="sub" data-testid="S1m-off">
        건강 정보 보관에 동의하지 않아 사진은 이 폰에만 있어요
      </p>
    )
  return (
    <div className="media-consent" data-testid="S1m-consent">
      <p>
        동의 문구에 사진이 더해졌어요. 동의하면 아픈 곳 사진도 암호화해 서버(일본)에 보관하고 같이 보는 가족이 봐요.
        동의하지 않으면 사진은 이 폰에만 있어요.
      </p>
      <button
        className="btn xs"
        disabled={busy || !canWrite || !app.me}
        onClick={async () => {
          setBusy(true)
          try {
            await app.people.consent(props.person, app.me!, ['sensitive'], true)
            app.bump()
            setTimeout(() => void sendPhotos(), SEND_AFTER_MS)
          } finally {
            setBusy(false)
          }
        }}
      >
        사진 보관에 동의
      </button>
    </div>
  )
}

/** 기록 줄(C2) · 기록 카드(R1) 아래: 사진 n장 · 동영상 */
export function MediaLine(props: { recordId: string; person: string; media?: Media }) {
  const state = useConsent(props.media ? props.person : null)
  const [open, setOpen] = useState<'photo' | 'video' | 'delete' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const photos = props.media?.photos ?? []
  const video = props.media?.video
  const stopPress = () => clearTimeout(timer.current)
  if (!photos.length && !video && !open) return null
  const where = !photos.some((p) => p.local) ? '' : state === 'ok' ? ' · 곧 올려요' : ' · 이 폰에만 있어요'
  return (
    <span className="media-line">
      {photos.length > 0 && (
        <button className="media-chip" data-testid="media-photos" onClick={() => setOpen('photo')}>
          <MediaIcon d={ICONS.image} />
          사진 {photos.length}장{where}
        </button>
      )}
      {video && (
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
          {video.here ? `동영상 ${clock(video.ms)} · 이 폰에만 있어요` : '이 폰에 영상이 없어요'}
        </button>
      )}
      {open === 'photo' && <PhotoSheet photos={photos} person={props.person} onClose={() => setOpen(null)} />}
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

/** S1p 아픈 곳 사진 보기 */
function PhotoSheet(props: { photos: Photo[]; person: string; onClose: () => void }) {
  const canWrite = useCanWrite(props.person)
  const [ask, setAsk] = useState<Photo | null>(null)
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState(false)
  return (
    <Sheet
      title={ask ? '이 사진을 지울까요?' : '아픈 곳 사진'}
      screenId="S1p"
      closeX
      className="media-sheet"
      onClose={props.onClose}
    >
      {ask ? (
        <>
          <Sure
            yes="사진 지우기"
            busy={busy}
            onNo={() => setAsk(null)}
            onYes={async () => {
              setBusy(true)
              const ok = await deletePhoto(ask).catch(() => false)
              setBusy(false)
              setFail(!ok)
              if (!ok) return
              if (props.photos.length <= 1) props.onClose()
              setAsk(null)
            }}
          >
            가족 폰에서도 보이지 않아요. 기록은 그대로 있어요.
          </Sure>
          {fail && (
            <p className="notice" role="alert">
              지우지 못했어요 · 인터넷을 확인하고 다시 눌러 주세요
            </p>
          )}
        </>
      ) : (
        <>
          {props.photos.map((p, i) => (
            <figure key={p.id} className="media-photo">
              <PhotoImage photo={p} n={i + 1} />
              {canWrite && (
                <button className="btn xs" aria-label={`사진 ${i + 1} 지우기`} onClick={() => setAsk(p)}>
                  지우기
                </button>
              )}
            </figure>
          ))}
          {props.photos.some((p) => p.local) && <ConsentNote person={props.person} />}
        </>
      )}
    </Sheet>
  )
}

function PhotoImage(props: { photo: Photo; n: number }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  const { id, local } = props.photo
  useEffect(() => {
    let live = true
    loadPhoto({ id, local, recordId: '' })
      .catch(() => null)
      .then((s) => live && setSrc(s))
    return () => {
      live = false
    }
  }, [id, local])
  if (src) return <img src={src} alt={`아픈 곳 사진 ${props.n}`} />
  return (
    <p className="sub" role="status">
      {src === undefined ? '사진을 받고 있어요' : '사진을 받지 못했어요 · 인터넷에 연결되면 보여요'}
    </p>
  )
}

/** S1v 아픈 곳 동영상: 보기 · 가족에게 보내기 · 영상만 지우기 */
function VideoSheet(props: { recordId: string; here: boolean; asking: boolean; onClose: () => void }) {
  const [asking, setAsking] = useState(props.asking)
  const [gone, setGone] = useState(!props.here)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const recordId = props.recordId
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
  const send = (how: 'videoOpen' | 'videoShare') =>
    run(async () => setGone((await phoneMedia()![how]({ recordId })).gone))
  const remove = () =>
    run(async () => {
      await deleteVideo(recordId)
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
          <p className="sub">이 폰에 영상이 없어요. 갤러리에서 지웠을 수 있어요. 아픈 곳 기록은 그대로 있어요.</p>
          <button className="btn" data-testid="S1v-clear" disabled={busy} onClick={remove}>
            기록에서 이 줄 빼기
          </button>
        </>
      ) : asking ? (
        <Sure yes="영상 지우기" busy={busy} onYes={remove} onNo={props.onClose}>
          이 폰의 갤러리에서도 지워지고 되살릴 수 없어요. 아픈 곳 기록은 그대로 있어요.
        </Sure>
      ) : (
        <>
          <p className="sub">이 영상은 이 폰에만 있어요(갤러리 '다나' 앨범). 서버와 가족 폰에는 없어요.</p>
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
      {note && (
        <p className="notice" role="alert">
          {note}
        </p>
      )}
    </Sheet>
  )
}

/** X7d '이 폰' › 다나 영상: 개수 · 용량, 한꺼번에 지우기 */
export function DeviceVideos() {
  const [stats, setStats] = useState<{ count: number; bytes: number } | null>(null)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const read = () =>
    phoneMedia()
      ?.videoStats()
      .then(setStats)
      .catch(() => undefined)
  useEffect(() => {
    void read()
  }, [])
  if (!canCapture() || !stats) return null
  const some = stats.count > 0
  return (
    <>
      <div className="card pf-rows">
        <button className="list-row" data-testid="X7d-videos" disabled={!some} onClick={() => setAsk(true)}>
          <span className="grow">
            <strong>다나 영상</strong>
            <small>
              {some
                ? `${stats.count}개 · ${megabytes(stats.bytes)} · 이 폰에만 있어요 · 누르면 한꺼번에 지우기`
                : '아직 없어요 · 아픈 곳 동영상은 이 폰에만 저장돼요'}
            </small>
          </span>
          {some && (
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
        <Sheet title={`영상 ${stats.count}개를 모두 지울까요?`} screenId="X7dv" onClose={() => setAsk(false)}>
          <Sure
            yes={`${stats.count}개 모두 지우기`}
            busy={busy}
            onNo={() => setAsk(false)}
            onYes={async () => {
              setBusy(true)
              const ok = await deleteAllVideos().then(
                () => true,
                () => false,
              )
              await read()
              setBusy(false)
              setAsk(false)
              setNote(ok ? '영상을 모두 지웠어요' : '모두 지우지 못했어요 · 갤러리에서 지워 주세요')
            }}
          >
            갤러리의 '다나' 앨범에서도 지워지고 되살릴 수 없어요. 아픈 곳 기록과 사진은 그대로 있어요.
          </Sure>
        </Sheet>
      )}
    </>
  )
}
