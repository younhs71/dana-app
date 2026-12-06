import { setFor } from '../app/personKeys'
import { FailNote } from './Help'
import { useState } from 'react'
import { nameOf, useApp } from '../app/context'
import { sayTime } from '../app/time'
import { inviteUrl, InviteError, type Invite } from '../data/invites'
import { Check, Chips, Choice, Next, Question, Screen, useTestId } from '../ui/kit'
import { failMessage } from '../data/people'
import { ShareConsent } from '../ui/ShareConsent'

/**
 * F2 · OP11 · OF1 가족 초대: 역할을 담은 초대(보호자 폰 / 아이·환자 폰). 코드와 링크는 이 화면에서만 보인다.
 */
export function FamilyInvite(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.persons.find((p) => p.id === app.person)
  const name = nameOf(app.persons, app.person)
  const canPhone = person && person.id !== app.me && person.phone_kind !== 'none'
  const [role, setRole] = useState<'guardian_phone' | 'patient_phone'>('guardian_phone')
  const [perm, setPerm] = useState<'view' | 'manage'>('view')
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
  async function share() {
    if (!inv) return
    const text = role === 'patient_phone' ? `${name} 폰에서 이 링크를 눌러요` : `${name}의 기록을 같이 봐요`
    await navigator.share?.({ title: '다나 초대', text, url: inviteUrl(inv.link_token) }).catch(() => undefined)
  }

  if (inv)
    return (
      <Screen id="X3i" title="가족 초대" onBack={props.onBack}>
        <Question q="이 코드를 받은 폰에 넣어요" why="초대 코드로 연결하기 › 6자리. 10분 동안 쓸 수 있어요." />
        <p className="big-time" style={{ textAlign: 'center', letterSpacing: 4 }} aria-label="초대 코드">
          {inv.code.slice(0, 3)} {inv.code.slice(3)}
        </p>
        <p className="sub" style={{ textAlign: 'center' }}>
          {sayTime(inv.code_expires_at)}까지 · 10분 동안
        </p>
        <button className="btn primary" onClick={share}>
          링크 보내기
        </button>
        <p className="sub">링크는 7일 동안 한 번 쓸 수 있어요</p>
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
          sub={`${name} 폰이 이 기록과 이어져요 · 큰 버튼으로 답해요`}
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

/** OG2 6자리 코드로 잇기(보호자 폰 · 아이 폰 모두). 역할은 초대가 정한다 */
export function InviteAccept(props: {
  onBack: () => void
  onDone: (me: string, role: string) => void
  needName: boolean
  link?: string | null
}) {
  const app = useApp()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [asGuardian, setAsGuardian] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const codeId = useTestId('code')
  const nameId = useTestId('name')
  async function go() {
    setBusy(true)
    setError('')
    try {
      const me0 = name.trim() ? { display_name: name.trim() } : undefined
      const out = await app.invites.accept(props.link ? { link_token: props.link, me: me0 } : { code, me: me0 })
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
  return (
    <Screen
      title="연결"
      onBack={props.onBack}
      footer={
        <Next
          label={busy ? '잇는 중…' : '연결하기'}
          disabled={(!props.link && code.length !== 6) || busy || (Boolean(name.trim()) && !asGuardian)}
          onClick={go}
        />
      }
    >
      {props.link ? (
        <Question q="가족이 보낸 초대로 열었어요" why="연결하기를 누르면 가족과 이어져요." />
      ) : (
        <>
          <Question
            q="6자리 코드를 넣어 주세요"
            why="가족 폰의 더보기 › 가족 › 초대에 보여요. 10분 동안 쓸 수 있어요."
          />
          <input
            className="field"
            inputMode="numeric"
            aria-label="초대 코드"
            data-testid={codeId}
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            style={{ fontSize: 32, letterSpacing: 8, textAlign: 'center' }}
          />
        </>
      )}
      {props.needName && (
        <>
          <label className="sub" htmlFor="accept-name">
            부르는 말(보호자 폰만) · 아이 폰이면 비워 두세요
          </label>
          <input
            id="accept-name"
            className="field"
            placeholder="예: 엄마"
            aria-label="부르는 말"
            data-testid={nameId}
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
          />
          {name.trim() && (
            // OG2 동의 ③: 보호자 폰으로 들어올 때만(아이 폰은 이름을 비우므로 묻지 않음)
            // D-054(R4): 누를 칸인 줄 알게 동의처럼 체크 칸 모양 + 안 눌렀으면 한 줄 안내
            <>
              <button
                className={asGuardian ? 'agree all on' : 'agree all'}
                data-testid="OGC-guardian"
                aria-pressed={asGuardian}
                onClick={() => setAsGuardian((v) => !v)}
              >
                <Check on={asGuardian} />이 폰을 보호자 폰으로 새로 시작해요
              </button>
              {!asGuardian && (
                <p className="sub" data-testid="OGC-guardian-hint">
                  보호자 폰이면 위 칸을 눌러 주세요 · 아이 폰이면 부르는 말을 비워 두세요
                </p>
              )}
            </>
          )}
        </>
      )}
      {busy && (
        <p className="sub" data-testid="OGC-busy">
          가족과 잇는 중이에요 · 길어지면 잠시 뒤 안내가 나와요
        </p>
      )}
      {error && <FailNote text={error} />}
    </Screen>
  )
}
