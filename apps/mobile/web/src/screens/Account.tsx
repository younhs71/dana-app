import { useEffect, useState } from 'react'
import googleG from '../assets/google_g.svg'
import kakaoTalk from '../assets/kakao_talk.svg'
import { arrive } from '../app/arrive'
import { join } from '../app/join'
import { lastSynced } from '../app/lastSync'
import { dayTime, localDay, monthDay } from '../app/time'
import { useApp, useRows, type App } from '../app/context'
import {
  AccountError,
  ACCOUNT_ERRORS,
  knownAccount,
  noteAccount,
  providerOf,
  SIGN_IN_MESSAGE,
  type AccountStatus,
  type FoundRecord,
  type Provider,
} from '../data/account'
import { consentPause } from '../data/consentState'
import { failMessage, NeedNetwork } from '../data/people'
import { Ask } from '../ui/intro'
import { LineIcon } from '../ui/icons'
import { JoinConsent, OnceNote, SignUpButtons } from '../ui/JoinConsent'
import { Next, Screen, Sheet, TestScope } from '../ui/kit'

/** 회원(카카오 · Google 계정) 화면: O03r 이 폰에서 계속 쓸까요 · AC1 가입 시트 · AC2 계정 확인 시트 · X7g 계정(B4 v4.49, 묶음 IDN-3) */

export const accountMessage = (e: unknown) => (e instanceof AccountError ? e.message : failMessage(e))

const DAY_MS = 24 * 60 * 60 * 1000

/** 찾은 기록을 이 폰으로: 표로 잇고 → 폰 허락 · 기록 받기. 표(5분)가 지났으면 again으로 한 번 더 받는다 */
export async function takeOver(app: App, rec: FoundRecord, again?: () => Promise<FoundRecord | null>): Promise<void> {
  let out
  try {
    out = await app.account.restore(rec.ticket)
  } catch (e) {
    const fresh = e instanceof AccountError && e.code === 'IDN0004' ? await again?.() : null
    if (!fresh) throw e
    out = await app.account.restore(fresh.ticket)
  }
  noteAccount(out.person_id, true, rec.provider)
  await arrive(app, out.person_id)
}

/**
 * O03r: 찾은 기록을 쓰던 폰이 따로 있을 때 한 번 확인한다(희성님 12/25 07:18). 계속하면 이전 폰은 서버가 푼다.
 * 이전 폰 이름(기종)은 서버가 알 때만 보여 준다(D-1226-26).
 */
export function KeepHere(props: { rec: FoundRecord; onKeep: () => Promise<void>; onCancel: () => void }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const { rec } = props
  const seen = rec.old_phone?.last_seen_at
  const saved = rec.last_saved_at
  const stale = rec.old_phone && saved && Date.now() - new Date(saved).getTime() > DAY_MS
  return (
    <Screen
      className="intro"
      title=""
      onBack={busy ? undefined : props.onCancel}
      footer={
        <>
          <Next
            label="이 폰에서 계속 쓰기"
            onClick={async () => {
              setErr('')
              setBusy(true)
              try {
                await props.onKeep()
              } catch (e) {
                setErr(accountMessage(e))
              } finally {
                setBusy(false)
              }
            }}
          />
          <button className="link" data-testid="O03r-cancel" disabled={busy} onClick={props.onCancel}>
            취소
          </button>
        </>
      }
    >
      <Ask kicker="폰이 바뀌었어요" q={`${rec.name ? `${rec.name} 님, ` : ''}이 폰에서 계속 쓸까요?`} />
      {(seen || saved) && (
        <div className="group">
          {rec.old_phone?.name && (
            <div className="kv wide">
              <span>이전 폰</span>
              <b data-testid="O03r-phone">{rec.old_phone.name}</b>
            </div>
          )}
          <div className="kv wide">
            <span>{seen ? '마지막 사용' : '마지막 저장'}</span>
            <b data-testid="O03r-last">{dayTime(seen ?? saved)}</b>
          </div>
        </div>
      )}
      {rec.old_phone && (
        <p className="why once">
          <LineIcon name="phone" />
          이전 폰은 로그아웃돼요
        </p>
      )}
      {stale && (
        <p className="confirm-box" data-testid="O03r-stale">
          {dayTime(saved)} 뒤 이전 폰에만 적은 기록은 안 와요
        </p>
      )}
      {err && (
        <p className="notice" role="alert">
          {err}
        </p>
      )}
    </Screen>
  )
}

