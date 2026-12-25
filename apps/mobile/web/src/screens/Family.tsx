import { setFor } from '../app/personKeys'
import { FailNote } from './Help'
import { useEffect, useState } from 'react'
import { nameOf, useApp } from '../app/context'
import { InviteError, type Invite, type InvitePreview } from '../data/invites'
import { Chips, Choice, Field, Next, Question, Screen } from '../ui/kit'
import { josa } from '../app/josa'
import { Ask, CodeInput, ScanButton } from '../ui/intro'
import { InviteCode } from '../ui/InviteCode'
import { failMessage } from '../data/people'
import { agreeToShare, ShareBox, ShareConsent } from '../ui/ShareConsent'
import { setting, useFill } from '../data/settings'
import type { AlertMode } from '../data/addressInvites'
import { AddressField, ConfirmAddress, whyOff } from '../ui/AddressForm'
import { AccountSheet } from './Account'
import { usePause } from '../ui/ConsentPaused'
import { pausedNames } from '../data/consentState'
import { LineIcon } from '../ui/icons'

/** F2 관계 칩. '직접 적기'를 고르면 칸이 열린다 */
const F2_RELS = ['엄마', '아빠', '배우자', '형제', '직접 적기']

/**
 * F2 가족 초대(B4 v4.58, 묶음 IDN-4). 가족 연결에 가입이 필수가 되면(family_requires_account 1) 상대의 Google 주소로 부르고,
 * 그 전에는 지금처럼 링크 · 6자리 코드. 'Google 계정이 없으면'으로 언제든 링크 · 코드 · QR 길을 연다.
 */
export function FamilyInvite(props: { onBack: () => void; onSent?: () => void }) {
  const [byLink, setByLink] = useState(setting('family_requires_account') !== 1)
  return byLink ? (
    <LinkInvite onBack={props.onBack} />
  ) : (
    <AddressInvite onBack={props.onBack} onSent={props.onSent ?? props.onBack} byLink={() => setByLink(true)} />
  )
}

