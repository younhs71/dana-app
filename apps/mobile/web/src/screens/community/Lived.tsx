import { useState } from 'react'
import { errorText } from '../../data/community/api'
import { LIVED, type LivedCode } from '../../data/community/groups'
import { CmHead, NoticeCard } from '../../ui/community/parts'
import { Screen } from '../../ui/kit'
import { PickFoot } from './ConditionPick'

const TEXT_MAX = 500

/** 먼저 겪은 분께 묻기(APP-CMG5, 2단계부터). 몇 명에게 갔는지는 서버도 알려 주지 않는다 */
export function LivedScreen(props: { onBack: () => void; send: (code: LivedCode, text: string) => Promise<void> }) {
  const [code, setCode] = useState<LivedCode | null>(null)
  const [text, setText] = useState('')
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const lack = !code ? '앞둔 일을 하나 골라 주세요' : !text.trim() ? '궁금한 것을 적어 주세요' : ''
  return (
    <Screen
      id="CMG5"
      head={<CmHead title="먼저 겪은 분께 묻기" sub="같은 일을 겪은 사람에게 부탁해요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="방에 올리기"
          missing={Boolean(lack)}
          why={lack}
          focus={code ? 'cm-lived-text' : 'cm-lived'}
          onClick={async () => {
            if (busy) return
            setBusy(true)
            try {
              await props.send(code!, text.trim())
              props.onBack()
            } catch (e) {
              setWhy(errorText(e))
            } finally {
              setBusy(false)
            }
          }}
        />
      }
    >
      {why && <NoticeCard alert>{why}</NoticeCard>}
      <h2 className="cm-sub-head">무엇을 앞두고 있나요?</h2>
      <div id="cm-lived" className="cm-radios" role="radiogroup" aria-label="무엇을 앞두고 있나요?" tabIndex={-1}>
        {LIVED.map(([id, label]) => (
          <button
            key={id}
            className="cm-radio-card"
            role="radio"
            aria-checked={code === id}
            data-testid={`CMG5-pick-${id}`}
            onClick={() => setCode(id)}
          >
            <span className="cm-radio" />
            {label}
          </button>
        ))}
      </div>
      <h2 className="cm-sub-head">궁금한 것</h2>
      <textarea
        id="cm-lived-text"
        className="cm-text cm-textarea"
        aria-label="궁금한 것"
        data-testid="CMG5-text"
        rows={3}
        maxLength={TEXT_MAX}
        placeholder="무엇을 챙겨 가면 좋을까요?"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <p className="cm-plain">
        방에 질문으로 올라가고, 겪어 봤다고 적은 분들께 알려요
        <br />
        누구에게 갔는지는 보이지 않아요
      </p>
    </Screen>
  )
}
