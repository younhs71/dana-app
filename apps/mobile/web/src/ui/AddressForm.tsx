import { useState } from 'react'
import { ro } from '../app/josa'
import { useApp } from '../app/context'
import type { AlertMode, PhoneRole } from '../data/addressInvites'
import { isEmail } from '../data/addressInvites'
import { InviteError } from '../data/invites'
import { failMessage } from '../data/people'
import { Field, Next, Sheet, TestScope } from './kit'
import { AGREE_FIRST, agreeToShare } from './ShareConsent'

/** 관계 칩에서 고른 말 → 부르는 말('기타'면 '가족(보호자)') */
export const callOf = (rel: string | null) => (rel && rel !== '기타' ? rel : '가족(보호자)')

/** F2 · OP11 · OF1 Google 주소 칸 */
export function AddressField(props: {
  who: string
  value: string
  onChange: (v: string) => void
  hint: string
  id: string
  autoFocus?: boolean
}) {
  return (
    <>
      <p className="label">{props.who}의 Google 주소</p>
      <Field
        id={props.id}
        data-testid={props.id}
        aria-label={`${props.who}의 Google 주소`}
        className={props.value ? 'filled' : undefined}
        autoFocus={props.autoFocus}
        type="email"
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="name@gmail.com"
        maxLength={254}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <p className="field-hint">{props.hint}</p>
    </>
  )
}

/** 초대하기 버튼이 꺼진 까닭 한 줄(셋 다 맞으면 undefined) */
export function whyOff(o: {
  rel?: string | null
  needRel: boolean
  email: string
  needAgree: boolean
  agree: boolean
}) {
  if (o.needRel && !o.rel?.trim()) return '관계를 골라 주세요'
  if (!o.email.trim()) return 'Google 주소를 적어 주세요'
  if (!isEmail(o.email)) return 'Google 주소를 다시 확인해 주세요'
  if (o.needAgree && !o.agree) return AGREE_FIRST
  return undefined
}

/**
 * 보내기 전 확인 창: '(주소)으로 초대할까요?' [초대] [고치기]. 잘못 적은 주소로 가는 것을 여기서 한 번 막는다.
 * [초대]를 누르면 기록 나누기 동의를 먼저 서버에 올리고(보호자를 부를 때) 초대를 만든다.
 */
export function ConfirmAddress(props: {
  id: string
  email: string
  person: string
  givenBy: string
  role: PhoneRole
  relation?: string
  alert?: AlertMode
  /** 초대 화면에서 다시 동의한 거둔 동의(D-1220-OVW-G4) */
  revive?: string[]
  onClose: () => void
  onSent: () => void
  /** 가입이 먼저일 때(FAM0012) */
  onNeedAccount?: () => void
}) {
  const app = useApp()
  const [err, setErr] = useState('')
  const email = props.email.trim()
  async function send() {
    setErr('')
    try {
      if (props.role === 'guardian_phone') {
        await agreeToShare(app, props.person, props.givenBy, props.revive)
        await app.store.sync().catch(() => false)
      }
      await app.invites.address.create({
        person_id: props.person,
        role: props.role,
        target_email: email,
        ...(props.relation ? { relation: props.relation } : {}),
        ...(props.alert ? { alert_mode: props.alert } : {}),
      })
      props.onSent()
    } catch (e) {
      if (e instanceof InviteError && e.code === 'FAM0012' && props.onNeedAccount) return props.onNeedAccount()
      setErr(e instanceof InviteError ? e.message : failMessage(e, '초대하지 못했어요. 다시 눌러 주세요'))
    }
  }
  return (
    <TestScope id={props.id}>
      <Sheet title={`${ro(email)} 초대할까요?`} className="account-sheet address-check" onClose={props.onClose}>
        {err && (
          <p className="notice" role="alert">
            {err}
          </p>
        )}
        <Next label="초대" testid="send" className="btn primary l" onClick={send} />
        <button className="btn" data-testid={`${props.id}-fix`} onClick={props.onClose}>
          고치기
        </button>
      </Sheet>
    </TestScope>
  )
}
