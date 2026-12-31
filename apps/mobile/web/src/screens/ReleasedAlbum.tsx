import { phoneWords } from '../ui/phoneWords'
import { useEffect, useState } from 'react'
import { deleteAlbum, phoneMedia } from '../data/symptomMedia'
import { Next, Sheet } from '../ui/kit'

/** count: '3장이' · '4개가' */
type Left = { count: string; sent: boolean }

/**
 * 풀린 폰에 남은 갤러리 '다나' 앨범(FR-PLT-032). 앨범을 공유 창으로 보낼 수 있는 앱에서만 값이 있다(옛 앱 · 브라우저는 null).
 * 받을 곳을 고른 것까지만 안다 — 새 폰이 다 받았는지는 알 수 없다.
 */
export function useAlbumLeft() {
  const [left, setLeft] = useState<Left | null>(null)
  const read = async () => {
    const s = await phoneMedia()
      ?.albumStats()
      .catch(() => null)
    const n = (s?.photos ?? 0) + (s?.videos ?? 0)
    const next = s && s.sent !== undefined && n ? { count: s.videos ? `${n}개가` : `${n}장이`, sent: s.sent } : null
    setLeft(next)
    return next
  }
  useEffect(() => {
    void read()
    // 공유 창에서 돌아오면 골랐는지 다시 본다
    const back = () => document.visibilityState === 'visible' && void read()
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])
  return { left, read }
}

const send = () =>
  phoneMedia()
    ?.albumShare?.()
    .then(() => '')
    .catch(() => phoneWords().albumSendFail)

/** O00r의 두 줄: 새 폰으로 보내기(옮긴 폰만) · 다나 앨범 지우기 */
export function AlbumRows(props: { count: string; moved: boolean; onDelete: () => void }) {
  const [note, setNote] = useState('')
  return (
    <>
      <div className="group released-rows">
        {props.moved && (
          <button
            className="list-row"
            data-testid="O00r-send"
            onClick={() => void send()?.then((t) => setNote(t ?? ''))}
          >
            <span className="title">
              사진 · 동영상 새 폰으로 보내기
              <small>
                {phoneWords().albumIn}에 {props.count} 있어요
              </small>
            </span>
            <span className="released-act">보내기</span>
          </button>
        )}
        <button className="list-row" data-testid="O00r-delete" onClick={props.onDelete}>
          <span className="title">
            {phoneWords().albumTitle} 지우기
            <small>
              {props.moved ? '새 폰에 받은 다음 지워 주세요' : `${phoneWords().albumIn}에 ${props.count} 있어요`}
            </small>
          </span>
          <span className="released-act">지우기</span>
        </button>
      </div>
      {note && (
        <p className="notice" role="alert">
          {note}
        </p>
      )}
    </>
  )
}

/**
 * O00rs 아직 안 보냄: [확인]이나 [지우기]를 눌렀을 때 한 번. 이미 보냈거나 보낼 새 폰이 없으면 지울지만 묻는다.
 * finish = [확인]으로 옴(그대로 두고 마치기), delete = [지우기]로 옴
 */
export function AlbumAsk(props: {
  why: 'finish' | 'delete'
  left: Left
  moved: boolean
  onClose: () => void
  onFinish: () => void
  onDeleted: () => void
}) {
  const { why, left } = props
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const ask = props.moved && !left.sent
  async function drop() {
    setBusy(true)
    const ok = await deleteAlbum().then(
      () => true,
      () => false,
    )
    setBusy(false)
    if (ok) props.onDeleted()
    else setNote(`모두 지우지 못했어요. ${phoneWords().albumFail}`)
  }
  return (
    <Sheet
      title={ask ? '사진 · 동영상을 아직 안 보냈어요' : `${phoneWords().albumTitle}을 지울까요?`}
      screenId="O00rs"
      closeX
      onClose={props.onClose}
    >
      <p className="why lead">
        {phoneWords().albumIn}에 {left.count} 있어요.{' '}
        {why === 'finish' ? phoneWords().albumKeep : '지우면 되살릴 수 없어요.'}
      </p>
      {note && (
        <p className="notice" role="alert">
          {note}
        </p>
      )}
      {ask && (
        <Next
          label="새 폰으로 보내기"
          testid="send"
          onClick={async () => {
            const fail = await send()
            if (fail) setNote(fail)
            else props.onClose()
          }}
        />
      )}
      {why === 'finish' ? (
        <button className="link" data-testid="O00rs-skip" onClick={props.onFinish}>
          보내지 않고 마치기
        </button>
      ) : (
        <button className="btn warn" data-testid="O00rs-delete" disabled={busy} onClick={() => void drop()}>
          {ask ? '보내지 않고 지우기' : '지우기'}
        </button>
      )}
    </Sheet>
  )
}
