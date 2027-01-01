import { useEffect, useState } from 'react'
import { josa } from '../app/josa'
import { countMoves } from '../data/moveCounts'
import { moveHelp, moveWait, setMoveHelp, setMoveWait } from '../data/moving'
import { watchMove } from '../data/revoked'
import { MoveWait, usePoll } from './MoveAsk'
import { useApp } from '../app/context'
import { failMessage } from '../data/people'
import { arrive } from '../app/arrive'
import {
  CAMERA_DENIED,
  isLocked,
  MOVE_REFUSED,
  TRANSFER_ERRORS,
  TransferError,
  type TransferTicket,
} from '../data/transfers'
import { KID_ON_IPHONE, KidOnIphone } from './KidOnIphone'
import { Ask, CodeInput, QrBox, ScanButton } from '../ui/intro'
import { Next, Screen, TestScope } from '../ui/kit'
import { setting, useFill } from '../data/settings'
import { LineIcon } from '../ui/icons'
import { CONSENT_PATH, usePause } from '../ui/ConsentPaused'

/** 잠금(N번 틀림) 시간 — 서버와 같은 설정값(invite_code_minutes, 기본 10분). 잠금 중에는 [옮겨오기]를 끈다(QR은 횟수에 안 셈) */
const lockMs = () => setting('invite_code_minutes') * 60 * 1000

/**
 * 새 폰으로 옮기기(B2 · 화면명세 v4.5 O03a · X7t, 아키텍처 v4.1 /v1/transfers).
 * 번호 · QR은 {transfer_hours}시간 · 한 번, 새 번호를 받으면 앞 번호는 못 쓴다. 번호를 {code_tries}번 틀리면 {code_minutes}분 잠금(설정값, 기본 24시간 · 5번 · 10분).
 * 명세 v4.106 O03a: QR이 위, 번호가 아래(같은 크기). 옮기기는 두 단계(WDR-2): 누르면 기록을 받고(O03v), 거기서
 * [옮기기 마치기]를 눌러야 이전 폰이 풀린다(DEV0003 → O00r · O00t). 두 단계를 모르는 옛 앱은 누르면 바로 옮겨진다.
 * 명세 v4.116: 어른에게 가족이 만들어 준 번호면 이전 폰의 허락을 기다린다(O03w).
 * 명세 v4.21(정의 v4.2 2장): 번호는 이전 폰 X7t(M1, 기본 1시간) 또는 가족 폰 X3 '새 폰 연결해 주기'(M2, 10분).
 * 옮긴 뒤 폰 허락 3종(알림 → 정확한 시간 → 전체 화면 알람)을 다시 묻고(거절해도 도착), 도착은 역할 화면
 * (환자 · 보호자 = 대화 목록 C7/G5, 아이 폰 = 아이 화면). 알람 7일치는 받기 뒤 폰이 다시 예약한다.
 */

