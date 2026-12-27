// 공통 메뉴(ADM-NAV) — 관리자 와이어프레임 v4.2 '공통 메뉴 (부품)' 순서 · 꼬리표 그대로(설계안 v4.2 메뉴 14개).
// P1만인 메뉴(플래그·지표 · 여남이 문구)는 와이어프레임처럼 상태판으로 간다(동작은 만들지 않음).

export type MenuItem = { key: string; label: string; tier: 'P0' | 'P1' | 'P0·P1'; path: string; title: string }

export const MENU: MenuItem[] = [
  { key: 'status', label: '상태판', tier: 'P0', path: '/', title: '운영 상태판' },
  { key: 'studio', label: '대화 스튜디오', tier: 'P0', path: '/studio', title: '대화 스튜디오' },
  { key: 'history', label: '실행 이력', tier: 'P0', path: '/history', title: '실행 이력' },
  { key: 'drugs', label: '약·OCR', tier: 'P0', path: '/drugs', title: '약 데이터 · OCR 품질' },
  { key: 'deploy', label: '배포', tier: 'P0', path: '/deploy', title: '배포' },
  { key: 'family', label: '가족·기기', tier: 'P0', path: '/family', title: '가족 · 기기' },
  { key: 'support', label: '문의·결함', tier: 'P0', path: '/support', title: '문의함' },
  { key: 'flags', label: '플래그·지표', tier: 'P1', path: '/', title: '운영 상태판' },
  { key: 'yeonami', label: '여남이 문구', tier: 'P1', path: '/', title: '운영 상태판' },
  { key: 'audit', label: '감사·동의', tier: 'P0·P1', path: '/audit', title: '문서 판 · 다시 동의' },
  { key: 'config', label: '코드·설정값', tier: 'P0·P1', path: '/config', title: '코드 · 설정값' },
  { key: 'messages', label: '오류·안내 메시지', tier: 'P0·P1', path: '/messages', title: '오류 · 안내 메시지' },
  { key: 'notices', label: '공지사항', tier: 'P0', path: '/notices', title: '공지사항' },
  { key: 'banners', label: '홈·배너', tier: 'P0·P1', path: '/banners', title: '홈 · 배너' },
  // 희성님 12/20: 온톨로지 '구조 그래프'(데이터 구조·약 흐름·개념·리니지·추적) — 와이어프레임에 없는 개선 메뉴
  { key: 'graph', label: '구조 그래프', tier: 'P0', path: '/graph', title: '구조 그래프' },
  // 같은 병 모임(관리자 와이어프레임 v4.3 ⑯, COM-1): 와이어프레임처럼 맨 아래. 누르면 운영 한 장(CMAH)
  { key: 'community', label: '모임', tier: 'P0', path: '/community/today', title: '모임' },
]

/** 주소 → 지금 메뉴(첫 마디로 찾고, 모르는 주소는 상태판) */
export function menuOf(pathname: string): MenuItem {
  const first = pathname.split('/')[1] ?? ''
  return MENU.find((m) => m.path.split('/')[1] === first && m.tier !== 'P1') ?? MENU[0]
}
