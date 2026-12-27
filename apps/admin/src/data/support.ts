// 문의 · FAQ 글자(서버 support.py와 같은 값). 앱 상태 · 내부 단계 대응은 관리자 와이어프레임 v4.2 N7-1 표 그대로.
import { wordOf } from './format'

export const CAT_WORD: Record<string, string> = {
  use: '쓰는 법',
  alarm: '약 알림',
  record: '기록',
  family: '가족 연결',
  child: '아이 폰',
  privacy: '개인정보',
  screen: '화면',
  other: '그 밖',
  start: '시작하기',
  cm_hard: '모임에 올리기 어려운 이야기',
  cm_wrong: '모임 자료가 틀림',
  cm_review: '모임 처분 다시 보기',
}

export const KIND_WORD = { question: '묻고 답하기', bug: '오류 신고' } as const

/** 앱에 보이는 상태(X12 · X12b 글자) */
export function statusWord(status: string, kind: string): string {
  if (status === 'received') return kind === 'bug' ? '신고 받음(received)' : '문의 받음(received)'
  return wordOf({ checking: '확인 중', answered: '답이 왔어요', fixed: '고침', resolved: '해결됐어요' }, status)
}

export const STAGE_WORD: Record<string, string> = {
  received: '접수',
  triage: '분류',
  assign: '담당',
  action: '조치',
  deploy: '수정 판 배포',
  retest: '재시험',
  answered: '답 보냄',
  closed: '종료',
}

/** 단계 막대: 오류 신고는 F2-1의 7칸, 묻고 답하기는 수정 판 · 재시험 대신 답 보냄 */
export const STEPS = {
  bug: ['received', 'triage', 'assign', 'action', 'deploy', 'retest', 'closed'],
  question: ['received', 'triage', 'assign', 'action', 'answered', 'closed'],
} as const

export const TRIAGE = [
  { key: 'ops', label: '운영 문의' },
  { key: 'defect', label: '결함 (요구사항과 다름)' },
  { key: 'improve', label: 'MVP 이후 개선' },
] as const

export const HIT_WORD = { judge: '복용 판단', dose: '함량', drug: '약 이름' } as const

/** 12/7 10:05 (서울) */
export function when(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return `${g('month')}/${g('day')} ${g('hour')}:${g('minute')}`
}