/** O03a 새 폰: 이전 폰의 번호를 넣거나 QR을 찍는다 */
export function MoveIn(props: { onBack: () => void; noOld: () => void; onDone: () => void; note?: string }) {
  const fill = useFill()
  const app = useApp()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(props.note ?? '')
  const [wait, setWait] = useState(moveWait) // 이전 폰의 허락을 기다리는 옮기기(앱을 다시 켜도 이어서)
  const [kid, setKid] = useState(false)
  const [short, setShort] = useState(false) // 번호가 모자란 채 [옮겨오기]를 누름
  const [lockedUntil, setLockedUntil] = useState(0)
  const locked = lockedUntil > Date.now()
  const typed = (v: string) => {
    setCode(v)
    setErr('')
    setShort(false)
  }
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
      if ('ask' in out) {
        setMoveWait(out.ask)
        return setWait(out.ask)
      }
      await arrive(app, out)
      props.onDone()
    } catch (e) {
      if (e instanceof TransferError && e.code === KID_ON_IPHONE) return setKid(true)
      if (isLocked(e)) setLockedUntil(Date.now() + lockMs())
      setErr(e instanceof TransferError ? e.message : failMessage(e, '옮겨 오지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  if (kid) return <KidOnIphone onBack={() => setKid(false)} />
  if (wait)
    return (
      <MoveWait
        id={wait}
        onDone={props.onDone}
        onStop={(why) => {
          setErr(why)
          setWait(null)
        }}
      />
    )
  return (
    <Screen
      className="intro"
      title=""
      onBack={props.onBack}
      footer={
        <>
          <Next
            label={busy ? '옮겨 오는 중…' : '옮겨오기'}
            // 버튼은 늘 켜 두고, 누르면 빠진 칸을 알려 준다(희성님 12/27 21:27)
            disabled={busy || locked}
            why={locked ? fill('{code_minutes}분 뒤에 다시 해 주세요') : undefined}
            onClick={() => {
              if (code.length === 6) return claim({ code })
              setShort(true)
              document.getElementById('code-input')?.focus()
            }}
          />
          <button className="link small" data-testid="O03a-no-old" onClick={props.noOld}>
            이전 폰이 없어요
          </button>
        </>
      }
    >
      <Ask
        kicker="새 폰으로 옮겨오기"
        q="이전 폰의 QR을 찍거나 번호를 넣어 주세요"
        why="이전 폰 › 더보기 › 프로필 › 폰 바꾸기 · 동기화에 보여요. 아이 폰은 보호자 폰 › 함께하는 가족에서 받아요."
      />
      <ScanButton onText={(text) => claim({ qr: text })} onError={(m) => setErr(m && CAMERA_DENIED)} />
      <CodeInput value={code} onChange={typed} label="옮기기 번호" />
      {short && (
        <p className="notice" role="alert" data-testid="O03a-short">
          6자리를 모두 넣어 주세요
        </p>
      )}
      <p className="notice-box">
        <LineIcon name="phone" />
        옮기기를 마칠 때까지 이전 폰은 그대로예요
      </p>
      {err && (
        <p className="notice" data-testid="O03a-error">
          {err}
        </p>
      )}
    </Screen>
  )
}

/**
 * X3 '새 폰 연결해 주기'(정의 v4.2 M2): 폰을 바꾸는 가족의 새 폰이 O03a에 넣을 번호 · QR(10분 · 한 번).
 * 어른이면 새 폰이 번호를 넣은 뒤 이전 폰의 답을 기다린다(X3w). 답이 없으면 이전 폰 없이 옮긴다(X3x).
 */
export function FamilyMove(props: { person: string; name: string; onBack: () => void }) {
  const fill = useFill()
  const app = useApp()
  const [t, setT] = useState<TransferTicket | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const { moves } = app.transfers
  const [id, setId] = useState(() => moveHelp(props.person)) // 전에 만들어 답을 기다리던 번호
  const [ask, setAsk] = useState<{ can_force: boolean } | null>(null)
  const [lost, setLost] = useState(false)
  const follow = (next: string | null) => {
    setMoveHelp(props.person, next)
    setId(next)
  }
  async function make() {
    setBusy(true)
    setErr('')
    try {
      const made = await app.transfers.forFamily(props.person)
      setT(made)
      follow(made.transfer_id)
    } catch (e) {
      setErr(e instanceof TransferError ? e.message : failMessage(e, '번호를 만들지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  usePoll(async () => {
    if (!id) return
    const s = await moves.help(id).catch((e) => {
      if (e instanceof TransferError) return { state: 'expired' as const, can_force: false }
      throw e
    })
    if (s.state === 'waiting' || s.state === 'allowed') return setAsk(s)
    if (s.state === 'open' && t) return
    // 끝났거나(받음 · 거절 · 기한) 전에 만든 번호를 아무도 안 넣음
    const asked = Boolean(ask)
    follow(null)
    setAsk(null)
    setLost(false)
    if (s.state === 'refused') setErr(MOVE_REFUSED)
    else if (s.state === 'received' || s.state === 'done') {
      if (asked) props.onBack()
    } else if (asked) setErr(TRANSFER_ERRORS.DEV0004)
    else if (!t) await make()
  }, Boolean(id))
  useEffect(() => {
    if (!id) void make()
    // 들어올 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (ask && lost)
    return (
      <NoOldPhone
        onBack={() => setLost(false)}
        onForce={async () => {
          await moves.force(id!)
          setAsk({ can_force: false })
          setLost(false)
        }}
      />
    )
  if (ask)
    return (
      <TestScope id="X3w">
        <Screen
          title="새 폰 연결해 주기"
          onBack={props.onBack}
          footer={
            <>
              <button className="btn l" data-testid="X3w-ok" onClick={props.onBack}>
                확인
              </button>
              {ask.can_force && (
                <button className="link" data-testid="X3w-lost" onClick={() => setLost(true)}>
                  이전 폰을 쓸 수 없어요
                </button>
              )}
            </>
          }
        >
          <p className="q">{props.name}의 이전 폰에 물어봤어요</p>
          <p className="why lead">{josa(props.name, '가')} 이전 폰에서 [옮기기]를 누르면 새 폰이 연결돼요.</p>
        </Screen>
      </TestScope>
    )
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
        <p className="notice-box">옮기면 {props.name}의 이전 폰은 로그아웃돼요. 약 알람도 새 폰에서 울려요.</p>
        {err && <p className="notice">{err}</p>}
      </Screen>
    </TestScope>
  )
}

/** X3x 이전 폰을 쓸 수 없을 때(10분 동안 답이 없고, '대신 적기'가 켜진 보호자에게만) */
function NoOldPhone(props: { onBack: () => void; onForce: () => Promise<void> }) {
  const [err, setErr] = useState('')
  return (
    <TestScope id="X3x">
      <Screen
        title="새 폰 연결해 주기"
        onBack={props.onBack}
        footer={
          <>
            <Next
              label="허락 없이 옮기기"
              onClick={async () => {
                setErr('')
                await props.onForce().catch((e) => setErr(failMessage(e)))
              }}
            />
            <button className="link" data-testid="X3x-wait" onClick={props.onBack}>
              조금 더 기다리기
            </button>
          </>
        }
      >
        <p className="q">
          이전 폰을
          <br />
          잃어버렸거나 고장 났나요?
        </p>
        <p className="why lead">이전 폰의 허락 없이 새 폰으로 옮겨요.</p>
        <p className="notice-box">
          연결된 가족 모두에게 알려요. 이전 폰이 켜지면 옮기기를 마치기 전까지 멈출 수 있어요.
        </p>
        {err && (
          <p className="notice" role="alert">
            {err}
          </p>
        )}
      </Screen>
    </TestScope>
  )
}

/** X7t 이전 폰: 옮기기 QR과 번호를 보여 준다(들어오면 바로 하나 받음) */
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
      const counts = app.person ? await countMoves(app.store, app.person).catch(() => undefined) : undefined
      setT(await app.transfers.create(counts))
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
  // 켜 둔 채 새 폰이 마치면 바로 안다(서버가 이 폰을 풀었다고 답함) → O00t
  useEffect(() => {
    watchMove(true)
    return () => watchMove(false)
  }, [])
  usePoll(() => app.transfers.moves.ask(), Boolean(t), 10_000)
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
        <p className="notice-box">옮기기가 끝날 때까지 이 폰은 그대로예요. 끝나면 약 알람은 새 폰에서 울려요.</p>
        {(pause.stopped || pause.held > 0) && (
          <p className="notice" role="alert" data-testid="X7t-held">
            {pause.held > 0
              ? `이 폰에만 있는 기록 ${pause.held}개는`
              : pause.withdrawn
                ? '동의를 취소한 동안 적은 기록은'
                : '이 폰에 적은 기록은'}{' '}
            서버에 없어 새 폰으로 옮겨지지 않아요 · 옮기기 전에 {CONSENT_PATH}에서 {pause.withdrawn ? '다시 ' : ''}
            동의하면 올라간 뒤 함께 옮겨져요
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
