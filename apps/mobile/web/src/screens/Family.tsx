import { setFor } from '../app/personKeys'
import { FailNote } from './Help'
import { useCallback, useEffect, useRef, useState } from 'react'
import { nameOf, useApp } from '../app/context'
import { InviteError, type Invite, type InviteKey, type InvitePreview, type Joined } from '../data/invites'
import { inviteText, sendInviteLink } from '../data/inviteShare'
import { Chips, Field, Next, Question, Screen, TestScope } from '../ui/kit'
import { josa } from '../app/josa'
import { Ask, CodeInput, ScanButton } from '../ui/intro'
import { InviteCode } from '../ui/InviteCode'
import { failMessage } from '../data/people'
import { agreeToShare, AGREE_FIRST, ShareBox, ConsentList, useRevoked } from '../ui/ShareConsent'
import { setting, useFill } from '../data/settings'
import type { AlertMode, Incoming, PhoneRole } from '../data/addressInvites'
import { AddressField, ConfirmAddress, whyOff } from '../ui/AddressForm'
import { AccountSheet } from './Account'
import { Received, type AccountAsk } from './Invited'
import { LineIcon } from '../ui/icons'
import { phoneWords } from '../ui/phoneWords'
import { KID_ON_IPHONE, KidOnIphone } from './KidOnIphone'

/** F2 관계 칩. '직접 적기'를 고르면 칸이 열린다 */
const F2_RELS = ['엄마', '아빠', '배우자', '형제', '직접 적기']

/** 카카오톡으로 초대 버튼(F2 · OP11 · OF1a): 누르면 폰 공유 창이 열리고, 카카오톡과 받을 사람은 직접 고른다 */
export function KakaoNext(props: {
  /** 꺼진 까닭. '동의해 주세요'는 버튼 글에 붙여 보인다 */
  why?: string
  /** 버튼 글(기본: 카카오톡으로 초대) */
  label?: string
  focus?: string
  onClick: () => Promise<unknown>
}) {
  const invite = props.label ?? phoneWords().invite
  const onlyAgree = props.why === AGREE_FIRST
  return (
    <Next
      testid="kakao"
      className={onlyAgree ? 'btn primary why-in' : undefined}
      icon={<LineIcon name="chat" />}
      label={onlyAgree ? `${invite} · 동의하면 켜져요` : invite}
      ask={!onlyAgree && !props.why?.includes('동의')}
      disabled={Boolean(props.why)}
      why={onlyAgree ? undefined : props.why}
      focus={props.focus}
      onClick={props.onClick}
    />
  )
}

/** 가족을 부르기 전에 고를 것(관계 · 기록 나누기 동의). 다 됐으면 undefined */
export function notReady(rel: string | null | undefined, agree: boolean): string | undefined {
  if (!rel?.trim()) return '관계를 골라 주세요'
  return agree ? undefined : AGREE_FIRST
}

/**
 * F2 가족 초대(B4 v4.60, 명세 v4.54): 큰 버튼은 카카오톡(링크를 폰 공유 창으로). 작은 글은 다른 방법 —
 * 가족 연결에 가입이 필수면(family_requires_account 1) Google 주소 · QR(F2g), 그 전에는 QR · 코드.
 * 어느 길이든 받은 사람이 수락한 뒤 내가 마지막으로 확인해야(ACK) 연결된다. 아이 폰만 바로 연결.
 * v4.151: 여기서는 챙기는 가족만 부른다. 환자 본인 폰은 patientPhone = F2p '○○ 폰 연결'(X7L에서 아직 연결 안 됐을 때만).
 */