function AddressInvite(props: { onBack: () => void; onSent: () => void; byLink: () => void }) {
  const app = useApp()
  const subject = app.persons.find((p) => p.id === app.person)
  const name = nameOf(app.persons, app.person)
  // 보호자가 등록한 어른 · 청소년 환자는 본인 폰도 주소로 부른다(아이 폰은 가입 없이 링크 · QR)
  const canPhone = Boolean(subject && subject.id !== app.me)
  const child = subject?.phone_kind === 'child'
  const [role, setRole] = useState<'guardian_phone' | 'patient_phone'>('guardian_phone')
  const [chip, setChip] = useState<string | null>('엄마')
  const [own, setOwn] = useState('')
  const [email, setEmail] = useState('')
  const [agree, setAgree] = useState(false)
  const [alert, setAlert] = useState<AlertMode>('missed')
  const [check, setCheck] = useState(false)
  const [join, setJoin] = useState(false)
  const pause = usePause(app.person)
  const family = role === 'guardian_phone'
  const rel = chip === '직접 적기' ? own.trim() : chip
  const who = family ? rel || '가족' : name
  const why = whyOff({ needRel: family, rel, email, needAgree: family, agree })
  const onlyAgree = why === '④에 동의해 주세요'
  return (
    <>
      <Screen
        id="F2"
        title="가족 초대"
        onBack={props.onBack}
        footer={
          <>
            <Next
              label={onlyAgree ? '초대하기 · ④에 동의하면 켜져요' : '초대하기'}
              disabled={Boolean(why)}
              why={why && !onlyAgree ? why : undefined}
              focus={!rel ? 'f2-rel' : 'F2-email'}
              onClick={() => setCheck(true)}
            />
            <button className="link small" data-testid="F2-link" onClick={props.byLink}>
              Google 계정이 없으면 · 카톡 링크 · QR
            </button>
          </>
        }
      >
        {canPhone && (
          <>
            <Choice
              on={family}
              testid="family"
              title="가족 폰"
              sub="엄마·아빠·형제 등 · 기록을 같이 봐요"
              onClick={() => setRole('guardian_phone')}
            />
            <Choice
              on={!family}
              testid="patient"
              title={`${name} 폰`}
              sub={child ? '아이 폰은 링크 · QR로 연결해요' : `${name} 폰이 이 기록과 연결돼요`}
              onClick={() => (child ? props.byLink() : setRole('patient_phone'))}
            />
          </>
        )}
        {family && (
          <>
            <p className="label">{canPhone ? `${josa(name, '와')}의 관계` : '나와의 관계'}</p>
            <Chips
              id="f2-rel"
              name="rel"
              options={F2_RELS.map((v) => ({ value: v, label: v }))}
              value={chip}
              onChange={setChip}
            />
            {chip === '직접 적기' && (
              <Field
                aria-label="관계 직접 적기"
                data-testid="F2-rel-own"
                placeholder="예: 이모"
                maxLength={20}
                value={own}
                onChange={(e) => setOwn(e.target.value)}
              />
            )}
          </>
        )}
        <AddressField
          id="F2-email"
          who={who}
          value={email}
          onChange={setEmail}
          hint={`${josa(who, '가')} 다나를 열면 초대가 보여요 · 메일은 가지 않아요`}
        />
        {family && (
          <>
            <ShareBox who={who} on={agree} onToggle={() => setAgree((v) => !v)} />
            {pause.stopped && pause.mine && (
              <p className="notice" data-testid="F2-revive">
                거둔 동의({pausedNames(pause.kinds)})가 있어요 · ④에 체크하면 이 동의도 다시 해요
              </p>
            )}
            <p className="label">약 알림</p>
            <Chips
              name="alert"
              className="grid3 even"
              options={[
                { value: 'off' as AlertMode, label: '받지 않음' },
                { value: 'missed' as AlertMode, label: '약을 안 먹었을 때만' },
                { value: 'every' as AlertMode, label: '매번' },
              ]}
              value={alert}
              onChange={setAlert}
            />
            <p className="field-hint">
              <LineIcon name="bell" />
              많이 아플 때는 늘 알려요
            </p>
          </>
        )}
      </Screen>
      {check && (
        <ConfirmAddress
          id="F2c"
          email={email}
          person={app.person!}
          givenBy={app.me!}
          role={role}
          relation={family ? rel || undefined : undefined}
          alert={family ? alert : undefined}
          onClose={() => setCheck(false)}
          onSent={props.onSent}
          onNeedAccount={() => {
            setCheck(false)
            setJoin(true)
          }}
        />
      )}
      {join && (
        <AccountSheet
          why="family"
          onClose={() => setJoin(false)}
          onJoined={() => {
            setJoin(false)
            setCheck(true)
          }}
          onSwitched={props.onBack}
        />
      )}
    </>
  )
}

/**
 * F2 · OP11 · OF1 가족 초대: 역할을 담은 초대(보호자 폰 / 아이·환자 폰). 코드와 링크는 이 화면에서만 보인다.
 */
