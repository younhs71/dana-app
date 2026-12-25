import { useSeen } from '../app/openTarget'
import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { now as nowMs } from '../app/clock'
import { CONSENT_TEXT_VERSION, consentTextVersion } from '../data/people'
import { consentPause } from '../data/consentState'
import { useFill } from '../data/settings'
import {
  canDefer,
  deferReconsent,
  loadNotices,
  loadPending,
  markNoticeRead,
  unreadOf,
  type NoticeItem,
  type PendingDoc,
} from '../data/notices'
import type { DocKind } from '../data/legal'
import { LegalView } from './AppInfo'
import { Check, Screen } from '../ui/kit'
import { Face, Say } from '../ui/yeonami'

/** 공지 목록 · 안 읽은 수(X1 공지 줄 알약 · C7 소식 줄). 연결이 없으면 마지막 목록 */
export function useNotices(): { items: NoticeItem[]; unread: number; ready: boolean } {
  const app = useApp()
  const [st, setSt] = useState<{ items: NoticeItem[]; ready: boolean }>({ items: [], ready: false })
  useEffect(() => {
    let live = true
    loadNotices()
      .then((r) => live && setSt({ items: r.items, ready: true }))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.tick])
  return { items: st.items, unread: unreadOf(st.items), ready: st.ready }
}

