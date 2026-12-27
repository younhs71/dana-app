import { useState } from 'react'
import { accountMessage } from './Account'
import { dayTime } from '../app/time'
import type { FoundRecord } from '../data/account'
import { Ask } from '../ui/intro'
import { Next, Screen } from '../ui/kit'

/** 예전 기록 카드(O03r · O03r2g): 이름 · 약 · 가족 수, 마지막으로 쓴 폰과 때. 서버가 모르는 것은 뺀다 */
export function OldRecord(props: { rec: FoundRecord }) {
  const { rec } = props
  const phone = rec.last_phone ?? rec.old_phone
  const what = [
    rec.name,
    rec.med_count === undefined ? '' : `약 ${rec.med_count}개`,
    rec.family_count ? `가족 ${rec.family_count}명` : '',
  ].filter(Boolean)
  const seen = phone?.last_seen_at ?? rec.last_saved_at
  const last = [phone?.name, seen ? dayTime(seen) : ''].filter(Boolean)
  return (
    <div className="group old-record" data-testid="old-record">
      <p>
        <b>예전 기록</b>
        <span data-testid="old-record-what">{what.join(' · ')}</span>
      </p>
      {last.length > 0 && (
        <p>
          <b>{phone ? '마지막으로 쓴 폰' : '마지막 저장'}</b>
          <span data-testid="old-record-last">{last.join(' · ')}</span>
        </p>
      )}
    </div>
  )
}

/**
 * O03r2 · O03r2g 이어 쓰기 전 안내(명세 v4.106). [확인했어요, 이어 쓰기]를 눌러야 처음으로 서버에 이어 달라고 한다.
 * card: 로그인해서 온 사람(O03r2g)에게는 찾은 기록을 안내 위에 함께 보인다.
 */
export function MoveNotice(props: {
  rec: FoundRecord
  card?: boolean
  onKeep: () => Promise<void>
  onCancel: () => void
}) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Screen
      className="intro"
      title=""
      footer={
        <>
          <Next
            label="확인했어요, 이어 쓰기"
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
          <button className="link" data-testid="O03r2-cancel" disabled={busy} onClick={props.onCancel}>
            이전으로 돌아가기
          </button>
        </>
      }
    >
      <Ask q="이어 쓰기 전에 확인해 주세요" />
      {props.card && <OldRecord rec={props.rec} />}
      <ul className="group care-list">
        <li>
          <b>이전 폰의 정보는 모두 삭제돼요</b>
        </li>
        <li>약 알림은 이 폰에서만 울려요</li>
        <li>이전 폰에만 있던 기록은 이전 폰이 인터넷에 연결돼야 넘어와요</li>
        <li>사진과 동영상은 이전 폰에서 따로 보내야 해요</li>
      </ul>
      <p className="notice-box">옮기기를 마친 뒤 이전 폰을 인터넷에 한 번 연결하고, 다나 앱을 삭제해 주세요.</p>
      {err && (
        <p className="notice" role="alert">
          {err}
        </p>
      )}
    </Screen>
  )
}
