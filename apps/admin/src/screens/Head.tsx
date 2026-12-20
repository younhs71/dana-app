/** 화면 머리(관리자 와이어프레임 v4.2 공통): ‹ 돌아가기 · 제목 · 보조 줄 · (탭) */
export function Head({
  back,
  title,
  note,
  go,
  tabs,
}: {
  back: { label: string; path: string }
  title: string
  note?: string
  go: (path: string) => void
  tabs?: { label: string; path: string; on: boolean }[]
}) {
  const link = (path: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    go(path)
  }
  return (
    <>
      <header className="a-head-col">
        <a className="a-back" href={back.path} onClick={link(back.path)}>
          ‹ {back.label}
        </a>
        <div className="a-title-row">
          <h1 className="a-h1">{title}</h1>
          {note && <span className="a-note">{note}</span>}
        </div>
      </header>
      {tabs && (
        <div className="a-tabs" role="tablist">
          {tabs.map((t) => (
            <a key={t.path} role="tab" aria-selected={t.on} className="a-tab" href={t.path} onClick={link(t.path)}>
              {t.label}
            </a>
          ))}
        </div>
      )}
    </>
  )
}

export const SUPPORT_TABS = (on: 'inbox' | 'faq' | 'auto') => [
  { label: '문의함', path: '/support', on: on === 'inbox' },
  { label: '자주 묻는 질문', path: '/support/faq', on: on === 'faq' },
  { label: '자동 처리 질문', path: '/support/auto', on: on === 'auto' },
]
