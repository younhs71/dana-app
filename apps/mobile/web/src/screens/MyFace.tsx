import { useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { hhmm } from '../app/time'
import { FACES, GuardianFace, myFace, type FaceId } from '../ui/faces'
import { Screen } from '../ui/kit'
import { nowDate } from '../app/clock'
import { callTo, josa } from '../app/josa'

/**
 * X7c 내 캐릭터(희성님 12/13 재결정 C-1 · 와이어프레임 B4 v4.5 X7c). 더보기 › 내 정보 › 내 캐릭터.
 * 6종 중 하나를 고르면 아래 미리보기가 바뀌고, '이걸로 할게요' → 내가 챙기는 모든 관계 줄(care_link.face)에 같은 얼굴 → X7.
 * 그림은 디자인 확정 전 자리표시. '엄마가 대신' 적은 기록 옆(F3)과 아이 폰에서 같은 얼굴로 보인다.
 */
export function MyFace(props: { onBack: () => void }) {
  const app = useApp()
  const links = useRows('care_link', app.me ? { guardian_id: app.me } : null).filter(
    (l) => l.person_id !== app.me && !l.deleted_at,
  )
  const allLinks = useRows('care_link', {})
  const [pick, setPick] = useState<FaceId | null>(null)
  const [busy, setBusy] = useState(false)
  const face = pick ?? myFace(allLinks, app.me)
  const kid = links[0] ? nameOf(app.persons, String(links[0].person_id)) : ''
  const call = String(links[0]?.guardian_name ?? '') || nameOf(app.everybody, app.me) || '엄마'
  async function save() {
    setBusy(true)
    try {
      for (const l of links) if (l.face !== face) await app.store.write('care_link', { id: l.id, face })
      app.bump()
      props.onBack()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      id="X7c"
      title="내 캐릭터"
      onBack={props.onBack}
      footer={
        <button className="btn l primary" data-testid="X7c-save" disabled={busy} onClick={() => void save()}>
          이걸로 할게요
        </button>
      }
    >
      <p className="q">
        가족 대화에서
        <br />
        나를 어떻게 보여 줄까요?
      </p>
      <p className="sub">
        &lsquo;{josa(call, '가')} 대신&rsquo; 적은 기록 옆에 이 얼굴이 붙어요.{kid ? ` ${kid} 폰에서도 같아요.` : ''}
      </p>
      <div className="x7c-grid" role="radiogroup" aria-label="내 캐릭터">
        {FACES.map((f) => (
          <button
            key={f.id}
            className={f.id === face ? 'x7c-pick on' : 'x7c-pick'}
            role="radio"
            aria-checked={f.id === face}
            data-testid={`X7c-${f.id}`}
            onClick={() => setPick(f.id)}
          >
            <GuardianFace face={f.id} size="lg" />
            <b>{f.label}</b>
          </button>
        ))}
      </div>
      <div className="card x7c-preview" data-testid="X7c-preview">
        <GuardianFace face={face} size="md" />
        <div className="grow">
          <b>{call}</b> · {hhmm(nowDate().toISOString())}
          <br />
          응원 · 잘했어{kid ? ` ${callTo(kid)}` : ''}!
        </div>
      </div>
      <p className="sub">여남이는 앱 친구라 고를 수 없어요</p>
    </Screen>
  )
}
