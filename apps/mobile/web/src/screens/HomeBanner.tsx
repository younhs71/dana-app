import { useEffect, useRef, useState } from 'react'
import { useApp, useRows } from '../app/context'
import { now as nowMs } from '../app/clock'
import { useFill } from '../data/settings'
import { bannerMetric, closeBanner, loadBanners, type BannerItem } from '../data/notices'
import { earlyMs } from '../data/settings'
import { ICONS, Sheet } from '../ui/kit'
import { done, useDoses } from './Dose'
import { at } from './HomeFirst'

/**
 * H1 배너 칸(B6, 화면명세 v4.8 H1 · AQ-05): 오늘 약 카드 아래 한 칸, 최대 3장, 손으로 넘김(저절로 안 넘어감).
 * × → '닫기 · 7일 동안 보지 않기'. 다음 약이 1시간 안이거나 답할 물음이 열려 있으면 칸을 접고, 못 받으면 칸째 숨긴다.
 * H3(할 일 없음)에도 같은 칸을 보인다(D-3 희성님 12/13 재결정).
 * 아이 화면 · 어르신 화면에는 두지 않는다(이 화면은 본인 · 보호자 홈).
 */
export function HomeBanner(props: { open: (link: string) => void; skip?: string }) {
  const fill = useFill()
  const app = useApp()
  const doses = useDoses()
  const asks = useRows('chat_message', app.person ? { person_id: app.person, state: 'open' } : null)
  const [items, setItems] = useState<BannerItem[]>([])
  const [idx, setIdx] = useState(0)
  const [ask, setAsk] = useState<BannerItem | null>(null)
  const track = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    loadBanners(nowMs())
      .then((r) => live && setItems(r))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.tick])
  const next = doses.filter((d) => !done(d)).sort((a, b) => at(a) - at(b))[0]
  // 다음 약이 1시간 안이면 · 열린 물음이 있으면 접는다. 다음 약이 없어도(H3 할 일 없음) 보인다(D-3 희성님 12/13 재결정)
  const fold = (next !== undefined && at(next) - nowMs() <= earlyMs()) || asks.some((m) => m.kind === 'question')
  const shown = fold ? [] : items.filter((b) => b.link !== props.skip)
  // 보였다는 지표: 한 장이 처음 보일 때만(배너 id뿐)
  const seen = useRef(new Set<string>())
  const cur = shown[Math.min(idx, shown.length - 1)]
  useEffect(() => {
    if (cur && !seen.current.has(cur.id)) {
      seen.current.add(cur.id)
      bannerMetric('banner_view', cur.id)
    }
  }, [cur])
  if (shown.length === 0) return null
  return (
    <div className="card home-banner" data-testid="H1-banner">
      <div
        className="banner-track"
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget
          setIdx(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)))
        }}
      >
        {shown.map((b) => (
          <button
            key={b.id}
            className="banner-card"
            data-testid={`H1-banner-${b.id}`}
            onClick={() => {
              bannerMetric('banner_tap', b.id)
              props.open(b.link)
            }}
          >
            <span className="family-face badge" aria-hidden>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d={ICONS.camera} />
              </svg>
            </span>
            <span className="grow">
              <strong>{b.title}</strong>
              {b.sub && <small>{b.sub} ›</small>}
            </span>
          </button>
        ))}
      </div>
      <button className="banner-x" aria-label="배너 닫기" data-testid="H1-banner-x" onClick={() => cur && setAsk(cur)}>
        ×
      </button>
      <span className="banner-count">
        {Math.min(idx, shown.length - 1) + 1} / {shown.length}
      </span>
      {ask && (
        <Sheet title="이 안내를 닫을까요?" onClose={() => setAsk(null)}>
          <div className="btn-row">
            <button
              className="btn"
              data-testid="H1-banner-close"
              onClick={() => {
                closeBanner(ask.id, 0, nowMs())
                setAsk(null)
                setItems((l) => l.filter((x) => x.id !== ask.id))
              }}
            >
              닫기
            </button>
            <button
              className="btn"
              data-testid="H1-banner-close7"
              onClick={() => {
                closeBanner(ask.id, 7, nowMs())
                setAsk(null)
                setItems((l) => l.filter((x) => x.id !== ask.id))
              }}
            >
              {fill('{hide_days}일 동안 보지 않기')}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
