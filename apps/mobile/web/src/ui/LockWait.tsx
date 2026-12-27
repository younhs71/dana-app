/** 잠금 화면 위 알람의 내용을 아직 못 찾았을 때: 뒤의 앱 화면이 보이지 않게 덮는다(D-1226-60) */
export function LockWait(props: { onClose: () => void }) {
  return (
    <div className="screen no-tabs n2-screen" data-testid="screen-lockWait" role="dialog" aria-label="약 시간 알람">
      <main className="body n2-body">
        <p className="n2-line">알람을 여는 중이에요</p>
      </main>
      <div className="next n2-actions">
        <button className="n2-off" data-testid="lockWait-off" onClick={props.onClose}>
          끄기
        </button>
      </div>
    </div>
  )
}