function LinkInvite(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.persons.find((p) => p.id === app.person)
  const name = nameOf(app.persons, app.person)
  // 설계 v4.0 1.1 ④: 보호자만 가입해 만든 가상 환자(폰 없음)에도 본인 폰을 이을 수 있다(같은 사람 · 같은 방)
  const canPhone = person && person.id !== app.me
  const [role, setRole] = useState<'guardian_phone' | 'patient_phone'>('guardian_phone')
  // 설계 v4.0 2.1 · 12/19 결정: 초대에서 역할을 묻지 않고 처음 값 '대신 적기 켬'(같이 기록)으로 만든다. 바꾸기는 설정 › 함께하는 사람
  const perm = 'manage' as const
  const [inv, setInv] = useState<Invite | null>(null)
  const [error, setError] = useState('')
  const [agree, setAgree] = useState(false) // I-024 ④
  // 설계 v4.1 R-03: 초대에 담는 관계(받은 폰 OGM의 처음 값) — F2 '나와의 관계'
  const [rel, setRel] = useState<string | null>(null)
  // 동의문구 v4.0 3장(G-4): 거둔 동의가 있으면 ④ 체크가 그 동의도 다시 한다는 것을 조용히 하지 않고 보여 준다(R-08 '동의는 하나')
  const pause = usePause(app.person)

  async function make() {
    setError('')
    try {
      if (role === 'guardian_phone') {
        // I-024 ④ · 설계 v4.1 R-08: ④ 체크가 곧 가족과 나누기 동의(인트로 '혼자만 볼게요'였어도) — 서버에 먼저 올린다
        await agreeToShare(app, app.person!, app.me!)
        await app.store.sync().catch(() => false)
      }
      setInv(
        await app.invites.create(
          app.person!,
          role,
          role === 'guardian_phone' ? perm : undefined,
          role === 'guardian_phone' && rel !== '기타' ? (rel ?? undefined) : undefined,
        ),
      )
    } catch (e) {
      setError(failMessage(e, '초대를 만들지 못했어요'))
    }
  }
  if (inv)
    return (
      <Screen id="X3i" title="가족 초대" onBack={props.onBack}>
        <Question q="이 코드를 받은 폰에 넣어요" why="받은 폰의 '초대를 받았어요'에 넣거나, QR을 찍어요." />
        <InviteCode
          inv={inv}
          who={role === 'patient_phone' ? `${name} 폰에 넣을 코드` : '가족에게 알려 줄 코드'}
          text={role === 'patient_phone' ? `${name} 폰에서 이 링크를 눌러요` : `${name}의 기록을 같이 봐요`}
          onRenew={(c) => setInv({ ...inv, ...c })}
        />
      </Screen>
    )

  return (
    <Screen
      id="X3i"
      title="가족 초대"
      onBack={props.onBack}
      footer={
        <Next
          label={
            role === 'guardian_phone' && !rel
              ? '초대 만들기 · 관계를 고르면 켜져요'
              : role === 'guardian_phone' && !agree
                ? '초대 만들기 · ④에 동의하면 켜져요'
                : '초대 만들기'
          }
          disabled={role === 'guardian_phone' && (!rel || !agree)}
          onClick={make}
        />
      }
    >
      <Question q={`${name}의 기록을 누구와 볼까요?`} />
      <Choice
        on={role === 'guardian_phone'}
        title="가족 폰"
        sub="엄마·아빠·형제 등 · 기록을 같이 봐요"
        onClick={() => setRole('guardian_phone')}
      />
      {canPhone && (
        <Choice
          on={role === 'patient_phone'}
          title={`${name} 폰`}
          sub={
            person?.phone_kind === 'child'
              ? `${name} 폰이 이 기록과 연결돼요 · 큰 버튼으로 답해요`
              : `${name} 폰이 이 기록과 연결돼요 · 대화와 기록이 그대로 연결돼요`
          }
          onClick={() => setRole('patient_phone')}
        />
      )}
      {role === 'guardian_phone' && (
        <>
          <p className="label">{josa(name, '와')}의 관계</p>
          <Chips
            options={['엄마', '아빠', '배우자', '형제', '자녀', '기타'].map((v) => ({ value: v, label: v }))}
            value={rel}
            onChange={setRel}
          />
          <ShareConsent
            who={rel && rel !== '기타' ? rel : '가족'}
            perm={perm}
            on={agree}
            onToggle={() => setAgree((v) => !v)}
          />
          {pause.stopped && pause.mine && (
            <p className="notice" data-testid="X3i-revive">
              {pause.withdrawn ? '거둔' : '아직 안 한'} 동의({pausedNames(pause.kinds)})가 있어요 · ④에 체크하면 가족과
              기록을 나누려고 이 동의도 {pause.withdrawn ? '다시 ' : ''}해요(기록이 서버에 올라가요)
            </p>
          )}
        </>
      )}
      {error && <FailNote text={error} />}
    </Screen>
  )
}

