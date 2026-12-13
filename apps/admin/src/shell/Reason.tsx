/**
 * 조치 이유 칸(ADM-CMN, 희성님 12/13 개선 ③): 이유를 적어야 조치가 눌린다. 자주 쓰는 이유는 칩으로 한 번에 채운다
 * (사건이 있으면 화면이 사건 가명을 미리 채움). 이유는 감사 이력에 그대로 남는다.
 */
export function Reason({
  value,
  set,
  chips = [],
  row = false,
}: {
  value: string
  set: (v: string) => void
  chips?: string[]
  row?: boolean
}) {
  return (
    <div className="a-reason">
      <label className={`a-field${row ? ' a-field-row' : ''}`}>
        이유 (필수)
        <input className="a-input" value={value} onChange={(e) => set(e.target.value)} />
      </label>
      {chips.length > 0 && (
        <div className="a-reason-chips" aria-label="자주 쓰는 이유">
          {chips.map((c) => (
            <button key={c} type="button" className="a-reason-chip" aria-pressed={value === c} onClick={() => set(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
