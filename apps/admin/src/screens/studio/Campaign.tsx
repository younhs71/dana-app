import { useEffect, useState } from 'react'
import { getCampaigns, type Campaign as Item } from '../../api/studio'
import { md } from '../../data/format'
import { Link } from '../../shell/Link'
import { StudioHead, StudioTabs } from './StudioHead'

/**
 * ADM-S4 캠페인(조회 · 공지 연결): P0는 서비스 공지만(F 소식). 다나 소식 방으로 가는 공지를 캠페인 틀(대상 · 일정 · 내용 ·
 * 목표 · 나가는 조건)로 보여 주고, 쓰기 · 게시는 공지사항 메뉴(⑬)로 잇는다. 설문 · 사용 안내 · 광고는 파일럿 전 이후.
 */
export function Campaign({ go }: { go: (to: string) => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [week, setWeek] = useState({ sent: 0, limit: 1 })
  const [sel, setSel] = useState<string | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    getCampaigns()
      .then((r) => {
        setItems(r.items)
        setWeek({ sent: r.week_sent, limit: r.week_limit })
        setSel(r.items[0]?.id ?? null)
      })
      .catch(() => setErr(true))
  }, [])
  const c = items?.find((x) => x.id === sel) ?? null
  return (
    <>
      <StudioHead
        back={{ label: '대화 지도', path: '/studio' }}
        title="캠페인 · 다나 소식 방으로 가는 말"
        sub="돌봄 대화방(하늘이 방 등)에는 들어가지 않아요 · 다나 소식 방 글은 공지 포함 주 1회(등급 이름 없이) · 광고는 나중"
        go={go}
      />
      <StudioTabs on="campaign" go={go} />
      {err && <p className="a-error">공지를 읽지 못했어요</p>}
      <div className="s-three is-wide">
        <section className="a-panel a-panel-8">
          <Link className="a-btn-primary a-cta" to="/notices" go={go}>
            + 새 공지 쓰기(공지사항)
          </Link>
          <div className="s-pick">
            {(items ?? []).map((x) => (
              <button
                key={x.id}
                className="s-pick-item"
                aria-current={x.id === sel}
                type="button"
                onClick={() => setSel(x.id)}
              >
                <span className="s-pick-title">{x.title}</span>
                <span className="a-note">
                  F 소식 · {x.state} · 읽음 {x.reads}
                  {x.important ? ' · 중요' : ''}
                </span>
              </button>
            ))}
            {items?.length === 0 && <span className="a-empty">공지가 아직 없어요</span>}
            <span className="s-pick-item is-off">
              <span className="s-pick-title">파일럿 한 주 후기 설문</span>
              <span className="a-note">F 소식 · 파일럿 전 · 동적 대상</span>
            </span>
            <span className="s-pick-item is-off">
              <span className="s-pick-title">제휴 혜택</span>
              <span className="a-note">G 광고 · 잠김 (무료 · 광고 없음 기간)</span>
            </span>
          </div>
        </section>
        <section className="a-panel">
          {c ? (
            <>
              <div className="a-panel-head is-base">
                <h2 className="a-h2-sm">{c.title}</h2>
                <span className="s-g s-g-F">F 소식 · 정보성</span>
                <span className="a-note">{c.state}</span>
              </div>
              <div className="s-kv">
                <span className="s-kv-k">대상</span>
                <span>모든 사람 · 다나 소식 방(대상 고르기는 파일럿 전)</span>
                <span className="s-kv-k">쓸 수 없는 대상</span>
                <span className="a-mute-text">
                  병 이름 · 약 · 증상 · 아픈 정도는 대상 규칙 목록에 없어요(건강 정보로 고르지 않음)
                </span>
                <span className="s-kv-k">일정</span>
                <span>
                  {md(c.starts_at)}부터{c.ends_at ? ` ${md(c.ends_at)}까지` : ''} · 조용한 시간 늘 적용
                </span>
                <span className="s-kv-k">내용</span>
                <span className="s-say">{c.body}</span>
                <span className="s-kv-k">누르면</span>
                <span>앱 화면 {c.link_word}</span>
                <span className="s-kv-k">목표</span>
                <span>
                  읽음 {c.reads}명{c.important ? ' · 중요(소식 방 한 줄 + 알림)' : ''}
                </span>
                <span className="s-kv-k">나가는 조건</span>
                <span>방 무음 · 수신 거부 · 피로 신호 (파일럿 전)</span>
                <span className="s-kv-k">대조군</span>
                <span className="a-warn-text">꺼짐 (서비스 공지라 필요 없음)</span>
              </div>
              <div className="a-btns">
                <Link className="a-btn-plain a-cta" to="/notices" go={go}>
                  공지사항에서 고치기 ›
                </Link>
                <button className="a-btn-primary a-cta" disabled>
                  승인 요청 (파일럿 전)
                </button>
              </div>
            </>
          ) : (
            <span className="a-empty">공지를 고르면 캠페인 틀로 보여요</span>
          )}
        </section>
        <div className="s-stack">
          <section className="a-panel a-panel-8">
            <h2 className="a-h2-sm">받는 사람별 미리보기</h2>
            <span className="a-h3">보호자 폰 · 다나 소식 방</span>
            <span className="s-bubble">{c?.body ?? '—'}</span>
            <span className="a-h3">성인 환자 폰</span>
            <span className="s-bubble">같은 문구 · 크게 보기면 글자 20</span>
            <span className="a-h3">아이 폰</span>
            <span className="a-note">대상 아님 (아이 폰에는 소식 방이 없음)</span>
          </section>
          <section className="a-panel a-panel-8">
            <h2 className="a-h2-sm">규칙 점검</h2>
            <span className="s-rule">✓ 돌봄 대화방에 들어가지 않음</span>
            <span className={`s-rule${week.sent > week.limit ? ' is-bad' : ''}`}>
              {week.sent > week.limit ? '✕' : '✓'} 이번 주 소식 방 글 {week.sent}/{week.limit}(공지 포함)
            </span>
            {c && (
              <span className={`s-rule${c.words.length ? ' is-bad' : ''}`}>
                {c.words.length ? `✕ 금지어 ${c.words.map((w) => w.word).join(', ')}` : '✓ 금지어 · 약 이름 없음'}
              </span>
            )}
            <span className="a-note">광고 규칙: 해당 없음(정보성)</span>
          </section>
          <section className="s-ad">
            <span className="s-ad-title">G 광고 · 지금 잠김</span>
            <div>
              열리면 자동으로: 마케팅 수신 동의자만 · 14세 미만은 법정대리인 동의 · 21~08시 금지 · (광고) 표기 · 보낸 이
              · 수신 거부 자동 · 로그인 없이 거부
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
