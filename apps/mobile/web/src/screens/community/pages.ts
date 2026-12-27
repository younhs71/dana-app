/** 모임 화면 하나(App의 화면 쌓기에 {name:'cm', page}로 들어간다). 뒤로는 쌓기가 맡는다 */
export type CmPage =
  /** CMD1 병 고르기 */
  | { at: 'conds' }
  /** CM1 모임 찾기 */
  | { at: 'find' }
  /** CM1r 모임 요청하기 → CM1w */
  | { at: 'ask' }
  /** CM2 · CMG1 · CMT1 들어가기 전에 → CM3 → CM3p */
  | { at: 'entry'; id: string }
  /** 모임 안(CM4 · CMG2 · CMT2) */
  | { at: 'room'; id: string }
  /** CM11 글쓰기가 멈춘 사람 · CM11b 내보내진 사람 */
  | { at: 'held'; id: string }

/** 화면을 하나 더 열거나(open) 지금 화면을 바꾼다(swap) */
export type CmNav = { onBack: () => void; open: (page: CmPage) => void; swap: (page: CmPage) => void }
