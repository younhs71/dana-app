import { useCallback, useEffect, useState } from 'react'
import { AdminApiError } from '../../api/client'

export const TABS = (now: string) =>
  [
    { label: '운영 한 장', path: '/community/today' },
    { label: '모임 · 열기 요청', path: '/community/groups' },
    { label: '살펴보기', path: '/community/watch' },
    { label: '신고 · 추천 검토', path: '/community/cases' },
    { label: '병 목록', path: '/community' },
    { label: '안내 쓰기', path: '/community/notices' },
    { label: '고른 글', path: '/community/picked' },
    { label: '이모티콘 · 찾는 말', path: '/community/stickers' },
    { label: '금칙어 · 설정값', path: '/community/guard' },
  ].map((t) => ({ ...t, on: t.path === now }))

/** 저장 한 번: 누르는 동안 막고, 끝나면 한 줄, 실패하면 서버가 말한 까닭 */
export function useAct<T>(done: (r: T) => void) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const act = async (job: () => Promise<T>, said: string): Promise<boolean> => {
    setBusy(true)
    setMsg('')
    setError('')
    try {
      done(await job())
      setMsg(said)
      return true
    } catch (e) {
      const info = e instanceof AdminApiError ? (e.info as { message: string; detail?: string }) : null
      setError(info ? [info.message, info.detail].filter(Boolean).join(' · ') : '서버에 닿지 않아요')
      return false
    } finally {
      setBusy(false)
    }
  }
  const clear = () => {
    setMsg('')
    setError('')
  }
  return { busy, msg, error, act, clear }
}

/** 화면이 열릴 때 한 번 받는 것 */
export function useLoad<T>(get: () => Promise<T>) {
  const [data, set] = useState<T | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    get().then(
      (r) => {
        set(r)
        setFailed(false)
      },
      () => setFailed(true),
    )
  }, [get])
  useEffect(load, [load])
  return { data, set, failed, load }
}

/** 폰의 신고 · 추천 까닭 여덟 가지와 같은 말 */
export const REASON: Record<string, string> = {
  sell: '광고 · 판매',
  stop_med: '약 끊기 · 바꾸기 권유',
  force_cure: '검증 안 된 치료 강요',
  privacy: '개인정보 · 아이 신상',
  money: '돈 부탁',
  abuse: '욕설 · 괴롭힘',
  flood: '도배',
  etc: '그 밖에',
}
export const SIGNAL: Record<string, string> = {
  blocked: '거르기에 자주 걸림',
  repeat: '같은 글 되풀이',
  burst: '짧은 때에 많은 말',
  reported: '신고가 모임',
  voted_together: '묶여 추천',
  urgent: '급한 낱말',
}
export const TOPIC: Record<string, string> = {
  med: '약 먹는 법과 시간',
  side: '부작용을 겪은 이야기',
  visit: '검사와 진료 준비',
  life: '먹는 것과 생활',
  work: '학교와 직장',
  care: '돌보는 사람 이야기',
  money: '비용과 제도',
  mind: '마음',
}
export const list = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([k, n]) => `${SIGNAL[k] ?? k} ${n}`)
    .join(' · ')
