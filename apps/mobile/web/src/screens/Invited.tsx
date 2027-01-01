import { useCallback, useEffect, useRef, useState } from 'react'
import { josa } from '../app/josa'
import { dayWord } from '../app/time'
import { useApp, type App } from '../app/context'
import type { AlertMode, Ended, Inbox, Incoming, Linked, Progress, RecordSum, Sent } from '../data/addressInvites'
import { PROVIDER_WORD, type Provider } from '../data/account'
import { InviteError, type InviteKey } from '../data/invites'
import { failMessage, NeedNetwork } from '../data/people'
import { Ask } from '../ui/intro'
import { LineIcon } from '../ui/icons'
import { setting } from '../data/settings'
import { JoinConsent, SignUpButtons, useApple, useKakao } from '../ui/JoinConsent'
import { AccountSheet } from './Account'
import { Choice, Field, Next, Screen, Sheet, TestScope } from '../ui/kit'
import { AGREE_FIRST, agreeToShare, ConsentList, ShareBox, useRevoked } from '../ui/ShareConsent'

/**
 * 초대를 받은 쪽(Google 주소 OGA · 카카오톡 링크 · QR · 코드 OGL · XM · 기다림)과 보낸 쪽의 마지막 확인(ACK · XMC) — B4 v4.60.
 * 받은 쪽이 수락해도 보낸 쪽이 확인하기 전에는 아무 기록도 오지 않는다(서버가 막는다).
 */

const ALERT_WORD: Record<AlertMode, string> = { missed: '약을 안 먹었을 때만', every: '약 시간마다', off: '받지 않음' }

function inviteMessage(e: unknown): string {
  if (e instanceof InviteError) {
    if (e.code === 'FAM0003') return '초대가 취소됐어요'
    if (e.code === 'FAM0004') return '초대 기한이 지났어요'
    return e.message
  }
  return failMessage(e)
}

const sumLine = (s: RecordSum) =>
  [`약 ${s.meds}개`, `기록 ${s.days}일`, s.last && `마지막 ${dayWord(s.last)}`].filter(Boolean).join(' · ')

function Fail(props: { text: string }) {
  if (!props.text) return null
  return (
    <p className="notice" role="alert">
      {props.text}
    </p>
  )
}

type Step = { at: 'card' } | { at: 'same'; name: string } | { at: 'pick'; mine: RecordSum; theirs: RecordSum }

/** 계정 확인(카카오 · Google) 결과: 토큰, 없으면 가입 없이(아직 못 쓰는 앱 · 서버). null이면 다른 화면으로 갔다(쓰던 기록 불러오기) */
export type AccountAsk = (provider: Provider) => Promise<{ token?: string; error?: string } | null>

