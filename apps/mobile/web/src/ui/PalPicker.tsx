import { PALS, setLook, useLook } from './look'

/** 색 여섯 가지 고르기(X6 · 인트로 맨 끝 O10 · OG10). 누르면 바로 바뀐다. fit: 한 줄에 여섯 개 */
export function PalPicker(props: { scope: string; fit?: boolean }) {
  const look = useLook()
  return (
    <div className={props.fit ? 'swatches fit' : 'swatches'} role="radiogroup" aria-label="색">
      {/* I-036: 색 6종 — 동그라미 아래에 이름도 보이게(고른 색만 글자로 보여 한 가지로 보였음) */}
      {PALS.map(([v, label, color]) => (
        <button
          key={v}
          role="radio"
          aria-checked={look.pal === v}
          aria-label={label}
          data-testid={`${props.scope}-pal-${v}`}
          className="swatch-item"
          onClick={() => setLook({ pal: v })}
        >
          <span className={look.pal === v ? 'swatch on' : 'swatch'} style={{ background: color }} aria-hidden />
          <small aria-hidden>{label}</small>
        </button>
      ))}
    </div>
  )
}

/** 인트로 맨 끝의 색 고르기 카드(희성님 1/1): 단계는 늘리지 않고, 안 골라도 살구로 시작. 어르신 화면에는 없음 */
export function PickColor(props: { scope: string }) {
  const { large } = useLook()
  if (large) return null
  return (
    <section className="group pick-color" data-testid={`${props.scope}-color`}>
      <h2>화면 색을 골라 보세요</h2>
      <PalPicker scope={props.scope} fit />
      <small>나중에 더보기 › 화면과 잠금에서 바꿀 수 있어요</small>
    </section>
  )
}
