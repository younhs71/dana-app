import { useApp } from '../app/context'

/** 여러 명을 챙기면 위에 사람 칩(GM 사람 탭, MVP는 사람 탭만) */
export function PersonChips(props: { all?: boolean }) {
  const app = useApp()
  if (app.persons.length < 2) return null
  const all = Boolean(props.all && app.everyone)
  return (
    <div className="chips" role="tablist">
      {props.all && (
        <button
          role="tab"
          aria-selected={all}
          className={all ? 'chip on' : 'chip'}
          onClick={() => app.setEveryone(true)}
        >
          전체
        </button>
      )}
      {/* GM 사람 탭: 챙기는 사람이 먼저, 나는 맨 뒤(와이어프레임 GM1) */}
      {[...app.persons]
        .sort((a, b) => Number(a.id === app.me) - Number(b.id === app.me))
        .map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={!all && p.id === app.person}
            className={!all && p.id === app.person ? 'chip on' : 'chip'}
            onClick={() => app.setPerson(p.id)}
          >
            {p.id === app.me ? '나' : String(p.display_name)}
          </button>
        ))}
    </div>
  )
}