/** OGA · OGL 받은 초대 → (등록해 둔 환자와 같은 사람인지) → XM 기록 고르기 → 수락 */
export function Received(props: {
  invites: Incoming[]
  /** OGL: 링크 · 코드로 연 초대(invites는 그 하나). 없으면 내 Google 주소로 온 초대(OGA) */
  open?: InviteKey
  /** OGL: 처음 쓰는 폰이 수락하며 가입한다 */
  signUp?: AccountAsk
  /** 사람 없는 폰(인트로): 계정 확인으로 받은 토큰 */
  token?: string | null
  /** 인트로: 개인정보 동의를 이미 받았는지. 환자 본인 폰은 건강 정보 동의까지 여기서 받는다 */
  agreed?: boolean
  onBack: () => void
  onAccepted: (inv: Incoming) => void
  /** 남은 초대가 없음(모두 '모르는 사람이에요' 또는 취소됨) */
  onNone: () => void
}) {
  const app = useApp()
  const kakao = useKakao()
  const apple = useApple()
  const [list, setList] = useState(props.invites)
  const [inv, setInv] = useState<Incoming | null>(list.length === 1 ? list[0] : null)
  const [step, setStep] = useState<Step>({ at: 'card' })
  const [pick, setPick] = useState<'mine' | 'theirs'>('theirs')
  const [same, setSame] = useState(false)
  const [consent, setConsent] = useState(false)
  const [share, setShare] = useState(false)
  const [allFor, setAllFor] = useState('') // D-1220-OVW-G4 [모두 동의]를 누른 때의 목록
  const revoked = useRevoked(app.me)
  const listed = revoked.join()
  const agreed = listed ? allFor === listed : share
  const [err, setErr] = useState('')
  const [name, setName] = useState('')
  const [join, setJoin] = useState(false)
  const token = useRef(props.token)
  const patient = inv?.role === 'patient_phone'
  const fresh = !app.me
  const id = props.open ? 'OGL' : 'OGA'
  // 링크 초대에는 상대를 알아볼 주소가 없으니, 처음 쓰는 폰은 보낸 사람이 볼 이름을 적는다
  const naming = Boolean(props.open) && fresh
  const signUp = naming && !token.current ? props.signUp : undefined
  const ask = fresh && (patient || !props.agreed)

  async function accept(input: { same_person?: boolean; pick?: 'mine' | 'theirs' } = {}) {
    if (!inv) return
    setErr('')
    try {
      // 이 폰에만 있는 기록부터 서버로: 고르지 않은 기록도 빠짐없이 보관된다
      if (app.me && !(await app.store.sync().catch(() => false))) throw new NeedNetwork('안 보낸 기록')
      const more = { ...(token.current ? { id_token: token.current } : {}), ...input }
      const r = props.open
        ? await app.invites.accept({ ...props.open, ...(naming ? { name: name.trim() } : {}), ...more })
        : await app.invites.address.accept(inv.invite_id, more)
      if (!('state' in r)) return // 아이 폰(바로 연결)은 이 화면에 오지 않는다
      if (r.state === 'ask_same') return setStep({ at: 'same', name: r.cared_name })
      if (r.state === 'choose') {
        // 처음에는 환자 폰의 기록이 골라져 있다
        setPick(patient ? 'mine' : 'theirs')
        return setStep({ at: 'pick', mine: r.mine, theirs: r.theirs })
      }
      props.onAccepted(inv)
    } catch (e) {
      if (app.me && e instanceof InviteError && e.code === 'FAM0012') return setJoin(true)
      setErr(props.open && e instanceof InviteError ? e.message : inviteMessage(e))
    }
  }
  /** [카카오 로그인] · [Google로 가입하기] = 가입 확인 + 수락 */
  async function joinAndAccept(provider: Provider) {
    setErr('')
    const g = await props.signUp!(provider)
    if (!g) return
    if (g.error !== undefined) return setErr(g.error) // 창을 닫은 것은 글 없이 멈춘다(가입 없이 수락으로 넘어가지 않게)
    token.current = g.token
    await accept()
  }
  async function decline() {
    if (!inv) return
    setErr('')
    try {
      await (props.open ? app.invites.decline(props.open) : app.invites.address.decline(inv.invite_id, token.current))
    } catch (e) {
      // 그새 취소된 초대면 거절과 같다
      if (!(e instanceof InviteError)) return setErr(inviteMessage(e))
    }
    const rest = list.filter((x) => x.invite_id !== inv.invite_id)
    if (!rest.length) return props.onNone()
    setList(rest)
    setInv(rest.length === 1 ? rest[0] : null)
  }
  const back = () => {
    setErr('')
    if (step.at !== 'card') return setStep({ at: 'card' })
    if (inv && list.length > 1) return setInv(null)
    props.onBack()
  }

  if (!inv)
    return (
      <TestScope id="OGA">
        <Screen id="OGA" className="intro" title="" onBack={props.onBack}>
          <Ask kicker="가족(보호자) 초대" q={`초대가 ${list.length}개 왔어요`} why="먼저 볼 초대를 골라 주세요" />
          {list.map((x) => (
            <Choice
              key={x.invite_id}
              chev
              testid={`invite-${x.invite_id}`}
              title={`${x.from} 님`}
              sub={x.relation ? `나를 부른 이름 · ${x.relation}` : `${x.person_name} 기록`}
              onClick={() => setInv(x)}
            />
          ))}
        </Screen>
      </TestScope>
    )
  if (step.at === 'same')
    return (
      <TestScope id="OGA">
        <Screen
          id="OGA"
          className="intro"
          title=""
          onBack={back}
          footer={
            <>
              <Next
                label="같은 사람이에요"
                testid="same"
                onClick={() => {
                  setSame(true)
                  return accept({ same_person: true })
                }}
              />
              <button
                className="link"
                data-testid="OGA-different"
                onClick={() => setErr(`이미 ${step.name} 님을 챙기고 있어요 · 이 초대로 연결하지 않아요`)}
              >
                다른 사람이에요
              </button>
            </>
          }
        >
          <Ask kicker="환자 초대" q={`등록해 둔 ${josa(step.name, '와')} 같은 사람인가요?`} />
          <Fail text={err} />
        </Screen>
      </TestScope>
    )
  if (step.at === 'pick') {
    const mineTitle = patient ? '내 폰의 약 목록' : '내가 적은 약 목록'
    const theirTitle = patient ? `${josa(inv.from, '가')} 적은 약 목록` : `${inv.person_name} 폰의 약 목록`
    const needShare = patient && pick === 'mine' // 내 기록을 가족과 나누게 되므로 동의를 여기서 받는다
    const box = (which: 'mine' | 'theirs', title: string, s: RecordSum) => (
      <Choice
        key={which}
        on={pick === which}
        testid={which}
        line={(which === 'mine') === patient ? 'phone' : 'pencil'}
        title={title}
        sub={sumLine(s)}
        onClick={() => setPick(which)}
      />
    )
    const boxes = [box('theirs', theirTitle, step.theirs), box('mine', mineTitle, step.mine)]
    return (
      <TestScope id="XM">
        <Screen
          id="XM"
          className="intro"
          title=""
          onBack={back}
          footer={
            <>
              <Next
                label="이 목록으로 연결하기"
                disabled={needShare && !agreed}
                why={listed ? '모두 동의하면 켜져요' : AGREE_FIRST}
                focus={listed ? 'agree-all' : 'agree-share'}
                onClick={async () => {
                  setErr('')
                  if (needShare)
                    try {
                      await agreeToShare(app, app.me!, app.me!, listed ? revoked : [])
                    } catch (e) {
                      return setErr(failMessage(e))
                    }
                  await accept({ pick, ...(same ? { same_person: true } : {}) })
                }}
              />
              <button className="link" data-testid="XM-cancel" onClick={props.onBack}>
                취소
              </button>
            </>
          }
        >
          <Ask kicker="가족 연결" q="어느 약 목록을 같이 볼까요?" />
          {patient ? boxes.reverse() : boxes}
          <p className="field-hint">고르지 않은 목록도 지우지 않고 보관해요</p>
          {needShare &&
            (listed ? (
              <ConsentList who="가족" kinds={revoked} on={agreed} onToggle={() => setAllFor(agreed ? '' : listed)} />
            ) : (
              <ShareBox who="가족" on={share} onToggle={() => setShare((v) => !v)} />
            ))}
          <Fail text={err} />
        </Screen>
      </TestScope>
    )
  }
  const noName = naming && !name.trim()
  const why = noName ? '내 이름을 적어 주세요' : ask && !consent ? '동의를 눌러 주세요' : undefined
  return (
    <TestScope id={id}>
      <Screen
        id={id}
        className="intro"
        title=""
        onBack={back}
        {...(props.open ? { progress: [1, 2] as [number, number], fill: 66, steps: ['연결', '알림'] } : {})}
        footer={
          <>
            {signUp ? (
              <SignUpButtons
                testid="accept"
                agreed={!why}
                why={why}
                focus={noName ? 'ogl-name' : 'join-agree'}
                onPick={joinAndAccept}
              />
            ) : (
              <Next
                label="수락"
                testid="accept"
                ask={noName}
                disabled={Boolean(why)}
                why={why}
                focus={noName ? 'ogl-name' : 'join-agree'}
                onClick={() => accept()}
              />
            )}
            {signUp && setting('family_requires_account') !== 1 && (
              <button className="link" data-testid="OGL-no-account" onClick={() => (why ? setErr(why) : void accept())}>
                {kakao || apple ? '가입 없이 수락' : 'Google 계정이 없어요 · 가입 없이 수락'}
              </button>
            )}
            <button className="link" data-testid={`${id}-unknown`} onClick={() => void decline()}>
              모르는 사람이에요
            </button>
          </>
        }
      >
        <Ask
          kicker={patient ? '환자 초대' : '가족(보호자) 초대'}
          q={patient ? `${inv.from}님이 ${inv.person_name}님을 먼저 등록했어요` : `${inv.from} 님이 초대했어요`}
        />
        <div className="group" data-testid={`${id}-table`}>
          {!props.open && (
            <div className="kv wide">
              <span>보낸 사람</span>
              <b>{inv.from}</b>
            </div>
          )}
          {patient ? (
            <div className="kv wide">
              <span>나를 부른 이름</span>
              <b>{inv.person_name}</b>
            </div>
          ) : (
            <>
              <div className="kv wide">
                <span>나를 부른 이름</span>
                <b>{inv.relation || '가족(보호자)'}</b>
              </div>
              <div className="kv wide">
                <span>할 수 있는 일</span>
                <b>{inv.permission === 'view' ? '같이 보기' : '같이 보기 · 대신 적기'}</b>
              </div>
              <div className="kv wide">
                <span>약 알림</span>
                <b>{ALERT_WORD[inv.alert_mode]}</b>
              </div>
            </>
          )}
        </div>
        {naming && (
          <>
            <p className="label">{inv.from} 님에게 보일 내 이름</p>
            <Field
              id="ogl-name"
              autoFocus={!name}
              data-testid="OGL-name"
              aria-label="내 이름"
              className={name ? 'filled' : undefined}
              placeholder="예: 서연"
              maxLength={20}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </>
        )}
        <p className="notice-box">
          <LineIcon name="lock" />
          {inv.from} 님이 한 번 더 확인하면 연결돼요
        </p>
        {ask && <JoinConsent health={patient} on={consent} onToggle={() => setConsent((v) => !v)} />}
        <Fail text={err} />
      </Screen>
      {join && (
        <AccountSheet
          why="family"
          onClose={() => setJoin(false)}
          onJoined={() => {
            setJoin(false)
            void accept()
          }}
          onSwitched={props.onBack}
        />
      )}
    </TestScope>
  )
}

