import type { ReactNode } from 'react'

/** 화면 안 이동(ADM-CMN-01): 주소는 그대로 보이고(새 탭 · 복사 가능), 보통 누르기는 새로 읽지 않고 바꾼다 */
export function Link({
  to,
  go,
  className,
  children,
}: {
  to: string
  go: (to: string) => void
  className?: string
  children: ReactNode
}) {
  return (
    <a
      className={className}
      href={to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        go(to)
      }}
    >
      {children}
    </a>
  )
}
