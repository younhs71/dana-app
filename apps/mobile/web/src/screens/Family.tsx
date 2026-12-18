import { setFor } from '../app/personKeys'
import { FailNote } from './Help'
import { useState } from 'react'
import { nameOf, useApp } from '../app/context'
import { InviteError, type Invite } from '../data/invites'
import { Chips, Choice, Field, Next, Question, Screen, useTestId } from '../ui/kit'
import { Ask, CodeInput, ScanButton, Tick } from '../ui/intro'
import { InviteCode } from '../ui/InviteCode'
import { failMessage } from '../data/people'
import { ShareConsent } from '../ui/ShareConsent'

/**
 * F2 · OP11 · OF1 가족 초대: 역할을 담은 초대(보호자 폰 / 아이·환자 폰). 코드와 링크는 이 화면에서만 보인다.
 */
export function FamilyInvite(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.persons.find((p) => p.id === app.person)
  const name = nameOf(app.persons, app.person)
  // 설계 v4.0 1.1 ④: 보호자만 가입해 만든 가상 환자(폰 없음)에도 본인 폰을 이을 수 있다(같은 사람 · 같은 방)
  const canPhone = person && person.id !== app.me
  const [role, setRole] = useState<'guardian_phone' | 'patient_phone'>('guardian_phone')
  // 설계 v4.0 2.1: 보호자 처음 값은 '대신 적기 켬'(같이 기록)
  const [perm, setPerm] = useState<'view' | 'manage'>('manage')
  const [inv, setInv] = useState<Invite | null>(null)
  const [error, setError] = useState('')
  const [agree, setAgree] = useState(false) // I-024 ④

  async function make() {
    setError('')
    try {
      if (role === 'guardian_phone') {
        // I-024 ④: 보호자 폰 초대를 만들 때마다 따로 받아 서버에 먼저 올린다
        await app.people.consent(app.person!, app.me!, ['share_guardian'], true)
        await app.store.sync().catch(() => false)
      }
      setInv(await app.invites.create(app.person!, role, role === 'guardian_phone' ? perm : undefined))
    } catch (e) {
      setError(failMessage(e, '초대를 만들지 못했어요'))
    }
  }
  if (inv)
    return (
      <Screen id="X3i" title="가족 초대" onBack={props.onBack}>
        <Question q="이 코드를 받은 폰에 넣어요" why="받은 폰의 '6자리 코드로 이을게요'에 넣거나, QR을 찍어요." />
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
      footer={<Next label="초대 만들기" disabled={role === 'guardian_phone' && !agree} onClick={make} />}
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
              ? `${name} 폰이 이 기록과 이어져요 · 큰 버튼으로 답해요`
              : `${name} 폰이 이 기록과 이어져요 · 대화와 기록이 그대로 이어져요`
          }
          onClick={() => setRole('patient_phone')}
        />
      )}
      {role === 'guardian_phone' && (
        <>
          <p className="sub">할 수 있는 일</p>
          <Chips
            options={[
              { value: 'view', label: '보기만' },
              { value: 'manage', label: '같이 기록' },
            ]}
            value={perm}
            onChange={setPerm}
          />
          <p className="sub">'같이 기록'은 대신 답하고 약·아픈 곳 목록도 고쳐요</p>
          <ShareConsent who="가족" perm={perm} on={agree} onToggle={() => setAgree((v) => !v)} />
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
  onDone: (me: string, role: string) => void
  needName: boolean
  link?: string | null
}) {
  const app = useApp()
  const [link, setLink] = useState(props.link ?? null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [asGuardian, setAsGuardian] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nameId = useTestId('name')
  async function go(linkToken = link) {
    setBusy(true)
    setError('')
    try {
      const me0 = name.trim() ? { display_name: name.trim() } : undefined
      const out = await app.invites.accept(linkToken ? { link_token: linkToken, me: me0 } : { code, me: me0 })
      // D-054: 이어진 뒤 받아 오기가 늦어도 화면을 붙잡지 않는다(8초 넘으면 다음으로, 받기는 뒤에서 이어짐)
      // R7 K1 부르는 말: 8초 넘게 받으면 먼저 다음 화면으로 가지만, 받기가 끝나면 다시 그리게(bump) — K1이 '가족'에 머물지 않게
      const got = app.store
        .sync()
        .catch(() => false)
        .finally(() => app.bump())
      await Promise.race([got, new Promise((r) => setTimeout(r, 8000))])
      const me = (out as { me?: string }).me ?? out.person_id
      // I-047: 아이 폰은 받기가 끝나기 전에도 K1에서 보호자 부르는 말을 쓰게(폰에만)
      if (out.guardian_name) setFor('dana.guardianName', me, out.guardian_name)
      app.setMe(me)
      app.setPerson(out.person_id)
      app.bump()
      props.onDone(me, out.role)
    } catch (e) {
      setError(e instanceof InviteError ? e.message : failMessage(e, '연결하지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }
  const nameBlocks = Boolean(name.trim()) && !asGuardian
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
            label={busy ? '잇는 중…' : link ? '받아들이고 연결하기' : '연결하기'}
            disabled={(!link && code.length !== 6) || busy || nameBlocks}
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
        <Ask
          kicker="초대 링크로 열었어요"
          q="가족이 보낸 초대예요"
          why="받아들이면 같은 기록을 보고, 많이 아플 때나 약 기록이 없을 때 알림을 받아요."
        />
      ) : (
        <>
          <Ask
            kicker="연결 · 코드"
            q={<>6자리 코드를 넣어 주세요</>}
            why="상대 폰의 더보기 › 가족 › 초대에 보여요. 10분 동안 쓸 수 있어요."
          />
          <CodeInput value={code} onChange={setCode} label="초대 코드" />
          <ScanButton
            onText={(text) => {
              const t = tokenOf(text)
              if (!t) return setError('다나 초대 QR이 아니에요. 코드를 넣어 주세요')
              setLink(t)
            }}
            onError={setError}
          />
        </>
      )}
      {props.needName && (
        <>
          <label className="label" htmlFor="accept-name">
            부르는 말 <small>· 보호자 폰만 · 아이 폰이면 비워 두세요</small>
          </label>
          <Field
            id="accept-name"
            placeholder="예: 엄마"
            aria-label="부르는 말"
            data-testid={nameId}
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
          />
          {name.trim() && (
            // OG2 동의 ③: 보호자 폰으로 들어올 때만(아이 폰은 이름을 비우므로 묻지 않음)
            <>
              <button
                className={asGuardian ? 'agree-card on' : 'agree-card'}
                data-testid="OGC-guardian"
                aria-pressed={asGuardian}
                onClick={() => setAsGuardian((v) => !v)}
              >
                <Tick on={asGuardian} />이 폰을 보호자 폰으로 새로 시작해요
              </button>
              <p className="field-hint">확인 ③ 이 폰에 있던 약·아픈 곳 기록 대신, 이어진 분의 기록을 받아 보여 줘요.</p>
              {!asGuardian && (
                <p className="field-hint" data-testid="OGC-guardian-hint">
                  보호자 폰이면 위 칸을 눌러 주세요 · 아이 폰이면 부르는 말을 비워 두세요
                </p>
              )}
            </>
          )}
        </>
      )}
      {busy && (
        <p className="field-hint" data-testid="OGC-busy">
          가족과 잇는 중이에요 · 길어지면 잠시 뒤 안내가 나와요
        </p>
      )}
      {error && <FailNote text={error} />}
    </Screen>
  )
}
