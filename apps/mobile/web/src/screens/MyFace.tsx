import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { nameOf, useApp, useRows } from '../app/context'
import { hhmm } from '../app/time'
import { FACES, GuardianFace, myFace, type FaceId } from '../ui/faces'
import { Screen } from '../ui/kit'
import { nowDate } from '../app/clock'
import { callTo, josa } from '../app/josa'
import { consentPause } from '../data/consentState'
import { phoneMedia } from '../data/symptomMedia'
import { PHOTO_MESSAGE, PhotoError, removePhoto, shrinkPhoto, uploadPhoto, usePhoto } from '../data/photos'

/**
 * X7c 내 사진 · 캐릭터(B4 v4.69, 명세 v4.63 · 희성님 12/26 14:22) — 처음은 X7c 내 캐릭터(C-1 · B4 v4.5).
 * 맨 위 '내 사진' 칸: 사진 찍기 · 사진첩에서 · 빼기. 고른 사진은 256×256 · 30KB 이하로 줄여 [이걸로 할게요] 때 서버에 올린다.
 * 사진이 있으면 캐릭터보다 먼저 보인다. 캐릭터를 골라 저장하면 사진은 빠진다(서버에서도 지움).
 * 남을 챙기지 않는 사람(환자)은 X7cs: 사진 칸만(캐릭터는 C-1대로 챙길 때만).
 */
