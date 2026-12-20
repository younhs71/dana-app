import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { failMessage } from '../data/people'
import { CAMERA_DENIED, isLocked, markMovePending, TransferError, type TransferTicket } from '../data/transfers'
import { Ask, CodeInput, QrBox, ScanButton } from '../ui/intro'
import { Next, Screen, TestScope } from '../ui/kit'
import { setting, useFill } from '../data/settings'
import { CONSENT_PATH, usePause } from '../ui/ConsentPaused'

/** 잠금(N번 틀림) 시간 — 서버와 같은 설정값(invite_code_minutes, 기본 10분). 잠금 중에는 [옮겨오기]를 끈다(QR은 횟수에 안 셈) */
const lockMs = () => setting('invite_code_minutes') * 60 * 1000
/** 옮긴 뒤 기록 받기를 기다리는 시간. 넘으면 도착 화면으로 가고 '받아 오는 중' 줄 */
const SYNC_WAIT_MS = 8000

/**
 * 새 폰으로 옮기기(B2 · 화면명세 v4.5 O03a · X7t, 아키텍처 v4.1 /v1/transfers).
 * 번호 · QR은 {transfer_hours}시간 · 한 번, 새 번호를 받으면 앞 번호는 못 쓴다. 번호를 {code_tries}번 틀리면 {code_minutes}분 잠금(설정값, 기본 24시간 · 5번 · 10분).
 * 옮기면 기록 · 약 · 가족 연결이 새 폰으로 오고, 예전 폰은 로그아웃(DEV0003 → O00r).
 * 명세 v4.21(정의 v4.2 2장): 번호는 예전 폰 X7t(M1, 24시간) 또는 가족 폰 X3 '새 폰 연결해 주기'(M2, 10분).
 * 옮긴 뒤 폰 허락 3종(알림 → 정확한 시간 → 전체 화면 알람)을 다시 묻고(거절해도 도착), 도착은 역할 화면
 * (환자 · 보호자 = 대화 목록 C7/G5, 아이 폰 = 아이 화면). 알람 7일치는 받기 뒤 폰이 다시 예약한다.
 */