const day = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}
const stampOf = (iso: string) => {
  const d = new Date(iso)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`
}
/** '2026-12-12' 모양 게시일(X17a) */
const ymd = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** 본문 첫 줄(소식 방 말풍선) */
const firstLine = (n: NoticeItem) => n.body.split('\n').find((l) => l.trim()) ?? ''
/** 글 안 링크가 앱 화면이면 그 화면으로(MN1 등), 정책 · 공지는 X17a */
const isApp = (n: NoticeItem) => Boolean(n.link) && n.link !== 'X14c'

// ── X17 공지
export function NoticeList(props: { onBack: () => void; open: (n: NoticeItem) => void }) {
  const { items, ready } = useNotices()
  useSeen('seen_news')
  return (
    <Screen id="X17" title="공지" onBack={props.onBack}>
      {ready && items.length === 0 && <p className="sub center">지금 올라온 공지가 없어요</p>}
      {items.length > 0 && (
        <div className="group" data-testid="X17-list">
          {items.map((n) => (
            <button key={n.id} className="list-row" data-testid={`X17-${n.id}`} onClick={() => props.open(n)}>
              <span className="grow">
                <strong>
                  {n.pinned && <span className="tag">고정</span>}
                  {n.important && <span className="tag">중요</span>}
                  {(n.pinned || n.important) && ' '}
                  {n.title}
                </strong>
                <small>
                  {day(n.starts_at)} · {n.read ? '읽음' : '안 읽음'}
                </small>
              </span>
              <span className="chev" aria-hidden>
                ›
              </span>
            </button>
          ))}
        </div>
      )}
    </Screen>
  )
}

// ── X17a 공지 보기
export function NoticeView(props: { id: string; onBack: () => void; news: () => void }) {
  const { items, ready } = useNotices()
  useSeen('seen_news')
  const n = items.find((x) => x.id === props.id)
  useEffect(() => {
    if (n) void markNoticeRead(n.id)
  }, [n])
  return (
    <Screen
      id="X17a"
      title="공지 보기"
      onBack={props.onBack}
      footer={
        <button className="btn l" data-testid="X17a-news" onClick={props.news}>
          다나 소식 방 보기
        </button>
      }
    >
      {ready && !n && <p className="notice">이 공지는 내려갔어요</p>}
      {n && (
        <article className="notice-view">
          <p className="sub">
            {n.important && <span className="tag">중요</span>} {ymd(n.starts_at)} 게시
          </p>
          <h2 className="notice-title">{n.title}</h2>
          <p className="notice-body">{n.body}</p>
        </article>
      )}
    </Screen>
  )
}

// ── C12 다나 소식 방(운영팀 소식만 · 답장 없음)
export function NewsRoom(props: {
  onBack: () => void
  notice: (n: NoticeItem) => void
  list: () => void
  go: (n: NoticeItem) => void
}) {
  const { items } = useNotices()
  useSeen('seen_news')
  // 오래된 소식이 위, 새 소식이 아래(대화처럼)
  const flow = [...items].sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
  return (
    <Screen
      id="C12"
      topClass="room"
      className="chat-screen"
      lead={<Face />}
      title={
        <span className="room-title">
          <b>다나 소식</b>
          <small className="sub">운영팀 소식 · 답장 없음</small>
        </span>
      }
      onBack={props.onBack}
      bottom={
        <div className="room-foot news-foot" data-testid="C12-foot">
          <span className="grow">소식만 오는 방이에요</span>
          <button className="btn text" data-testid="C12-list" onClick={props.list}>
            지난 공지 ›
          </button>
        </div>
      }
    >
      <div className="chat-flow">
        {flow.length === 0 && <p className="sub center">아직 온 소식이 없어요</p>}
        {flow.map((n) => (
          <div key={n.id} className="news-item" data-testid={`C12-${n.id}`}>
            <Say>
              {n.important && <span className="tag news-tag">중요</span>}
              <strong className={n.important ? 'sc-q' : 'news-quiet'}>{n.title}</strong>
              {n.important && firstLine(n) !== n.title && <span className="sub">{firstLine(n)}</span>}
              <button
                className="news-link"
                data-testid={`C12-go-${n.id}`}
                onClick={() => (isApp(n) ? props.go(n) : props.notice(n))}
              >
                {isApp(n) ? '해 볼게요 ›' : '자세히 보기 ›'}
              </button>
            </Say>
            <span className="stamp">{stampOf(n.starts_at)}</span>
          </div>
        ))}
      </div>
    </Screen>
  )
}

// ── X14c 바뀐 약관 다시 동의
export function ConsentAgain(props: {
  doc: PendingDoc
  onAgree: () => void
  onLater: () => void
  full: (kind: DocKind) => void
}) {
  const fill = useFill()
  const [ok, setOk] = useState(false)
  const later = canDefer(props.doc.version)
  const rows = props.doc.changes
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [head, ...rest] = l.split(' — ')
      return { head, body: rest.join(' — ') }
    })
  return (
    <Screen
      id="X14c"
      className="consent-again"
      footer={
        <>
          <button className="btn primary l" data-testid="X14c-agree" disabled={!ok} onClick={props.onAgree}>
            동의하고 계속
          </button>
          {later && (
            <button className="link" data-testid="X14c-later" onClick={props.onLater}>
              나중에 할게요
            </button>
          )}
          <p className="foot-note">
            {later
              ? fill(
                  '한 번, {defer_days}일 동안 미룰 수 있어요. 그 뒤엔 가족과 나누기만 멈추고 알람 · 기록은 이 폰에서 계속돼요',
                )
              : '동의하기 전에도 알람 · 기록은 이 폰에서 계속돼요. 가족과 나누기는 동의한 뒤에 연결돼요'}
          </p>
        </>
      }
    >
      <p className="eyebrow">
        {props.doc.title} {props.doc.version}판
      </p>
      <h2 className="notice-title">바뀐 내용을 확인해 주세요</h2>
      <p className="notice-lead">{props.doc.effective}부터 적용돼요. 바뀐 부분만 보여 드려요.</p>
      {rows.map((r) => (
        <div key={r.head} className="card" data-testid="X14c-change">
          <strong>{r.head}</strong>
          {r.body && <p className="sub">{r.body}</p>}
        </div>
      ))}
      <button className="link small left" data-testid="X14c-full" onClick={() => props.full(props.doc.kind)}>
        {props.doc.title} 전체 보기 ›
      </button>
      <button
        className={ok ? 'agree-card on' : 'agree-card'}
        data-testid="X14c-check"
        aria-pressed={ok}
        onClick={() => setOk((v) => !v)}
      >
        <Check on={ok} />
        바뀐 {props.doc.title}에 동의해요 <span className="tag">필수</span>
      </button>
    </Screen>
  )
}

/** 앱을 켠 뒤 다시 동의할 문서가 있으면 하나(없으면 null). 7일 미룬 판은 건너뛴다 */
export function usePendingDoc(enabled: boolean): [PendingDoc | null, () => void] {
  const [doc, setDoc] = useState<PendingDoc | null>(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!enabled || done) return
    let live = true
    loadPending(nowMs())
      .then((r) => live && setDoc(r[0] ?? null))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [enabled, done])
  return [done ? null : doc, () => setDone(true)]
}

/** 기간 숫자 바뀜으로 올라간 판(꼬리표)이면 앱의 동의 문구 판으로 적는다(더보기 '예전 문구' 표시와 맞추려고) */
function versionToWrite(docVersion: string): string {
  const mine = consentTextVersion()
  const tail = mine.slice(CONSENT_TEXT_VERSION.length)
  return tail && docVersion.endsWith(tail) ? mine : docVersion
}

/** X14c 한 흐름: 바뀐 부분 → (처리방침 전체 X14b) → 동의 · 나중에. 끝나면 onDone */
export function ConsentFlow(props: { doc: PendingDoc; onDone: () => void }) {
  const app = useApp()
  const [full, setFull] = useState<DocKind | null>(null)
  if (full) return <LegalView kind={full} onBack={() => setFull(null)} />
  return (
    <ConsentAgain
      doc={props.doc}
      full={setFull}
      onAgree={() => {
        // 동의문구 v4.0 3장(G-4): 새 문구 동의는 지금 살아 있는 동의의 판만 올린다 — 거둔 동의(①·②)를 조용히 되살리지 않는다.
        // 다시 켜려면 X7 '다시 동의'에서 따로
        if (app.me) {
          const me = app.me
          void app.store
            .select('consent', { person_id: me })
            .then((rows) => {
              const off = consentPause(rows).kinds
              const kinds = (['sensitive', 'overseas'] as const).filter((k) => !off.includes(k))
              // ① 건강 정보를 거뒀으면 서버가 이 판을 계속 '다시 동의할 판'으로 보므로 나중으로 미룬다(같은 날 또 묻지 않게)
              if (off.includes('sensitive')) deferReconsent(props.doc.version, nowMs())
              if (!kinds.length) return
              return app.people.consent(me, me, [...kinds], true, versionToWrite(props.doc.version))
            })
            .then(() => app.bump())
            .catch(() => undefined)
        }
        props.onDone()
      }}
      onLater={() => {
        deferReconsent(props.doc.version, nowMs())
        props.onDone()
      }}
    />
  )
}

/** 공지(X17)의 '처리방침이 바뀌어요' 줄에서 엶: 다시 동의할 판이 있으면 X14c, 없으면 처리방침 그대로(X14b) */
export function ReconsentRoute(props: { onBack: () => void }) {
  const [doc, setDoc] = useState<PendingDoc | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadPending(nowMs(), true)
      .then((r) => live && setDoc(r[0] ?? null))
      .catch(() => live && setDoc(null))
    return () => {
      live = false
    }
  }, [])
  if (doc === undefined)
    return (
      <Screen id="X14c" title="바뀐 약관" onBack={props.onBack}>
        <p className="sub">받아 오는 중…</p>
      </Screen>
    )
  if (doc === null) return <LegalView kind="privacy" onBack={props.onBack} />
  return <ConsentFlow doc={doc} onDone={props.onBack} />
}