export function MyFace(props: { onBack: () => void }) {
  const app = useApp()
  const links = useRows('care_link', app.me ? { guardian_id: app.me } : null).filter(
    (l) => l.person_id !== app.me && !l.deleted_at,
  )
  const allLinks = useRows('care_link', {})
  const consents = useRows('consent', app.me ? { person_id: app.me } : null)
  const saved = usePhoto(app.me)
  // 고른 것: 새 사진(base64) · 사진 빼기 · 캐릭터. null이면 지금 그대로
  const [pick, setPick] = useState<FaceId | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const [drop, setDrop] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const caring = links.length > 0
  const sid = caring ? 'X7c' : 'X7cs'
  const face = pick ?? myFace(allLinks, app.me)
  const shown = fresh ? `data:image/jpeg;base64,${fresh}` : drop || pick ? null : saved
  const kid = links[0] ? nameOf(app.persons, String(links[0].person_id)) : ''
  const call = String(links[0]?.guardian_name ?? '') || nameOf(app.everybody, app.me) || '엄마'
  const myName = nameOf(app.everybody, app.me) || nameOf(app.persons, app.me)
  const paused = consentPause(consents).kinds.some((k) => k === 'sensitive' || k === 'overseas')
  const plugin = phoneMedia()
  // 사진 고르기: 앱 안은 사진 · 동영상 플러그인(0.1.946부터), 브라우저(개발)는 파일 고르기
  const canPick = !paused && (plugin !== null || !Capacitor.isNativePlatform())
  useEffect(() => setNote(''), [pick, fresh, drop])

  async function take(source: 'photo' | 'gallery') {
    setNote('')
    if (!plugin) {
      file.current?.click()
      return
    }
    setBusy(true)
    try {
      const c = await plugin.capture({ source, seconds: 1 })
      if (c.cancelled) return
      if (c.kind === 'video') {
        await plugin.videoDraftDrop().catch(() => undefined)
        setNote('사진만 고를 수 있어요')
        return
      }
      if (!c.jpeg) return
      setFresh(await shrinkPhoto(c.jpeg))
      setDrop(false)
      setPick(null)
    } catch (e) {
      setNote(PHOTO_MESSAGE[e instanceof PhotoError ? e.code : 'bad'])
    } finally {
      setBusy(false)
    }
  }
  async function fromFile(f: File | undefined) {
    if (!f) return
    const url = await new Promise<string>((ok) => {
      const r = new FileReader()
      r.onload = () => ok(String(r.result))
      r.readAsDataURL(f)
    })
    try {
      setFresh(await shrinkPhoto(url))
      setDrop(false)
      setPick(null)
    } catch (e) {
      setNote(PHOTO_MESSAGE[e instanceof PhotoError ? e.code : 'bad'])
    }
  }
  async function save() {
    if (!app.me) return
    setBusy(true)
    setNote('')
    try {
      if (fresh) await uploadPhoto(app.me, fresh)
      else if ((drop || pick) && saved) await removePhoto(app.me)
      if (caring && !fresh)
        for (const l of links) if (l.face !== face) await app.store.write('care_link', { id: l.id, face })
      app.bump()
      props.onBack()
    } catch (e) {
      setNote(PHOTO_MESSAGE[e instanceof PhotoError ? e.code : 'network'])
    } finally {
      setBusy(false)
    }
  }
  const photoOn = Boolean(shown)
  return (
    <Screen
      id={sid}
      title={caring ? '내 사진 · 캐릭터' : '내 사진'}
      onBack={props.onBack}
      footer={
        <button className="btn l primary" data-testid={`${sid}-save`} disabled={busy} onClick={() => void save()}>
          이걸로 할게요
        </button>
      }
    >
      <p className="q">
        가족에게
        <br />
        나를 어떻게 보여 줄까요?
      </p>
      <p className="sub">
        {caring
          ? `‘${josa(call, '가')} 대신’ 적은 기록 옆, 연결 관리에 이 얼굴이 보여요.${kid ? ` ${kid} 폰에서도 같아요.` : ''}`
          : '가족 폰의 프로필 · 연결 관리에 이 얼굴이 보여요.'}
      </p>
      <div className={photoOn ? 'card x7c-photo on' : 'card x7c-photo'} data-testid={`${sid}-photo`}>
        <div className="x7c-photo-head">
          {shown ? (
            <img className="pf-photo lg" src={shown} alt="고른 사진" data-testid={`${sid}-photo-img`} />
          ) : (
            <span className="pf-letter lg" aria-hidden>
              {myName.slice(0, 1) || '나'}
            </span>
          )}
          <div className="grow">
            <b>내 사진</b>
            <small>{paused ? '가족과 같이 보기를 켜야 올릴 수 있어요' : '작게 줄여 저장하고 가족 폰에도 보여요'}</small>
          </div>
        </div>
        <div className="x7c-photo-btns">
          <button
            className="btn s"
            data-testid={`${sid}-camera`}
            disabled={busy || !canPick}
            onClick={() => void take('photo')}
          >
            사진 찍기
          </button>
          <button
            className="btn s"
            data-testid={`${sid}-gallery`}
            disabled={busy || !canPick}
            onClick={() => void take('gallery')}
          >
            사진첩에서
          </button>
          {photoOn && (
            <button
              className="btn s"
              data-testid={`${sid}-drop`}
              disabled={busy}
              onClick={() => {
                setFresh(null)
                setDrop(true)
              }}
            >
              빼기
            </button>
          )}
        </div>
        {!plugin && Capacitor.isNativePlatform() && !paused && (
          <small className="x7c-photo-note">앱을 새 판으로 업데이트하면 사진을 올릴 수 있어요</small>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          data-testid={`${sid}-file`}
          onChange={(e) => void fromFile(e.target.files?.[0])}
        />
      </div>
      {note && (
        <p className="sub" role="status" data-testid={`${sid}-note`}>
          {note}
        </p>
      )}
      {caring && (
        <>
          <p className="section">또는 캐릭터</p>
          <div className="x7c-grid" role="radiogroup" aria-label="내 캐릭터">
            {FACES.map((f) => (
              <button
                key={f.id}
                className={!photoOn && f.id === face ? 'x7c-pick on' : 'x7c-pick'}
                role="radio"
                aria-checked={!photoOn && f.id === face}
                data-testid={`X7c-${f.id}`}
                onClick={() => {
                  setPick(f.id)
                  setFresh(null)
                }}
              >
                <GuardianFace face={f.id} size="md" />
                <b>{f.label}</b>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="card x7c-preview" data-testid={`${sid}-preview`}>
        {shown ? (
          <img className="pf-photo md" src={shown} alt="" />
        ) : caring ? (
          <GuardianFace face={face} size="md" />
        ) : (
          <span className="pf-letter md" aria-hidden>
            {myName.slice(0, 1) || '나'}
          </span>
        )}
        <div className="grow">
          {caring ? (
            <>
              <b>{call}</b> · {hhmm(nowDate().toISOString())}
              <br />
              응원 · 잘했어{kid ? ` ${callTo(kid)}` : ''}!
            </>
          ) : (
            <>
              <b>{myName}</b>
              <br />
              환자
            </>
          )}
        </div>
      </div>
      <p className="sub">{caring ? '여남이는 앱 친구라 고를 수 없어요' : '캐릭터는 가족을 챙길 때 고를 수 있어요'}</p>
    </Screen>
  )
}
