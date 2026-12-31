import { useEffect, useState } from 'react'
import { localDay } from '../../app/time'
import { errorText } from '../../data/community/api'
import { LIVED, type LivedCode } from '../../data/community/groups'
import { answerAsk, loadAsk, skipAsk, stopAsks, type LivedAsk } from '../../data/community/push'
import { newId } from '../../data/store'
import { CmHead, NoticeCard } from '../../ui/community/parts'
import { Screen, useFocusWhen } from '../../ui/kit'
import { PickFoot } from './ConditionPick'
import { dayWords } from './Flow'
import type { CmNav } from './pages'

const TEXT_MAX = 500

/** 먼저 겪은 분께 묻기(APP-CMG5, 2단계부터). 몇 명에게 갔는지는 서버도 알려 주지 않는다 */
export function LivedScreen(props: { onBack: () => void; send: (code: LivedCode, text: string) => Promise<void> }) {
  const [code, setCode] = useState<LivedCode | null>(null)
  const [text, setText] = useState('')
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  useFocusWhen('cm-lived-text', code !== null && !text)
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

/** 부탁을 받은 사람(APP-CMG5a). 답은 그 방에 답글로 올라가 모두가 본다. 넘어가도 물은 사람에게 알리지 않는다 */
export function LivedAnswer(props: CmNav & { id: string }) {
  const { id } = props
  const [ask, setAsk] = useState<LivedAsk | null>(null)
  const [text, setText] = useState('')
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  // 보내기가 끊겨 다시 눌러도 답은 하나
  const [message] = useState(newId)
  useEffect(() => {
    let live = true
    loadAsk(id).then(
      (got) => live && setAsk(got),
      (e: unknown) => live && setWhy(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [id])
  async function run(work: () => Promise<unknown>, then: () => void) {
    if (busy) return
    setBusy(true)
    try {
      await work()
      then()
    } catch (e) {
      setWhy(errorText(e))
      setBusy(false)
    }
  }
  const said = text.trim()
  return (
    <Screen
      id="CMG5a"
      head={<CmHead title="답을 기다려요" sub="겪어 본 일로 적어 두신 이야기예요" onBack={props.onBack} />}
      bottom={
        ask && (
          <PickFoot
            label="답 보내기"
            missing={!said}
            why="겪은 이야기를 적어 주세요"
            focus="cm-answer"
            onClick={() =>
              void run(
                () => answerAsk(id, message, said),
                () => props.swap({ at: 'room', id: ask.group.id }),
              )
            }
          />
        )
      }
    >
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {ask && (
        <>
          <section className="cm-card tight">
            <p className="cm-tags">{FACING[ask.code]}</p>
            <h2 className="cm-ask">{ask.text}</h2>
            <p className="cm-plain">
              {ask.group.name} · {dayWords(localDay(ask.at))}
            </p>
          </section>
          <textarea
            id="cm-answer"
            autoFocus={!text}
            className="cm-text cm-textarea"
            aria-label="내 답"
            data-testid="CMG5a-text"
            rows={5}
            maxLength={TEXT_MAX}
            placeholder="겪은 만큼만 적어 주세요"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="cm-plain">
            약과 치료를 바꾸라는 말은 적지 않아요
            <br />
            이런 부탁은 {ask.gap_days === 7 ? '한 주에' : `${ask.gap_days}일에`} 한 번만 와요
          </p>
          <button
            className="cm-link"
            data-testid="CMG5a-skip"
            onClick={() => void run(() => skipAsk(id), props.onBack)}
          >
            이번에는 넘어가기
          </button>
          <button className="cm-link" data-testid="CMG5a-stop" onClick={() => void run(stopAsks, props.onBack)}>
            부탁 그만 받기
          </button>
        </>
      )}
    </Screen>
  )
}
const FACING: Record<LivedCode, string> = {
  admit: '첫 입원을 앞둔 분',
  switch: '치료를 바꾸는 때를 앞둔 분',
  back: '학교나 직장으로 돌아가는 분',
  special: '산정특례 신청을 앞둔 분',
}
