import type { RoomView } from '../../data/community/room'
import { CmHead, FootButtons } from '../../ui/community/parts'
import { Screen } from '../../ui/kit'

type Light = NonNullable<RoomView['light']>
/** 사람이 아주 많아도 줄이 화면을 덮지 않게 */
const DOTS_MAX = 60
export const lightLine = (l: Light) => (l.count === null ? '같이 챙기고 있어요' : `오늘 ${l.count}명이 같이 챙겼어요`)

/** 불빛. 수를 안 보일 때(사람이 적음)는 내 것만 그린다 */
function Dots(props: { light: Light }) {
  const { mine, count } = props.light
  const others = Math.min((count ?? 0) - (mine ? 1 : 0), DOTS_MAX)
  return (
    <span className="cm-lights" aria-hidden>
      {Array.from({ length: Math.max(others, 0) }, (_, i) => (
        <i key={i} />
      ))}
      {mine && <i className="mine" />}
    </span>
  )
}

/** 켠 뒤 대화방 위에 남는 칸(CMG3) */
export function LightCard(props: { light: Light; off: () => void }) {
  return (
    <section className="cm-lit" data-testid="CMG3-card">
      <div className="cm-line">
        <span className="cm-grow">
          <b>{lightLine(props.light)}</b>
          <small>진한 불빛이 나예요 · 누가 켰는지는 안 보여요</small>
        </span>
        <button className="cm-pill line" data-testid="CMG3-off" onClick={props.off}>
          내 불빛 끄기
        </button>
      </div>
      <Dots light={props.light} />
    </section>
  )
}

/** 같이 챙기기 · 켜기 전(APP-CMG3s) */
export function LightsScreen(props: { light: Light; onBack: () => void; on: () => void; hide: () => void }) {
  const { count } = props.light
  // 켜면 이렇게 보인다: 지금 수에 내 불빛 하나를 더해 그린다
  const after: Light = { mine: true, count: count === null ? null : count + (props.light.mine ? 0 : 1) }
  return (
    <Screen
      id="CMG3s"
      head={<CmHead title="같이 챙기기" sub="약을 챙긴 날, 방에 불빛 하나를 켜요" onBack={props.onBack} />}
      bottom={<FootButtons main={{ label: '내 불빛 켜기', onClick: props.on }} />}
    >
      <section className="cm-card">
        <h2>이렇게 보여요</h2>
        <span>{lightLine(after)}</span>
        <Dots light={after} />
      </section>
      <section className="cm-card">
        <h2>보이지 않는 것</h2>
        <p className="cm-plain">
          누가 켰는지 · 무슨 약인지 · 몇 시에 먹었는지
          <br />못 챙긴 날 · 며칠 이어졌는지
        </p>
      </section>
      <p className="cm-plain">
        누른 날에만 켜져요 · 밤 12시에 모두 꺼져요
        <br />안 켜도 모임은 똑같이 쓸 수 있어요
      </p>
      <button className="cm-link" data-testid="CMG3s-hide" onClick={props.hide}>
        이 줄 안 보기
      </button>
    </Screen>
  )
}
