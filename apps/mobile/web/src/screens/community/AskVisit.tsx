import { useState } from 'react'
import { nowDate } from '../../app/clock'
import { useApp } from '../../app/context'
import { SHEET_QUESTION } from '../../data/sheetItems'
import { newId } from '../../data/store'
import { CmHead } from '../../ui/community/parts'
import { Chips, Screen, useFocusWhen } from '../../ui/kit'
import { PickFoot } from './ConditionPick'

const BODY_MAX = 200 // X9q와 같다

/**
 * 진료 때 물어보기(APP-CMG4q). 본 말(seen)은 참고로만 보이고, 내가 고쳐 쓴 물음만 '의사에게 물어볼 것'에 담긴다.
 * 모임 서버에는 아무것도 보내지 않는다. 가족 메모(FM3)에서도 연다.
 */
export function AskVisit(props: {
  seen: string
  /** 본 말 위에 적는 곳 이름. 없으면 모임 */
  from?: string
  /** 정해진 환자(가족 메모). 없으면 고른다 */
  person?: string
  onBack: () => void
  done: () => void
}) {
  const app = useApp()
  const [who, setWho] = useState<string | null>(
    props.person ?? (app.persons.length === 1 ? String(app.persons[0].id) : null),
  )
  const [body, setBody] = useState('')
  useFocusWhen('cm-ask-body', who !== null && !body)
  const lack = !who ? '누구의 진료인지 골라 주세요' : !body.trim() ? '물어볼 것을 적어 주세요' : ''
  return (
    <Screen
      id="CMG4q"
      head={<CmHead title="진료 때 물어보기" sub="의사에게 물어볼 것에 담아요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="물어볼 것에 담기"
          missing={Boolean(lack)}
          why={lack}
          focus={who ? 'cm-ask-body' : 'cm-ask-who'}
          onClick={async () => {
            await app.store.write(SHEET_QUESTION, {
              id: newId(),
              person_id: who,
              body: body.trim(),
              added_at: nowDate().toISOString(),
            })
            app.bump()
            props.done()
          }}
        />
      }
    >
      <div className="cm-seen">
        <small>{props.from ?? '모임에서 본 말'}</small>
        {props.seen}
      </div>
      {!props.person && app.persons.length > 1 && (
        <>
          <h2 className="cm-sub-head">누구의 진료인가요?</h2>
          <Chips
            id="cm-ask-who"
            className="cm-chips roomy"
            options={app.persons.map((p) => ({ value: String(p.id), label: String(p.name ?? '') }))}
            value={who}
            onChange={setWho}
          />
        </>
      )}
      <h2 className="cm-sub-head">이렇게 물어볼까요?</h2>
      <textarea
        id="cm-ask-body"
        className="cm-text cm-textarea"
        aria-label="의사에게 물어볼 것"
        data-testid="CMG4q-body"
        rows={3}
        maxLength={BODY_MAX}
        placeholder="약 먹는 때를 바꿔도 되나요?"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <p className="cm-plain">
        내 말로 고쳐 주세요 · 쓴 사람 이름은 담지 않아요
        <br />
        진료 한 장에 함께 나와요
      </p>
    </Screen>
  )
}
