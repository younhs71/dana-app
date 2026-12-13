import type { Me } from '../api/client'
import { MENU, type MenuItem } from '../data/menu'

/** ADM-NAV 공통 메뉴(와이어프레임 v4.2 220×900). 지금 메뉴는 aria-current로 칠한다 */
export function Nav({ current, me, go }: { current: MenuItem; me: Me | null; go: (path: string) => void }) {
  return (
    <nav className="a-nav" aria-label="관리자 메뉴">
      <div className="a-nav-brand">
        <div className="a-nav-title">다나 운영</div>
        <div className="a-nav-env">dana-admin · 운영 · 가족용</div>
      </div>
      {MENU.map((m) => (
        <a
          key={m.key}
          className="a-nav-item"
          href={m.path}
          aria-current={m.key === current.key ? 'page' : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
            e.preventDefault()
            go(m.path)
          }}
        >
          <span>{m.label}</span>
          <span className="a-nav-tier">{m.tier}</span>
        </a>
      ))}
      <div className="a-nav-foot">
        <span>{me ? `${me.alias} · ${me.role_word} 권한` : '운영자'}</span>
        <span>모든 조치는 감사 이력에 남아요</span>
      </div>
    </nav>
  )
}