/** 이 폰에 적은 기록 수(AC2 '이 폰의 기록 n개는 따로 보관해요'): 약 · 먹은 기록 · 몸 상태 · 진료 */
const RECORD_TABLES = ['medication', 'dose_occurrence', 'prn_dose', 'symptom_record', 'health_log', 'visit']
async function countRecords(app: App): Promise<number> {
  const all = await Promise.all(
    RECORD_TABLES.map((t) => app.store.select(t, { person_id: app.me }, undefined, 5000).catch(() => [])),
  )
  return all.reduce((n, r) => n + r.length, 0)
}

/**
 * AC1 가입 시트 → (다른 기록에 묶인 계정이면) AC2 계정 확인 시트.
 * why: family = 가족과 연결하려는 자리, keep = 폰을 바꿔도 기록이 남게(X7p 계정 줄).
 */
export function AccountSheet(props: {
  why: 'family' | 'keep'
  onClose: () => void
  onJoined: () => void
  /** AC2 '예전 기록으로 가기'가 끝남(이 폰의 사람이 바뀜) */
  onSwitched: () => void
}) {
  const app = useApp()
  const rows = useRows('consent', { person_id: app.me })
  // 가입 없이 혼자 쓰던 환자는 ① · ② 동의가 없어 기록이 서버에 안 남는다 → 가입할 때 OP5a와 같은 한 줄로 함께 받는다
  const health = props.why === 'keep' && !app.guardianPhone && consentPause(rows).stopped
  const [agree, setAgree] = useState(false)
  const [err, setErr] = useState('')
  const [taken, setTaken] = useState<{ token: string; canReturn: boolean; records: number } | null>(null)
  async function signUp(provider: Provider) {
    setErr('')
    const s = await app.account.signIn(provider)
    if (s.token === null) return setErr(SIGN_IN_MESSAGE[s.reason])
    try {
      await join(app, app.me!, s.token, health)
      app.bump()
      props.onJoined()
    } catch (e) {
      if (e instanceof AccountError && e.code === 'IDN0002')
        return setTaken({ token: s.token, canReturn: e.canReturn, records: await countRecords(app) })
      setErr(accountMessage(e))
    }
  }
  async function goBackToOld(token: string) {
    setErr('')
    try {
      // 이 폰에만 있는 기록부터 서버로 올린다(두 기록은 합치지 않고, 지우지도 않는다)
      if (!(await app.store.sync().catch(() => false))) throw new NeedNetwork('안 보낸 기록')
      const again = async () => {
        const f = await app.account.preview(token, true)
        return f.found === 'record' ? f : null
      }
      const rec = await again()
      if (!rec) throw new AccountError('IDN0004')
      await takeOver(app, rec, again)
      props.onSwitched()
    } catch (e) {
      setErr(accountMessage(e))
    }
  }
  const note = err && (
    <p className="notice" role="alert">
      {err}
    </p>
  )
  if (taken)
    return (
      <TestScope id="AC2">
        <Sheet title="" label="계정 확인" className="account-sheet" screenId="AC2" onClose={props.onClose}>
          <Ask kicker="계정 확인" q={ACCOUNT_ERRORS.IDN0002} why="두 기록을 합치지 않아요." />
          {taken.canReturn && taken.records > 0 && (
            <p className="notice-box">예전 기록으로 가면 이 폰의 기록 {taken.records}개는 따로 보관해요.</p>
          )}
          {note}
          {taken.canReturn && (
            <Next
              label="예전 기록으로 가기"
              testid="return"
              className="btn primary l"
              onClick={() => goBackToOld(taken.token)}
            />
          )}
          <button
            className="btn"
            data-testid="AC2-other"
            onClick={async () => {
              setTaken(null)
              // 카카오는 다시 물어도 같은 카카오톡 계정이라, 두 버튼이 있는 앞 화면에서 고르게 한다
              if (providerOf(taken.token) === 'kakao') return
              await app.account.forget()
              if (!(await app.account.kakao())) await signUp('google')
            }}
          >
            다른 계정 고르기
          </button>
          <button className="link" data-testid="AC2-cancel" onClick={props.onClose}>
            취소
          </button>
        </Sheet>
      </TestScope>
    )
  return (
    <TestScope id="AC1">
      <Sheet title="" label="회원 가입" className="account-sheet" screenId="AC1" onClose={props.onClose}>
        <Ask
          kicker="여남이"
          q={props.why === 'family' ? '가족과 연결하려면 가입이 필요해요' : '가입해 두면 폰을 바꿔도 기록이 남아요'}
        />
        <JoinConsent on={agree} onToggle={() => setAgree((v) => !v)} health={health} />
        <OnceNote text={props.why === 'family' ? '한 번만 확인해요 · 아이 폰은 필요 없어요' : '한 번만 확인해요'} />
        {note}
        <SignUpButtons agreed={agree} onPick={signUp} />
        <button className="link" data-testid="AC1-cancel" onClick={props.onClose}>
          {props.why === 'family' ? '취소' : '나중에 할게요'}
        </button>
      </Sheet>
    </TestScope>
  )
}

