import type { RoomView } from '../../data/community/room'
import { lightLine } from './Lights'

/** 오늘의 질문과 불빛 한 줄(APP-CMG2a). 질문이 없거나 줄을 숨기면 그만큼 없다 */
export function DailyCard(props: {
  question: RoomView['question']
  light: RoomView['light']
  canWrite: boolean
  onAnswer: () => void
  onLight: () => void
}) {
  const { question, light } = props
  return (
    <>
      {question && (
        <section className="cm-question" data-testid="CMG2a-question">
          <div className="cm-grow">
            <small className="cm-picked">오늘의 질문</small>
            <b>{question.text}</b>
            <small>{question.answers ? `${question.answers}명이 답했어요` : '첫 답을 기다려요'}</small>
          </div>
          {props.canWrite && (
            <button className="cm-pill" data-testid="CMG2a-answer" onClick={props.onAnswer}>
              답하기
            </button>
          )}
        </section>
      )}
      {light && !light.mine && (
        <button className="cm-light-line" data-testid="CMG2a-light" onClick={props.onLight}>
          {lightLine(light)}
        </button>
      )}
    </>
  )
}
