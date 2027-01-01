import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { now } from '../app/clock'
import { closeNoticeLine, loadNotices, noticeForLine, peekNotices, type NoticeItem } from '../data/notices'
import { CIcon } from './colorIcons'

/**
 * H1b · C7b 공지 한 줄: 안 읽은 공지 하나를 홈과 대화 목록 맨 위에. 누르면 공지 보기(X17a), ×는 그 공지의 줄만 닫음.
 * still(홈): 보고 있는 동안 끼어들어 약 버튼을 밀지 않게, 홈을 열거나 앱으로 돌아올 때만 새 줄을 띄운다.
 */
export function NoticeLine(props: { open: (n: NoticeItem) => void; still?: boolean }) {
  const { tick } = useApp()
  const { still } = props
  const [n, setN] = useState(() => noticeForLine(peekNotices(), now()))
  useEffect(() => {
    let live = true
    loadNotices()
      .then((r) => {
        if (!live) return
        const next = noticeForLine(r.items, now())
        // 홈: 사라지는 것은 바로, 새로 생기는 것은 다음에 열 때
        setN((cur) =>
          still && next?.id !== cur?.id ? (r.items.find((x) => x.id === cur?.id && !x.read) ?? null) : next,
        )
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [tick, still])
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible') setN(noticeForLine(peekNotices(), now()))
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])
  if (!n) return null
  return (
    <div className="update-line notice-line" role="status" data-testid="notice-line">
      <button className="ul-go" data-testid="notice-line-go" onClick={() => props.open(n)}>
        <CIcon name="mega" className="cic-28" />
        <strong>
          {n.important && <span className="tag">중요</span>}
          {n.title}
        </strong>
        <span className="ul-right" aria-hidden>
          ›
        </span>
      </button>
      <button
        className="ul-x"
        aria-label="이 공지 닫기"
        data-testid="notice-line-x"
        onClick={() => {
          closeNoticeLine(n.id)
          setN(noticeForLine(peekNotices(), now()))
        }}
      >
        ×
      </button>
    </div>
  )
}