/** 초대 QR(링크 주소)에서 토큰만 꺼낸다. 주소가 아니면 null */
export function tokenOf(text: string): string | null {
  const m = /\/i\/([^/?#\s]+)/.exec(text.trim())
  return m ? decodeURIComponent(m[1]) : null
}

/**
 * OG2 6자리 코드 · OGL 받은 링크로 잇기(보호자 폰 · 아이 폰 모두). 역할은 초대가 정한다.
 * B4 v4.3: 진행 2칸(연결 · 알림), 큰 질문 머리, 코드 칸 + QR 찍기, 동의 ③ 칸
 */
export function InviteAccept(props: {
  onBack: () => void
  /** relation: 초대에 담긴 관계(보호자 폰일 때, 설계 v4.1 R-03 — OGM의 처음 값) */
  onDone: (me: string, role: string, relation?: string, personName?: string) => void
  link?: string | null
  /** 정의 v4.2 1.1: 들어온 길이 받을 초대 역할(보호자 길 OG1 = guardian_phone). 없으면 누구 초대든('초대를 받았어요') */
  expect?: 'guardian_phone' | 'patient_phone'
}) {
  const fill = useFill()
  const app = useApp()
  const [link, setLink] = useState(props.link ?? null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // OGL: 받아들이기 전에 누가 불렀는지 · 관계 · 할 수 있는 일을 보여 준다(D-758-06). 못 읽으면 예전 글만
  const [pv, setPv] = useState<InvitePreview | null>(null)
  const { invites } = app
  useEffect(() => {
    setPv(null)
    if (!link) return
    let live = true
    invites
      .preview(link)
      .then((v) => live && setPv(v))
      .catch((e) => live && e instanceof InviteError && setError(e.message))
    return () => {
      live = false
    }
  }, [link, invites])
  async function go(linkToken = link) {
    setBusy(true)
    setError('')
    try {
      // 설계 v4.1 R-03: 보호자 이름은 이어진 뒤 OGM에서 받는다(서버는 그때까지 초대의 관계로 둔다)
      // 링크(구분자 family)는 역할을 초대가 정한다. 코드 · QR은 들어온 길의 역할만(expect)
      const out = await app.invites.accept(
        linkToken ? { link_token: linkToken } : { code, ...(props.expect ? { expect: props.expect } : {}) },
      )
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
      props.onDone(me, out.role, out.relation, out.person_name)
    } catch (e) {
      setError(e instanceof InviteError ? e.message : failMessage(e, '연결하지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      className="intro"
      title=""
      onBack={props.onBack}
      progress={[1, 2]}
      fill={link ? 100 : 66} /* B4 v4.9: OGL 받은 링크 100 · OG2 6자리 코드 66 */
      steps={['연결', '알림']}
      footer={
        <>
          <Next
            label={busy ? '연결하는 중…' : '연결하기'}
            disabled={(!link && code.length !== 6) || busy}
            why={!link && code.length !== 6 ? '6자리를 모두 넣어 주세요' : undefined}
            focus="code-input"
            onClick={() => go()}
          />
          {link && (
            <button className="link small" data-testid="OGC-use-code" onClick={() => setLink(null)}>
              초대 코드로 연결하기
            </button>
          )}
        </>
      }
    >
      {link ? (
        <>
          <Ask
            kicker="초대 링크로 열었어요"
            q={
              pv?.person_name
                ? `${pv.person_name} 님이 ${pv.role === 'patient_phone' ? '폰을 이어 달라고' : '보호자로'} 불렀어요`
                : '가족이 보낸 초대예요'
            }
            why={
              <>
                기록을 같이 보고 <LineIcon name="bell" />
                알림을 받아요
              </>
            }
          />
          {pv && pv.role === 'guardian_phone' && (
            <div className="group" data-testid="OGL-table">
              <div className="kv">
                <span>관계</span>
                <b>{pv.relation || '가족'}</b>
              </div>
              <div className="kv">
                <span>할 수 있는 일</span>
                <b>{pv.permission === 'view' ? '보기만' : '보기와 같이 기록'}</b>
              </div>
              <div className="kv">
                <span>알림</span>
                <b>많이 아플 때, 약을 안 먹었을 때</b>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <Ask
            kicker="연결 · 코드"
            q={<>6자리 코드를 넣어 주세요</>}
            why={fill('상대 폰 더보기 › 가족 초대에 보여요 · {code_minutes}분')}
          />
          <CodeInput
            value={code}
            onChange={(v) => {
              setCode(v)
              setError('')
            }}
            label="초대 코드"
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
