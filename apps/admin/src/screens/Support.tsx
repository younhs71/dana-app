import { AutoQuestions } from './AutoQuestions'
import { Faq } from './Faq'
import { Inbox } from './Inbox'

/** 문의·결함 메뉴(7번): /support 문의함 · /support/{문의 id} 문의함 + 상세 · /support/faq 자주 묻는 질문 · /support/auto 자동 처리 질문 */
export function Support({ path, go }: { path: string; go: (path: string) => void }) {
  const rest = path.split('/')[2] ?? ''
  if (rest === 'faq') return <Faq go={go} />
  if (rest === 'auto') return <AutoQuestions go={go} />
  return <Inbox selected={rest || null} go={go} />
}