export function FamilyInvite(props: { onBack: () => void; onSent?: () => void; patientPhone?: boolean }) {
  const app = useApp()
  const subject = app.persons.find((p) => p.id === app.person)
  const name = nameOf(app.persons, app.person)
  const child = subject?.phone_kind === 'child'
  // 잘못 보내지 않게 관계를 미리 고르지 않는다(v4.151)
  const [chip, setChip] = useState<string | null>(null)
  const [own, setOwn] = useState('')
  const [agree, setAgree] = useState(false) // I-024 ④
  const [allFor, setAllFor] = useState('') // D-1220-OVW-G4 [모두 동의]를 누른 때의 목록
  const revoked = useRevoked(app.person)
  const [alert, setAlert] = useState<AlertMode>('missed')
  const [page, setPage] = useState<'form' | 'other' | 'code'>('form')
  const [inv, setInv] = useState<Invite | null>(null)
  const [err, setErr] = useState('')
  // 가입이 먼저라 멈춘 일(가입하면 이어서)
  const [after, setAfter] = useState<(() => void) | null>(null)
  const family = !props.patientPhone
  const role: PhoneRole = family ? 'guardian_phone' : 'patient_phone'
  const mine = app.person === app.me
  const title = family ? '가족 초대' : `${name} 폰 연결`
  const rel = chip === '직접 적기' ? own.trim() : chip
  const who = family ? rel || '가족' : name
  const childPhone = !family && child
  // 다시 필요한 동의가 있으면 목록의 [모두 동의]가 ④까지 켠다. 목록이 바뀌면 다시 눌러야 한다
  const listed = revoked.join()
  const agreed = listed ? allFor === listed : agree
  const why = family
    ? !rel || !listed
      ? notReady(rel, agreed)
      : agreed
        ? undefined
        : '모두 동의하면 켜져요'
    : undefined
  const revived = listed && agreed ? revoked : []
  const byAddress = setting('family_requires_account') === 1 && !childPhone
  const sent = props.onSent ?? props.onBack
  const text = inviteText(name, childPhone)

  /** 초대를 만든다. 이 화면에서 이미 만든 초대가 있으면 그것을 다시 쓴다(두 번 눌러도 초대는 하나) */
  async function make(next: () => void): Promise<Invite | null> {
    setErr('')
    if (inv) return inv
    try {
      if (family) {
        // I-024 ④ · 설계 v4.1 R-08: ④ 체크가 곧 가족과 나누기 동의(인트로 '혼자만 볼게요'였어도) — 서버에 먼저 올린다
        await agreeToShare(app, app.person!, app.me!, revived)
        await app.store.sync().catch(() => false)
      }
      const made = await app.invites.create(
        app.person!,
        role,
        family ? 'manage' : undefined, // 12/19 결정: 역할을 묻지 않고 '대신 적기 켬'으로
        family ? rel || undefined : undefined,
        family ? alert : undefined,
      )
      setInv(made)
      return made
    } catch (e) {
      if (e instanceof InviteError && e.code === 'FAM0012') setAfter(() => next)
      else setErr(failMessage(e, '초대를 만들지 못했어요. 다시 눌러 주세요'))
      return null
    }
  }
  async function kakao(): Promise<void> {
    const made = await make(() => void kakao())
    if (!made) return
    const note = await sendInviteLink(made.link_token, text)
    if (note) return setErr(note)
    sent()
  }
  async function code(): Promise<void> {
    if (why) return setErr(why)
    if (await make(() => void code())) setPage('code')
  }
  const change = <T,>(set: (v: T) => void) => {
    return (v: T) => {
      set(v)
      setInv(null) // 고른 것이 바뀌면 새 초대
      setErr('')
    }
  }
  const joinSheet = after && (
    <AccountSheet
      why="family"
      onClose={() => setAfter(null)}
      onJoined={() => {
        setAfter(null)
        after()
      }}
      onSwitched={props.onBack}
    />
  )

  if (page === 'code' && inv)
    return (
      <Screen id="X3i" title={title} onBack={() => setPage(byAddress ? 'other' : 'form')}>
        <Question
          q="이 코드를 받은 폰에 넣어요"
          why={
            childPhone
              ? "받은 폰의 '초대를 받았어요'에 넣거나, QR을 찍어요."
              : '받은 폰에 넣은 뒤, 내가 확인하면 연결돼요'
          }
        />
        <InviteCode
          inv={inv}
          who={family ? `${who}에게 알려 줄 코드` : `${name} 폰에 넣을 코드`}
          text={text}
          onRenew={(c) => setInv({ ...inv, ...c })}
        />
      </Screen>
    )
  if (page === 'other')
    return (
      <>
        <OtherInvite
          who={who}
          role={role}
          person={app.person!}
          givenBy={app.me!}
          relation={family ? rel || undefined : undefined}
          alert={family ? alert : undefined}
          revive={revived}
          error={err}
          onBack={() => {
            setErr('')
            setPage('form')
          }}
          onSent={sent}
          onCode={code}
          onNeedAccount={(again) => setAfter(() => again)}
        />
        {joinSheet}
      </>
    )
  return (
    <>
      <Screen
        id={family ? 'F2' : 'F2p'}
        title={title}
        onBack={props.onBack}
        footer={
          <>
            <LinkHow who={who} atOnce={childPhone} />
            <KakaoNext
              label={family ? undefined : phoneWords().sendLink}
              why={why}
              focus={!rel ? 'f2-rel' : listed ? 'agree-all' : 'agree-share'}
              onClick={kakao}
            />
            <button
              className="link small"
              data-testid={family ? 'F2-other' : 'F2p-other'}
              onClick={() => {
                if (!byAddress) return void code()
                if (why) return setErr(why)
                setErr('')
                setPage('other')
              }}
            >
              {otherWay(byAddress, family)}
            </button>
          </>
        }
      >
        {!family && (
          <>
            <p className="label">{name} 폰으로 링크를 보내요</p>
            <div className="group">
              <div className="kv wide">
                <span>보이는 것</span>
                <b>지금까지의 기록 그대로</b>
              </div>
              <div className="kv wide">
                <span>할 수 있는 일</span>
                <b>{child ? '약 알림 받기 · 큰 버튼으로 답하기' : '약 알림 받기 · 직접 기록하기'}</b>
              </div>
            </div>
          </>
        )}
        {family && (
          <>
            <p className="label">초대할 가족은 {mine ? '나' : name}의 누구예요?</p>
            <Chips
              id="f2-rel"
              name="rel"
              options={F2_RELS.map((v) => ({ value: v, label: v }))}
              value={chip}
              onChange={change(setChip)}
            />
            {chip === '직접 적기' && (
              <Field
                aria-label="관계 직접 적기"
                data-testid="F2-rel-own"
                autoFocus={!own}
                placeholder="예: 이모"
                maxLength={20}
                value={own}
                onChange={(e) => change(setOwn)(e.target.value)}
              />
            )}
            <p className="label">{who} 폰에 약 알림을 언제 보낼까요?</p>
            <Chips
              name="alert"
              className="grid3 even"
              options={[
                { value: 'off' as AlertMode, label: '안 보내기' },
                { value: 'missed' as AlertMode, label: '약을 안 먹었을 때만' },
                { value: 'every' as AlertMode, label: '약 시간마다' },
              ]}
              value={alert}
              onChange={change(setAlert)}
            />
            <p className="field-hint">많이 아플 때는 무엇을 골라도 알려요</p>
            {listed ? (
              <ConsentList who={who} kinds={revoked} on={agreed} onToggle={() => setAllFor(agreed ? '' : listed)} />
            ) : (
              <ShareBox who={who} whose={mine ? undefined : name} on={agree} onToggle={() => setAgree((v) => !v)} />
            )}
          </>
        )}
        {err && <FailNote text={err} />}
      </Screen>
      {joinSheet}
    </>
  )
}

