import { useState, type ReactNode } from 'react'
import { Sheet } from './kit'

/**
 * BACK-04 미저장 보호: 적던 것이 있을 때만 '나가기 전에' 묻는다(바뀐 게 없으면 바로 나감, BACK-TC-008).
 * '계속 작성'이면 입력을 그대로 둔다. 화면의 '‹'와 폰 뒤로 버튼 모두 tryLeave를 부른다.
 */
export function useLeaveGuard(dirty: boolean): { tryLeave: (leave: () => void) => void; guard: ReactNode } {
  const [pending, setPending] = useState<(() => void) | null>(null)
  const tryLeave = (leave: () => void) => (dirty ? setPending(() => leave) : leave())
  const guard = pending ? (
    <Sheet title="나가기 전에" onClose={() => setPending(null)}>
      <p>적은 것을 아직 저장하지 않았어요. 지금 나가면 없어져요.</p>
      <button className="btn primary" onClick={() => setPending(null)}>
        계속 적을게요
      </button>
      <button
        className="btn"
        onClick={() => {
          const go = pending
          setPending(null)
          go()
        }}
      >
        저장하지 않고 나가기
      </button>
    </Sheet>
  ) : null
  return { tryLeave, guard }
}