const POLL_MS = 5000

/** 수락한 뒤: 보낸 쪽이 확인할 때까지. 화면을 보고 있는 동안 5초마다 묻는다 */
export function WaitConfirm(props: {
  id: string
  /** 보낸 사람(다시 켠 폰은 서버에서 다시 받는다) */
  from?: string
  onBack?: () => void
  /** 이미 쓰는 폰: 기다리는 동안 하던 일로 */
  onLater?: () => void
  onEnd: (p: Ended) => void
}) {
  const { invites } = useApp()
  const [from, setFrom] = useState(props.from ?? '')
  const [err, setErr] = useState('')
  const end = useRef(props.onEnd)
  end.current = props.onEnd
  const { id } = props
  const over = useRef(false) // 끝난 것은 한 번만 알린다
  const look = useCallback(async () => {
    const p = await invites.address.state(id).catch((e): Progress => {
      if (e instanceof InviteError) return { state: 'cancelled' } // 초대 자체가 없어짐(보낸 쪽이 기록을 지움 등)
      throw e
    })
    if (over.current || p.state === 'waiting') return
    over.current = true
    end.current(p)
  }, [invites, id])
  useEffect(() => {
    over.current = false
    const tick = () => document.visibilityState !== 'hidden' && void look().catch(() => undefined)
    tick()
    const t = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      over.current = true
      clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [look])
  useEffect(() => {
    if (from) return
    let live = true
    invites.address
      .inbox()
      .then((b) => live && setFrom(b.waiting.find((x) => x.invite_id === id)?.from ?? ''))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [invites, id, from])
  return (
    <TestScope id="OGAw">
      <Screen
        id="OGAw"
        className="intro"
        title=""
        onBack={props.onBack}
        footer={
          props.onLater ? (
            <Next label="확인" onClick={props.onLater} />
          ) : (
            <Next
              label="다시 확인하기"
              onClick={() => {
                setErr('')
                return look().catch((e) => setErr(inviteMessage(e)))
              }}
            />
          )
        }
      >
        <Ask
          kicker="가족(보호자) 초대"
          q={`${from || '가족'} 님이 확인하면 연결돼요`}
          why="연결되기 전에는 약과 기록이 보이지 않아요."
        />
        <Fail text={err} />
      </Screen>
    </TestScope>
  )
}

/** '엄마(서연)'. 이름을 아직 모르면(처음 쓰는 폰) 관계만, 환자를 불렀으면 환자 이름 */
export function sentName(s: Sent): string {
  if (s.role === 'patient_phone') return s.person_name || '가족'
  const rel = s.relation || '가족'
  return s.accepted_name && s.accepted_name !== rel ? `${rel}(${s.accepted_name})` : rel
}

/** 저절로 올라온 창이 이만큼은 눌림을 받지 않는다: 아래 탭을 누르려던 손이 버튼에 닿지 않게(D-1226-20) */
const SETTLE_MS = 1000

/** 보낸 쪽 마지막 확인: ACK, 두 기록이 있으면 XMC. popped = 누르지 않았는데 저절로 뜬 창 */
export function AckSheet(props: {
  sent: Sent
  popped?: boolean
  onClose: () => void
  onDone: (r: Linked | null) => void
}) {
  const app = useApp()
  const shown = useRef(Date.now())
  const early = () => Boolean(props.popped) && Date.now() - shown.current < SETTLE_MS
  const close = () => {
    if (!early()) props.onClose()
  }
  const { sent } = props
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const who = sentName(sent)
  async function run(work: () => Promise<Linked | null>) {
    setErr('')
    try {
      props.onDone(await work())
    } catch (e) {
      setErr(inviteMessage(e))
    }
  }
  const link = async (pick?: 'mine' | 'theirs') => {
    if (early()) return
    await run(async () => {
      // 이 폰에만 있는 기록부터 서버로(두 기록 가운데 하나를 고를 때)
      if (sent.choice && !(await app.store.sync().catch(() => false))) throw new NeedNetwork('안 보낸 기록')
      return app.invites.address.confirm(sent.invite_id, pick)
    })
  }
  // 되돌릴 수 없으니 '아니에요' 뒤에 한 번 더 묻는다(D-1226-20)
  const no = () => {
    if (!early()) setAsking(true)
  }
  if (asking)
    return (
      <TestScope id="ACKc">
        <Sheet title="초대를 취소할까요?" className="account-sheet" screenId="ACKc" onClose={() => setAsking(false)}>
          <p className="why">취소하면 {who} 님과 연결되지 않아요. 다시 부르려면 초대를 새로 보내요.</p>
          <Fail text={err} />
          <Next
            label="초대 취소하기"
            testid="yes"
            className="btn primary l"
            onClick={() => run(() => app.invites.address.cancel(sent.invite_id).then(() => null))}
          />
          <button
            className="link"
            data-testid="ACKc-back"
            onClick={() => {
              setErr('')
              setAsking(false)
            }}
          >
            그대로 둘게요
          </button>
        </Sheet>
      </TestScope>
    )
  const ok = <Next label="맞아요, 연결해요" testid="ok" className="btn primary l" onClick={() => link()} />
  const c = sent.choice
  if (c) {
    const caller = sent.role === 'guardian_phone' // 내가 환자 쪽
    const phone = { long: `${sent.person_name} 폰의 약 목록`, short: `${sent.person_name} 폰` }
    const wrote = caller
      ? {
          long: `${josa(sent.relation || '가족', '가')} 적은 약 목록`,
          short: `${josa(sent.relation || '가족', '가')} 적은 목록`,
        }
      : { long: '내가 적은 약 목록', short: '내가 적은 목록' }
    const name = { mine: caller ? phone : wrote, theirs: caller ? wrote : phone }
    const other = c.pick === 'mine' ? 'theirs' : 'mine'
    return (
      <TestScope id="XMC">
        <Sheet
          title={`${who} 님이 '${name[c.pick].long}'을 골랐어요`}
          className="account-sheet"
          screenId="XMC"
          onClose={close}
        >
          <div className="group">
            <div className="kv wide">
              <span>같이 볼 목록</span>
              <b data-testid="XMC-use">
                {name[c.pick].short} · 약 {c[c.pick].meds}개
              </b>
            </div>
            <div className="kv wide">
              <span>보관할 목록</span>
              <b data-testid="XMC-keep">
                {name[other].short} · 약 {c[other].meds}개
              </b>
            </div>
          </div>
          <Fail text={err} />
          {ok}
          {c.can_change ? (
            <Next label="다른 목록으로 할게요" testid="other" className="btn" onClick={() => link(other)} />
          ) : (
            <Next label="아니에요" testid="no" className="btn" onClick={no} />
          )}
        </Sheet>
      </TestScope>
    )
  }
  return (
    <TestScope id="ACK">
      <Sheet title="" label="마지막 확인" className="account-sheet" screenId="ACK" onClose={close}>
        <Ask
          kicker={sent.role === 'patient_phone' ? '환자 초대' : '가족(보호자) 초대'}
          q={`${who} 님이 초대를 수락했어요. 맞나요?`}
        />
        <div className="group">
          {sent.accepted_name && (
            <div className="kv wide">
              <span>받은 사람이 적은 이름</span>
              <b>{sent.accepted_name}</b>
            </div>
          )}
          {(sent.provider === 'kakao' || sent.provider === 'apple') && (
            <div className="kv wide">
              <span>가입</span>
              <b data-testid={`ACK-${sent.provider}`}>{PROVIDER_WORD[sent.provider]}</b>
            </div>
          )}
          {sent.hint && sent.provider !== 'kakao' && sent.provider !== 'apple' && (
            <div className="kv wide">
              <span>Google 주소</span>
              <b data-testid="ACK-hint">{sent.hint}</b>
            </div>
          )}
          {sent.role === 'guardian_phone' && (
            <div className="kv wide">
              <span>관계</span>
              <b>{sent.relation || '가족(보호자)'}</b>
            </div>
          )}
        </div>
        <p className="why">모르는 이름이면 &lsquo;아니에요&rsquo;를 눌러 주세요</p>
        <Fail text={err} />
        {ok}
        <button className="link" data-testid="ACK-no" onClick={no}>
          아니에요
        </button>
      </Sheet>
    </TestScope>
  )
}

/** 한 줄 알림 시트: 초대가 취소됐어요 · 하늘이 님이 ○○ 기록으로 정했어요 */
export function InviteNotice(props: { text: string; onClose: () => void }) {
  return (
    <TestScope id="OGAn">
      <Sheet title={props.text} className="account-sheet" onClose={props.onClose}>
        <Next label="확인" testid="ok" className="btn primary l" onClick={props.onClose} />
      </Sheet>
    </TestScope>
  )
}

/** 기다리던 초대가 끝났을 때 알려 줄 말. 조용히 이어졌으면 null */
export function endText(p: Ended): string | null {
  if (p.state === 'cancelled') return '초대가 취소됐어요'
  if (p.state === 'expired') return '초대 기한이 지났어요'
  if (p.state !== 'linked' || !p.changed) return null
  const kept = p.kept === 'mine' ? '내가 적은 약 목록' : `${p.person_name} 폰의 약 목록`
  return `${p.person_name} 님이 '${kept}'으로 정했어요`
}

const EMPTY: Inbox = { incoming: [], waiting: [], sent: [], need_token: false }
/** 화면을 보는 동안 다시 묻는 간격(앱의 1분 받기와 같이) */
const ASK_MS = 55_000

async function ask(app: App): Promise<Inbox> {
  const { address } = app.invites
  const box = await address.inbox()
  if (!box.need_token || !(await app.account.available())) return box
  // IDN-4 전에 가입한 계정: 받은 초대를 찾으려면 Google 확인이 한 번 필요하다(묻지 않고 될 때만)
  const token = await app.account.silent()
  return token ? address.inbox(token) : box
}

/** 받은 초대 · 보낸 초대. 앱을 열 때 · 돌아올 때 · 받기가 끝날 때 다시 묻는다. 못 받으면 마지막 것 그대로 */
export function useInbox(): { box: Inbox; reload: () => Promise<Inbox | null> } {
  const app = useApp()
  const [box, setBox] = useState(EMPTY)
  const last = useRef(0)
  const live = useRef(true)
  const now = useRef(app)
  now.current = app
  const reload = useCallback(() => {
    last.current = Date.now()
    return ask(now.current)
      .then((b) => {
        if (live.current) setBox(b)
        return b
      })
      .catch(() => null)
  }, [])
  useEffect(() => {
    live.current = true
    const onShow = () => document.visibilityState === 'visible' && void reload()
    document.addEventListener('visibilitychange', onShow)
    return () => {
      live.current = false
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [reload])
  const { me, tick } = app
  useEffect(() => {
    if (me && Date.now() - last.current > ASK_MS) void reload()
  }, [me, tick, reload])
  return { box, reload }
}
