import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { nowDate } from '../app/clock'
import { inviteUrl, type Invite } from '../data/invites'
import { failMessage } from '../data/people'
import { shareText } from '../data/shareText'
import { QrBox } from './intro'
import { useTestId } from './kit'
import { useFill } from '../data/settings'

/**
 * 초대 코드 보이기(OP11q · OF1): 코드 {code_minutes}분 · 링크 {invite_days}일 한 번(설정값, 기본 10분 · 7일). 링크 보내기 · QR 보여 주기.
 * 희성님 12/12 23:14: 코드가 지난 뒤에만 '새 코드 받기'(같은 초대에 새 코드 10분, 링크는 그대로)
 */
export function InviteCode(props: {
  inv: Invite
  who: string
  text: string
  qrFirst?: boolean
  onRenew: (c: Pick<Invite, 'code' | 'code_expires_at'>) => void
}) {
  const fill = useFill()
  const app = useApp()
  const [qr, setQr] = useState(Boolean(props.qrFirst))
  const [err, setErr] = useState('')
  const [now, setNow] = useState(() => nowDate().getTime())
  useEffect(() => {
    const t = setInterval(() => setNow(nowDate().getTime()), 15000)
    return () => clearInterval(t)
  }, [])
  const expired = Date.parse(props.inv.code_expires_at) <= now
  const renewId = useTestId('renew')
  const url = inviteUrl(props.inv.link_token)
  return (
    <>
      {qr ? (
        <>
          <p className="label">{props.who}</p>
          <QrBox text={url} />
          <p className="center-note">{fill('링크는 {invite_days}일 동안 한 번 쓸 수 있어요')}</p>
        </>
      ) : (
        <div className="code-card">
          <p className="label">{props.who}</p>
          <p className="code-plain" aria-label={`초대 코드 ${props.inv.code.split('').join(' ')}`}>
            {props.inv.code.slice(0, 3)} {props.inv.code.slice(3)}
          </p>
          <p className="center-note">
            {expired
              ? fill('코드 {code_minutes}분이 지났어요 · 링크는 {invite_days}일 동안 한 번 쓸 수 있어요')
              : fill('코드는 {code_minutes}분 · 링크는 {invite_days}일 동안 한 번 쓸 수 있어요')}
          </p>
        </div>
      )}
      {expired && (
        <button
          className="link small"
          data-testid={renewId}
          onClick={async () => {
            setErr('')
            try {
              props.onRenew(await app.invites.renewCode(props.inv.invite_id))
              setNow(nowDate().getTime())
            } catch (e) {
              setErr(failMessage(e, '새 코드를 받지 못했어요. 다시 눌러 주세요'))
            }
          }}
        >
          새 코드 받기
        </button>
      )}
      <div className="btn-row">
        <button
          className="btn"
          onClick={async () => {
            setErr('')
            const r = await shareText(`${props.text}\n${url}`)
            if (r === 'copied') setErr('링크를 복사했어요. 보낼 곳에 붙여 넣어 주세요')
            else if (r === 'failed') setErr('링크를 보내지 못했어요. QR을 보여 주거나 코드를 알려 주세요')
          }}
        >
          링크 보내기
        </button>
        <button className="btn" aria-pressed={qr} onClick={() => setQr((v) => !v)}>
          {qr ? '코드 보기' : 'QR 보여 주기'}
        </button>
      </div>
      {err && <p className="notice">{err}</p>}
    </>
  )
}
