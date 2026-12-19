import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { failMessage } from '../data/people'
import { TransferError, type TransferTicket } from '../data/transfers'
import { Ask, CodeInput, QrBox, ScanButton } from '../ui/intro'
import { Next, Screen, TestScope } from '../ui/kit'

/**
 * 새 폰으로 옮기기(B2 · 화면명세 v4.5 O03a · X7t, 아키텍처 v4.1 /v1/transfers).
 * 번호 · QR은 24시간 · 한 번, 새 번호를 받으면 앞 번호는 못 쓴다. 번호를 5번 틀리면 10분 잠금.
 * 옮기면 기록 · 약 · 가족 연결이 새 폰으로 오고, 예전 폰은 로그아웃(DEV0003 → O00r).
 */

/** O03a 새 폰: 예전 폰의 번호나 QR을 넣는다 */
export function MoveIn(props: { onBack: () => void; noOld: () => void; onDone: () => void }) {
  const app = useApp()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function claim(input: { qr?: string; code?: string }) {
    setBusy(true)
    setErr('')
    try {
      const out = await app.transfers.claim(input)
      await app.store.sync().catch(() => false)
      app.setMe(out.person_id)
      app.setPerson(out.person_id)
      app.bump()
      props.onDone()
    } catch (e) {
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
            disabled={code.length !== 6 || busy}
            why={code.length === 6 ? undefined : '6자리를 모두 넣어 주세요'}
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
        why="예전 폰의 더보기 › 내 정보 › 새 폰으로 옮기기에 보여요. 24시간 동안 한 번 쓸 수 있어요."
      />
      <CodeInput value={code} onChange={setCode} label="옮기기 번호" />
      <ScanButton onText={(text) => claim({ qr: text })} onError={setErr} />
      <p className="notice-box">옮기면 기록 · 약 · 가족 연결이 이 폰으로 와요. 예전 폰은 로그아웃돼요.</p>
      {err && <p className="notice">{err}</p>}
    </Screen>
  )
}

/** X7t 예전 폰: 옮기기 QR과 번호를 보여 준다(들어오면 바로 하나 받음) */
export function MoveOut(props: { onBack: () => void }) {
  const app = useApp()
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
          새 폰에서 다나를 열고 <b>이미 쓰고 있어요 · 새 폰으로 옮겨요</b>를 눌러 이 QR을 찍거나 번호를 넣어요.
        </p>
        {t && (
          <>
            <QrBox text={t.qr} />
            <div>
              <p className="center-note">옮기기 번호</p>
              <p className="code-plain" aria-label={`옮기기 번호 ${t.code.split('').join(' ')}`}>
                {t.code.slice(0, 3)} {t.code.slice(3)}
              </p>
              <p className="center-note">24시간 동안 한 번 쓸 수 있어요</p>
            </div>
          </>
        )}
        <p className="notice-box">옮기면 이 폰은 로그아웃돼요. 약 알람도 새 폰에서 울려요.</p>
        {err && <p className="notice">{err}</p>}
      </Screen>
    </TestScope>
  )
}