/** 작은 글(다른 방법). Google 주소 길이면 주소 · QR, 아니면 QR · 코드 */
export const otherWay = (byAddress: boolean, family = true) =>
  byAddress ? 'Google 주소로 초대 · QR' : `옆에 있으면 QR · 코드로 ${family ? '초대' : '연결'}`

/** 보내기 버튼 위 한 줄: 보낸 뒤에 일어날 일(v4.151). 아이 폰만 확인 없이 바로 연결 */
export function LinkHow(props: { who: string; atOnce?: boolean }) {
  return (
    <p className="foot-note" data-testid="link-how">
      {props.atOnce
        ? `${props.who} 폰에서 링크를 누르면 바로 연결돼요`
        : `${josa(props.who, '가')} 수락하고 내가 확인하면 연결돼요`}
    </p>
  )
}

/** F2g 다른 방법으로 초대: 상대의 Google 주소로, 또는 QR · 코드로. 관계 · 동의 · 약 알림은 앞 화면에서 고른 값 */
export function OtherInvite(props: {
  who: string
  role: PhoneRole
  person: string
  givenBy: string
  relation?: string
  alert?: AlertMode
  /** 앞 화면에서 다시 동의한 거둔 동의 */
  revive?: string[]
  error?: string
  onBack: () => void
  onSent: () => void
  onCode: () => Promise<unknown>
  /** 가입이 먼저일 때(FAM0012): again = 가입한 뒤 이어서 할 일 */
  onNeedAccount?: (again: () => void) => void
}) {
  const [email, setEmail] = useState('')
  const [check, setCheck] = useState(false)
  const [busy, setBusy] = useState(false)
  const why = whyOff({ needRel: false, email, needAgree: false, agree: false })
  return (
    <TestScope id="F2g">
      <Screen
        id="F2g"
        title="다른 방법으로 초대"
        onBack={props.onBack}
        footer={
          <>
            <Next
              ask
              label="초대하기"
              disabled={Boolean(why)}
              why={why}
              focus="F2g-email"
              onClick={() => setCheck(true)}
            />
            <button
              className="link small"
              data-testid="F2g-code"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void props.onCode().finally(() => setBusy(false))
              }}
            >
              QR · 코드 보여 주기
            </button>
          </>
        }
      >
        <AddressField
          id="F2g-email"
          autoFocus={!email}
          who={props.who}
          value={email}
          onChange={setEmail}
          hint={`${josa(props.who, '가')} 다나를 열면 초대가 보여요 · 메일은 가지 않아요`}
        />
        {props.error && <FailNote text={props.error} />}
      </Screen>
      {check && (
        <ConfirmAddress
          id="F2gc"
          email={email}
          person={props.person}
          givenBy={props.givenBy}
          role={props.role}
          relation={props.relation}
          alert={props.alert}
          revive={props.revive}
          onClose={() => setCheck(false)}
          onSent={props.onSent}
          onNeedAccount={
            props.onNeedAccount &&
            (() => {
              setCheck(false)
              props.onNeedAccount!(() => setCheck(true))
            })
          }
        />
      )}
    </TestScope>
  )
}