/** O03a 새 폰: 예전 폰의 번호나 QR을 넣는다 */
export function MoveIn(props: { onBack: () => void; noOld: () => void; onDone: () => void }) {
  const fill = useFill()
  const app = useApp()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [lockedUntil, setLockedUntil] = useState(0)
  const locked = lockedUntil > Date.now()
  useEffect(() => {
    if (!lockedUntil) return
    const t = setTimeout(() => setLockedUntil(0), Math.max(0, lockedUntil - Date.now()))
    return () => clearTimeout(t)
  }, [lockedUntil])
  async function claim(input: { qr?: string; code?: string }) {
    setBusy(true)
    setErr('')
    try {
      const out = await app.transfers.claim(input)
      // 폰 허락 3종 다시(거절해도 도착 화면으로, X5에 안내 줄)
      for (const kind of ['notifications', 'exactAlarm', 'fullScreen'] as const)
        await app.store.requestPermission(kind).catch(() => undefined)
      const got = await Promise.race([
        app.store.sync().catch(() => false),
        new Promise<false>((r) => setTimeout(() => r(false), SYNC_WAIT_MS)),
      ])
      markMovePending(!got)
      app.setMe(out.person_id)
      app.setPerson(out.person_id)
      app.bump()
      props.onDone()
    } catch (e) {
      if (isLocked(e)) setLockedUntil(Date.now() + lockMs())
      setErr(e instanceof TransferError ? e.message : failMessage(e, '옮겨 오지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      className="intro"
      title=""
      onBack={props.onBack}
      footer={
        <>
          <Next
            label={busy ? '옮겨 오는 중…' : '옮겨오기'}
            disabled={code.length !== 6 || busy || locked}
            why={
              locked
                ? fill('{code_minutes}분 뒤에 다시 해 주세요')
                : code.length === 6
                  ? undefined
                  : '6자리를 모두 넣어 주세요'
            }
            focus="code-input"
            onClick={() => claim({ code })}
          />
          <button className="link small" data-testid="O03a-no-old" onClick={props.noOld}>
            예전 폰이 없어요
          </button>
        </>
      }
    >
      <Ask
        kicker="새 폰으로 옮겨오기"
        q={<>예전 폰의 번호나 QR을 넣어 주세요</>}
        why="예전 폰의 더보기 › 프로필 › 이 폰 › 새 폰으로 옮기기에 보여요. 예전 폰이 없으면 가족 폰의 더보기 › 프로필 › 연결 관리 › 새 폰 연결해 주기에서 받아요. 번호는 한 번만 쓸 수 있어요(예전 폰 24시간 · 가족 폰 10분)."
      />
      <CodeInput value={code} onChange={setCode} label="옮기기 번호" />
      <ScanButton onText={(text) => claim({ qr: text })} onError={() => setErr(CAMERA_DENIED)} />
      <p className="notice-box">옮기면 기록 · 약 · 가족 연결이 이 폰으로 와요. 예전 폰은 로그아웃돼요.</p>
      {err && (
        <p className="notice" data-testid="O03a-error">
          {err}
        </p>
      )}
    </Screen>
  )
}

/** X3 '새 폰 연결해 주기'(정의 v4.2 M2): 폰을 바꾸는 가족의 새 폰이 O03a에 넣을 번호 · QR(10분 · 한 번) */
export function FamilyMove(props: { person: string; name: string; onBack: () => void }) {
  const fill = useFill()
  const app = useApp()
  const [t, setT] = useState<TransferTicket | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function make() {
    setBusy(true)
    setErr('')
    try {
      setT(await app.transfers.forFamily(props.person))
    } catch (e) {
      setErr(e instanceof TransferError ? e.message : failMessage(e, '번호를 만들지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void make()
    // 들어올 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <TestScope id="X3m">
      <Screen
        title="새 폰 연결해 주기"
        onBack={props.onBack}
        footer={
          <button className="btn l" data-testid="X3m-renew" disabled={busy} onClick={make}>
            새 번호 받기
          </button>
        }
      >
        <p className="why lead">
          {props.name}의 새 폰에서 다나를 열고 <b>기존 사용자이신가요?</b>를 눌러 이 QR을 찍거나 번호를 넣어요.
        </p>
        {t && (
          <>
            <QrBox text={t.qr} />
            <div>
              <p className="center-note">옮기기 번호</p>
              <p className="code-plain" aria-label={`옮기기 번호 ${t.code.split('').join(' ')}`}>
                {t.code.slice(0, 3)} {t.code.slice(3)}
              </p>
              <p className="center-note">{fill('{family_minutes}분 동안 한 번 쓸 수 있어요')}</p>
            </div>
          </>
        )}
        <p className="notice-box">옮기면 {props.name}의 예전 폰은 로그아웃돼요. 약 알람도 새 폰에서 울려요.</p>
        {err && <p className="notice">{err}</p>}
      </Screen>
    </TestScope>
  )
}

/** X7t 예전 폰: 옮기기 QR과 번호를 보여 준다(들어오면 바로 하나 받음) */
export function MoveOut(props: { onBack: () => void }) {
  const fill = useFill()
  const app = useApp()
  // 동의문구 v4.0 3장(G-5): 거둔 동안 적은 기록은 서버에 없어 새 폰으로 옮겨지지 않는다 → 옮기기 전에 알림
  const pause = usePause(app.me)
  const [t, setT] = useState<TransferTicket | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function make() {
    setBusy(true)
    setErr('')
    try {
      setT(await app.transfers.create())
    } catch (e) {
      setErr(failMessage(e, '번호를 받지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void make()
    // 들어올 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <TestScope id="X7t">
      <Screen
        title="새 폰으로 옮기기"
        onBack={props.onBack}
        footer={
          <button className="btn l" data-testid="X7t-renew" disabled={busy} onClick={make}>
            새 번호 받기
          </button>
        }
      >
        <p className="why lead">
          새 폰에서 다나를 열고 <b>기존 사용자이신가요?</b>를 눌러 이 QR을 찍거나 번호를 넣어요.
        </p>
        {t && (
          <>
            <QrBox text={t.qr} />
            <div>
              <p className="center-note">옮기기 번호</p>
              <p className="code-plain" aria-label={`옮기기 번호 ${t.code.split('').join(' ')}`}>
                {t.code.slice(0, 3)} {t.code.slice(3)}
              </p>
              <p className="center-note">{fill('{transfer_hours}시간 동안 한 번 쓸 수 있어요')}</p>
            </div>
          </>
        )}
        <p className="notice-box">옮기면 이 폰은 로그아웃돼요. 약 알람도 새 폰에서 울려요.</p>
        {(pause.stopped || pause.held > 0) && (
          <p className="notice" role="alert" data-testid="X7t-held">
            {pause.held > 0 ? `이 폰에만 있는 기록 ${pause.held}개는` : '동의를 거둔 동안 적은 기록은'} 서버에 없어 새
            폰으로 옮겨지지 않아요 · 옮기기 전에 {CONSENT_PATH}에서 다시 동의하면 올라간 뒤 함께 옮겨져요
          </p>
        )}
        {/* 명세 v4.21 X7t: 번호 아래 한 줄 경고(일반 글 색, 주황 상자 아님) */}
        <p className="why" data-testid="X7t-keep">
          이 번호는 나만 써요. 다른 사람에게 알려 주지 마세요.
        </p>
        {err && <p className="notice">{err}</p>}
      </Screen>
    </TestScope>
  )
}