/** 상태를 못 읽었을 때 다시 묻는 간격(화면이 열려 있는 동안) */
const STATUS_RETRY_MS = [3_000, 10_000, 30_000]

/**
 * 이 폰의 계정 상태. can이 거짓이면(옛 APK · 브라우저) 계정 줄을 두지 않는다.
 * status: 서버가 답한 값(받기 전 null) · known: 답이 오기 전 마지막으로 안 값 · failed: 서버에 닿지 못함(저절로 다시 묻는다)
 */
export function useAccountStatus(tick = 0) {
  const { account, me } = useApp()
  const [can, setCan] = useState(false)
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = (n: number) =>
      account
        .status()
        .then((s) => {
          if (!live) return
          noteAccount(me!, s.linked, s.provider)
          setStatus(s)
          setFailed(false)
        })
        .catch(() => {
          if (!live) return
          setFailed(true)
          timer = setTimeout(() => void ask(n + 1), STATUS_RETRY_MS[Math.min(n, STATUS_RETRY_MS.length - 1)])
        })
    void account.available().then((ok) => {
      if (!live) return
      setCan(ok)
      if (ok && me) void ask(0)
    })
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [account, me, tick])
  return { can, status, known: status ?? knownAccount(me), failed }
}

/** X7p '계정' 줄 작은 글. s: 아는 상태(없으면 null) */
export function accountLine(s: AccountStatus | null, failed = false): string {
  if (!s) return failed ? '지금은 확인할 수 없어요' : '확인하는 중…'
  if (!s.linked) return '가입해 두면 폰을 바꿔도 기록이 남아요'
  const last = lastSynced()
  const on = `${s.provider === 'kakao' ? '카카오' : 'Google'} 연결됨`
  return last ? `${on} · 마지막 저장 ${dayTime(last)}` : on
}

/** X7g · X7gk 계정: 연결된 주소(가림, 카카오는 없음) · 마지막 저장 · 연결 끊기(가족 연결 중에는 꺼짐) */
export function AccountScreen(props: { onBack: () => void }) {
  const app = useApp()
  const links = useRows('care_link', {})
  const { status } = useAccountStatus()
  const [err, setErr] = useState('')
  const family = links.some(
    (l) => !l.deleted_at && l.guardian_id !== l.person_id && (l.guardian_id === app.me || l.person_id === app.me),
  )
  const last = lastSynced()
  const off = family || !status?.linked
  const kakao = status?.provider === 'kakao'
  const by = kakao ? '카카오' : 'Google'
  return (
    <Screen id="X7g" title="계정" onBack={props.onBack}>
      <div className="card row">
        {kakao ? (
          <span className="kakao-mark" aria-hidden>
            <img src={kakaoTalk} alt="" />
          </span>
        ) : (
          <img className="google-g" src={googleG} alt="" aria-hidden />
        )}
        <div className="grow">
          <div className="title">
            {status ? (status.linked ? `${by} 계정 연결됨` : '계정 연결 안 됨') : '확인하는 중…'}
          </div>
          {status?.linked && (
            <div className="meta" data-testid="X7g-who">
              {[!kakao && status.email_hint, status.linked_at && `${monthDay(localDay(status.linked_at))} 연결`]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
        </div>
      </div>
      <div className="card pf-rows">
        <div className="acc-row">
          <strong>마지막 저장</strong>
          <span>{last ? dayTime(last) : '아직 없어요'}</span>
        </div>
        <p className="acc-note">
          <LineIcon name="cloud" />
          폰을 바꿔도 {by}로 로그인하면 기록을 불러와요
        </p>
      </div>
      <p className="section">연결 끊기</p>
      <div className="card">
        <button
          className="btn s off-why"
          data-testid="X7g-unlink"
          disabled={off}
          onClick={async () => {
            setErr('')
            try {
              await app.account.unlink(status?.provider ?? 'google')
              noteAccount(app.me!, false)
              await app.account.forget()
              await app.people.consent(app.me!, app.me!, ['account'], false)
              app.bump()
              props.onBack()
            } catch (e) {
              setErr(accountMessage(e))
            }
          }}
        >
          연결 끊기
        </button>
        {family && <p className="meta">가족 연결 중에는 끊을 수 없어요</p>}
      </div>
      {err && (
        <p className="notice" role="alert">
          {err}
        </p>
      )}
    </Screen>
  )
}