/** 초대 QR(링크 주소)에서 토큰만 꺼낸다. 주소가 아니면 null */
export function tokenOf(text: string): string | null {
  const m = /\/i\/([^/?#\s]+)/.exec(text.trim())
  return m ? decodeURIComponent(m[1]) : null
}

/**
 * OG2 6자리 코드 · OGL 받은 링크(모든 폰). 역할은 초대가 정한다(B4 v4.60).
 * 아이 폰은 여기서 바로 연결하고, 나머지는 OGL(이름 적고 수락) → 보낸 쪽 확인을 기다린다.
 */
export function InviteAccept(props: {
  onBack: () => void
  /** 아이 폰: 바로 연결됨 */
  onDone: (me: string) => void
  /** 수락함 → 보낸 쪽 확인을 기다린다 */
  onWaiting: (inv: Incoming) => void
  /** '모르는 사람이에요': 초대를 닫음 */
  onNone: () => void
  link?: string | null
  /** 정의 v4.2 1.1: 들어온 길이 받을 초대 역할(보호자 길 OG1 = guardian_phone). 없으면 누구 초대든('초대를 받았어요') */
  expect?: PhoneRole
  /** 처음 쓰는 폰: 수락하며 가입(카카오 · Google) · 이미 확인한 토큰 · 이미 받은 개인정보 동의 */
  signUp?: AccountAsk
  token?: string | null
  agreed?: boolean
}) {
  const fill = useFill()
  const app = useApp()
  const [link, setLink] = useState(props.link ?? null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // OGL: 받아들이기 전에 누가 불렀는지 · 관계 · 할 수 있는 일을 보여 준다(D-758-06)
  const [open, setOpen] = useState<{ key: InviteKey; inv: InvitePreview } | null>(null)
  const [kid, setKid] = useState(false)
  const { invites } = app
  const waiting = useRef(props.onWaiting)
  waiting.current = props.onWaiting
  /** 초대 내용을 읽는다. 이 폰이 이미 수락한 링크면 바로 기다리는 화면 */
  const look = useCallback(
    async (key: InviteKey, live: () => boolean = () => true): Promise<InvitePreview | null> => {
      setError('')
      try {
        const inv = await invites.preview(key)
        if (!live()) return null
        if (inv.state === 'waiting') waiting.current(inv)
        else setOpen({ key, inv })
        return inv
      } catch (e) {
        if (!live()) return null
        if (e instanceof InviteError && e.code === KID_ON_IPHONE) setKid(true)
        else setError(e instanceof InviteError ? e.message : failMessage(e, '초대를 열지 못했어요. 다시 눌러 주세요'))
        return null
      }
    },
    [invites],
  )
  useEffect(() => {
    setOpen(null)
    if (!link) return
    let live = true
    void look({ link_token: link }, () => live)
    return () => {
      live = false
    }
  }, [link, look])

  /** 아이 폰: 바로 연결 */
  async function join(key: InviteKey) {
    setBusy(true)
    setError('')
    try {
      const out = (await invites.accept(key)) as Joined
      // D-054: 이어진 뒤 받아 오기가 늦어도 화면을 붙잡지 않는다(8초 넘으면 다음으로, 받기는 뒤에서 이어짐)
      // R7 K1 부르는 말: 8초 넘게 받으면 먼저 다음 화면으로 가지만, 받기가 끝나면 다시 그리게(bump) — K1이 '가족'에 머물지 않게
      const got = app.store
        .sync()
        .catch(() => false)
        .finally(() => app.bump())
      await Promise.race([got, new Promise((r) => setTimeout(r, 8000))])
      const me = out.me ?? out.person_id
      // I-047: 아이 폰은 받기가 끝나기 전에도 K1에서 보호자 부르는 말을 쓰게(폰에만)
      if (out.guardian_name) setFor('dana.guardianName', me, out.guardian_name)
      app.setMe(me)
      app.setPerson(out.person_id)
      app.bump()
      props.onDone(me)
    } catch (e) {
      setError(e instanceof InviteError ? e.message : failMessage(e, '연결하지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  async function enterCode() {
    const key = { code, ...(props.expect ? { expect: props.expect } : {}) }
    const inv = await look(key)
    if (inv?.at_once) await join(key)
  }

  if (kid)
    return (
      <KidOnIphone
        onBack={() => {
          setKid(false)
          if (link) props.onBack()
        }}
      />
    )
  if (open && !open.inv.at_once)
    return (
      <Received
        invites={[open.inv]}
        open={open.key}
        signUp={props.signUp}
        token={props.token}
        agreed={props.agreed}
        onBack={() => (link ? props.onBack() : setOpen(null))}
        onAccepted={props.onWaiting}
        onNone={props.onNone}
      />
    )
  return (
    <Screen
      className="intro"
      title=""
      onBack={props.onBack}
      progress={[1, 2]}
      fill={link ? 100 : 66} /* B4 v4.9: OGL 받은 링크 100 · OG2 6자리 코드 66 */
      steps={['연결', '알림']}
      footer={
        <Next
          label={busy ? '연결하는 중…' : link && !open ? '초대 다시 열기' : '연결하기'}
          ask
          disabled={(!link && code.length !== 6) || busy}
          why={!link && code.length !== 6 ? '6자리를 모두 넣어 주세요' : undefined}
          focus="code-input"
          onClick={() => (open ? join(open.key) : link ? look({ link_token: link }) : enterCode())}
        />
      }
    >
      {link ? (
        <Ask
          kicker="가족 초대"
          q={open ? `${open.inv.from} 님이 초대했어요` : '가족이 보낸 초대예요'}
          why={
            open && (
              <>
                {open.inv.person_name} 폰으로 연결해요. 기록을 같이 보고 <LineIcon name="bell" />
                알림을 받아요
              </>
            )
          }
        />
      ) : (
        <>
          <Ask
            kicker="연결 · 코드"
            q={<>6자리 코드를 넣어 주세요</>}
            why={fill('초대 링크 페이지나 상대 폰에 보여요 · {code_minutes}분')}
          />
          <div className="notice-box" data-testid="OGC-link">
            <b>카톡으로 초대받았다면</b>
            카톡에서 초대 링크를 다시 눌러 주세요. 코드 없이 이어져요
          </div>
          <CodeInput
            value={code}
            onChange={(v) => {
              setCode(v)
              setError('')
            }}
            label="초대 코드"
            autoFocus={!code}
          />
          <ScanButton
            onText={(text) => {
              const t = tokenOf(text)
              if (!t) return setError('다나 초대 QR이 아니에요. 코드를 넣어 주세요')
              setError('')
              setLink(t)
            }}
            onError={setError}
          />
        </>
      )}
      {busy && (
        <p className="field-hint" data-testid="OGC-busy">
          가족과 연결하는 중이에요 · 길어지면 잠시 뒤 안내가 나와요
        </p>
      )}
      {error && <FailNote text={error} />}
    </Screen>
  )
}
