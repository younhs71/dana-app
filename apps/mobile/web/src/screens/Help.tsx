/**
 * 도움·문의(FR-COM-004~008, B4 v0.82 X10 · X11 · X11a · X12 · X12a · X12b · X13 · X13a).
 * 아이 폰(K)에는 없다. 문의 · 신고는 운영팀과 1:1(내 것만), 사용자끼리 공개 게시판은 없다(Q-44).
 */
import { useSeen } from '../app/openTarget'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useApp, useRows } from '../app/context'
import { monthDay, hhmm } from '../app/time'
import { localDay } from '../app/time'
import { DanaCore } from '../bridge/core'
import {
  BUG_CATS,
  FAQ_CATS,
  MAX_BODY,
  MAX_PHOTOS,
  QUESTION_CATS,
  STATUS_LABEL,
  catLabel,
  deviceFromUa,
  getSupport,
  hasPrivateWord,
  searchFaq,
  type Faq,
  type Photo,
  type Ticket,
  type TicketDetail,
  type TicketKind,
} from '../data/support'
import { Badge, ICONS, Next, Screen, useTestId } from '../ui/kit'
import { Capacitor } from '@capacitor/core'
import { recentChanges } from '../data/changeLog'
import { usePause } from '../ui/ConsentPaused'
import { LineIcon } from '../ui/icons'

const COMMIT = String(import.meta.env.VITE_COMMIT ?? '').slice(0, 7)

function newUuid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
}

const dayOf = (iso: string) => monthDay(localDay(iso))

function Chev() {
  return (
    <span className="chev" aria-hidden>
      ›
    </span>
  )
}

/** 고른 칩 진한 면(G1). 이름표는 화면ID-cat-{id} */
function CatChips(props: {
  screen: string
  options: { id: string; label: string }[]
  value: string | null
  onChange: (id: string) => void
}) {
  return (
    <div id={`${props.screen}-cat`} className="chips" role="group">
      {props.options.map((o) => (
        <button
          key={o.id}
          className={props.value === o.id ? 'chip on' : 'chip'}
          data-testid={`${props.screen}-cat-${o.id}`}
          aria-pressed={props.value === o.id}
          onClick={() => props.onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** 원격 스위치 + 답 온 수(X1 · X10 알약). 꺼져 있으면 진입점을 숨긴다 */
export function useSupportState(): { on: boolean; newAnswers: number } {
  const app = useApp()
  const [st, setSt] = useState({ on: false, newAnswers: 0 })
  useEffect(() => {
    let live = true
    const s = getSupport()
    s.enabled()
      .then(async (on) => {
        if (!on) return live && setSt({ on: false, newAnswers: 0 })
        const l = await s.list().catch(() => ({ newAnswers: 0 }))
        if (live) setSt({ on: true, newAnswers: l.newAnswers })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.tick])
  return st
}

// ── X10 도움·문의

export function HelpHome(props: {
  onBack: () => void
  search: (q: string) => void
  faq: () => void
  ask: () => void
  bug: () => void
}) {
  const { newAnswers } = useSupportState()
  useSeen('seen_help')
  const [q, setQ] = useState('')
  return (
    <Screen id="X10" title="도움·문의" onBack={props.onBack}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          props.search(q)
        }}
      >
        <input
          className="field"
          data-testid="X10-search"
          aria-label="궁금한 것 찾기"
          placeholder="궁금한 것을 찾아요 · 예) 알림이 안 울려요"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </form>
      <div className="group">
        <button className="list-row" data-testid="X10-faq" onClick={props.faq}>
          <span className="grow">
            <strong>자주 묻는 질문</strong>
            <small>시작하기 · 약 알림 · 기록 · 가족 연결 · 아이 폰 · 개인정보</small>
          </span>
          <Chev />
        </button>
        <button className="list-row" data-testid="X10-ask" onClick={props.ask}>
          <span className="grow">
            <strong>
              묻고 답하기
              {newAnswers > 0 && (
                <span className="pill on" data-testid="X10-new">
                  {' '}
                  답이 왔어요 {newAnswers}
                </span>
              )}
            </strong>
            <small>운영팀에 1:1로 물어요 · 나만 봐요</small>
          </span>
          <Chev />
        </button>
        <button className="list-row" data-testid="X10-bug" onClick={props.bug}>
          <span className="grow">
            <strong>오류 신고</strong>
            <small>약 알림·기록이 이상할 때 · 화면 사진을 붙일 수 있어요</small>
          </span>
          <Chev />
        </button>
      </div>
      <p className="sub">
        <LineIcon name="lock" />
        나만 봐요 · 1년 뒤 지워져요
      </p>
    </Screen>
  )
}

// ── X11 자주 묻는 질문

function useFaq(): Faq[] | null {
  const [items, setItems] = useState<Faq[] | null>(null)
  useEffect(() => {
    let live = true
    getSupport()
      .faq()
      .then((x) => live && setItems(x))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
  }, [])
  return items
}

export function FaqList(props: { onBack: () => void; query?: string; open: (id: string) => void; ask: () => void }) {
  const items = useFaq()
  const [cat, setCat] = useState<string>('all')
  const [q, setQ] = useState(props.query ?? '')
  const shown = items ? searchFaq(items, q, cat === 'all' ? null : cat) : []
  return (
    <Screen id="X11" title="자주 묻는 질문" onBack={props.onBack}>
      <input
        className="field"
        data-testid="X11-search"
        aria-label="낱말로 찾기"
        placeholder="낱말로 찾아요"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <CatChips screen="X11" options={[{ id: 'all', label: '전체' }, ...FAQ_CATS]} value={cat} onChange={setCat} />
      <div className="group">
        {items === null && <p className="sub pad">읽는 중…</p>}
        {items !== null && shown.length === 0 && (
          <p className="sub pad" data-testid="X11-empty">
            {items.length ? '맞는 질문이 없어요' : '아직 자주 묻는 질문이 없어요'}
          </p>
        )}
        {shown.map((f) => (
          <button key={f.id} className="list-row" data-testid={`X11-item-${f.id}`} onClick={() => props.open(f.id)}>
            <span className="grow">{f.question}</span>
            <Chev />
          </button>
        ))}
      </div>
      <button className="btn text" data-testid="X11-ask" onClick={props.ask}>
        찾는 게 없나요? 묻고 답하기 ›
      </button>
    </Screen>
  )
}

// ── X11a 질문 보기

const FAQ_TO_BUG: Record<string, string> = { alarm: 'alarm', record: 'record', family: 'family' }

export function FaqView(props: {
  id: string
  onBack: () => void
  alarm: () => void
  ask: () => void
  bug: (category: string) => void
}) {
  const items = useFaq()
  const f = items?.find((x) => x.id === props.id)
  const [voted, setVoted] = useState<boolean | null>(null)
  const vote = (helpful: boolean) => {
    setVoted(helpful)
    void getSupport().feedback(props.id, helpful)
  }
  return (
    <Screen id="X11a" title="자주 묻는 질문" onBack={props.onBack}>
      {!f ? (
        <p className="sub">{items === null ? '읽는 중…' : '이 질문은 이제 없어요'}</p>
      ) : (
        <>
          <p className="sub">{catLabel('faq', f.category)}</p>
          <h2 className="q">{f.question}</h2>
          <div className="card" style={{ whiteSpace: 'pre-wrap' }} data-testid="X11a-answer">
            {f.answer}
          </div>
          {f.category === 'alarm' && (
            <button className="btn text" data-testid="X11a-alarm" onClick={props.alarm}>
              알림 설정 열기 ›
            </button>
          )}
          <p className="section">이 답이 도움이 됐나요?</p>
          {voted === null ? (
            <div className="row" style={{ gap: 8 }}>
              <button className="btn grow" data-testid="X11a-helpful" onClick={() => vote(true)}>
                도움이 됐어요
              </button>
              <button className="btn grow" data-testid="X11a-unhelpful" onClick={() => vote(false)}>
                안 됐어요
              </button>
            </div>
          ) : (
            <p className="sub" data-testid="X11a-voted">
              {voted ? '알려 줘서 고마워요' : '알려 줘서 고마워요. 답을 더 쉽게 고칠게요'}
            </p>
          )}
          <button className="btn text" data-testid="X11a-ask" onClick={props.ask}>
            그래도 모르겠어요 → 묻고 답하기 ›
          </button>
          <button
            className="btn text"
            data-testid="X11a-bug"
            onClick={() => props.bug(FAQ_TO_BUG[f.category] ?? 'other')}
          >
            {f.category === 'alarm' ? '설정해도 안 울려요' : '그래도 안 되면'} → 오류 신고 ›
          </button>
        </>
      )}
    </Screen>
  )
}

// ── X12 묻고 답하기 · 내가 보낸 것

export function AskList(props: {
  onBack: () => void
  kind?: TicketKind
  open: (t: Ticket) => void
  newAsk: () => void
  newBug: () => void
}) {
  const app = useApp()
  const [kind, setKind] = useState<TicketKind>(props.kind ?? 'question')
  const [items, setItems] = useState<Ticket[] | null>(null)
  useEffect(() => {
    let live = true
    getSupport()
      .list()
      .then((l) => live && setItems(l.items))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
  }, [app.tick])
  const of = (k: TicketKind) => (items ?? []).filter((t) => t.kind === k)
  const shown = of(kind)
  return (
    <Screen id="X12" title="묻고 답하기" onBack={props.onBack}>
      <div className="chips seg" role="tablist">
        {(['question', 'bug'] as const).map((k) => (
          <button
            key={k}
            role="tab"
            className={kind === k ? 'chip on' : 'chip'}
            aria-selected={kind === k}
            data-testid={`X12-tab-${k}`}
            onClick={() => setKind(k)}
          >
            {k === 'question' ? '문의' : '오류 신고'} {of(k).length}
          </button>
        ))}
      </div>
      <div className="group">
        {items === null && <p className="sub pad">읽는 중…</p>}
        {items !== null && shown.length === 0 && (
          <p className="sub pad" data-testid="X12-empty">
            {kind === 'question' ? '아직 보낸 문의가 없어요' : '아직 보낸 오류 신고가 없어요'}
          </p>
        )}
        {shown.map((t) => (
          <button key={t.id} className="list-row" data-testid={`X12-item-${t.id}`} onClick={() => props.open(t)}>
            <span className="grow">
              <strong>{t.title || `${catLabel(t.kind, t.category)} 신고${t.ref_no ? ` · ${t.ref_no}` : ''}`}</strong>
              <small>
                {catLabel(t.kind, t.category)} · {dayOf(t.created_at)}
              </small>
            </span>
            <span className={t.new_answer || t.status === 'answered' ? 'pill on' : 'pill'}>
              {t.pending ? '연결되면 보낼게요' : STATUS_LABEL[t.status]}
            </span>
          </button>
        ))}
      </div>
      <p className="sub">
        <LineIcon name="bell" />
        답이 오면 알려요
      </p>
      {kind === 'question' ? (
        <button className="btn primary" data-testid="X12-new" onClick={props.newAsk}>
          ＋ 새로 묻기
        </button>
      ) : (
        <button className="btn primary" data-testid="X12-new-bug" onClick={props.newBug}>
          ＋ 오류 신고
        </button>
      )}
    </Screen>
  )
}

// ── 사진 붙이기(3장 · 한 장 2MB 아래로 줄여서)

async function shrink(file: File): Promise<Photo | null> {
  const asData = () =>
    new Promise<string>((ok, no) => {
      const r = new FileReader()
      r.onload = () => ok(String(r.result))
      r.onerror = () => no(r.error)
      r.readAsDataURL(file)
    })
  try {
    const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(file) : null
    if (bitmap) {
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
      const c = document.createElement('canvas')
      c.width = Math.round(bitmap.width * scale)
      c.height = Math.round(bitmap.height * scale)
      c.getContext('2d')?.drawImage(bitmap, 0, 0, c.width, c.height)
      const url = c.toDataURL('image/jpeg', 0.72)
      if (url.startsWith('data:image/jpeg')) return { mime: 'image/jpeg', data: url.split(',')[1] }
    }
  } catch {
    /* 줄이지 못하면 그대로(크면 뺌) */
  }
  if (file.size > 2 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return null
  const url = await asData()
  return { mime: file.type, data: url.split(',')[1] }
}

function PhotoPick(props: { screen: string; photos: Photo[]; onChange: (p: Photo[]) => void; label: string }) {
  const [note, setNote] = useState('')
  return (
    <div>
      {/* 디자인 대조 G-2: 카메라 아이콘 칸(48) + 옆 설명, 글자는 세로 가운데 */}
      <label className="photo-pick" data-testid={`${props.screen}-photo`}>
        <Badge d={ICONS.camera} />
        <span className="grow">
          <strong>사진 붙이기</strong>
          <small>
            {props.label} · {props.photos.length}/{MAX_PHOTOS}
          </small>
        </span>
        <input
          type="file"
          accept="image/*"
          multiple
          hidden
          disabled={props.photos.length >= MAX_PHOTOS}
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])].slice(0, MAX_PHOTOS - props.photos.length)
            const got = (await Promise.all(files.map(shrink))).filter((x): x is Photo => x !== null)
            setNote(got.length < files.length ? '붙이지 못한 사진이 있어요(사진만 · 2MB 아래)' : '')
            props.onChange([...props.photos, ...got])
            e.target.value = ''
          }}
        />
      </label>
      {props.photos.length > 0 && (
        <button className="btn text" onClick={() => props.onChange([])}>
          사진 빼기
        </button>
      )}
      {note && <p className="sub">{note}</p>}
    </div>
  )
}

/** 이 사람 · 가족의 이름 · 병명 · 약 이름(폰 안 낱말 목록 — 서버로 보내지 않음) */
function usePrivateWords(): string[] {
  const app = useApp()
  const meds = useRows('medication', {})
  return useMemo(() => {
    const out: string[] = []
    for (const p of app.persons) {
      out.push(String(p.display_name ?? ''))
      for (const c of String(p.conditions ?? '').split(/[,·\n]/)) out.push(c)
    }
    for (const m of meds) out.push(String(m.name ?? ''))
    return out.filter((w) => w.trim().length >= 2)
  }, [app.persons, meds])
}

function BodyField(props: { screen: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  const words = usePrivateWords()
  return (
    <>
      <textarea
        className="field"
        id={`${props.screen}-body`}
        rows={5}
        maxLength={MAX_BODY}
        data-testid={`${props.screen}-body`}
        aria-label="내용"
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <p className="sub" style={{ textAlign: 'right' }}>
        {props.value.length} / 1,000
      </p>
      {hasPrivateWord(props.value, words) && (
        <p className="sub" data-testid={`${props.screen}-private`}>
          이름 · 병명 · 약 이름은 꼭 필요할 때만 적어요
        </p>
      )}
    </>
  )
}

// ── X12a 새로 묻기

export function AskNew(props: { onBack: () => void; sent: (t: Ticket) => void }) {
  const [cat, setCat] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ok = Boolean(cat && body.trim())
  return (
    <Screen
      id="X12a"
      title="새로 묻기"
      onBack={props.onBack}
      footer={
        <Next
          label="보내기"
          testid="send"
          ask
          disabled={!ok || busy}
          why={ok ? undefined : !cat ? '분류를 골라 주세요' : '내용을 적어 주세요'}
          focus={!cat ? 'X12a-cat' : 'X12a-body'}
          onClick={async () => {
            setBusy(true)
            setErr('')
            try {
              const t = await getSupport().create({
                id: newUuid(),
                message_id: newUuid(),
                kind: 'question',
                category: cat!,
                title: title.trim() || undefined,
                body: body.trim(),
                attachments: photos,
              })
              props.sent(t)
            } catch {
              setErr('보내지 못했어요. 내용을 줄이거나 사진을 빼고 다시 눌러 주세요')
            } finally {
              setBusy(false)
            }
          }}
        />
      }
    >
      <p className="section">무엇에 대해 물어요?</p>
      <CatChips screen="X12a" options={QUESTION_CATS} value={cat} onChange={setCat} />
      <p className="section">제목</p>
      <input
        className="field"
        data-testid="X12a-title"
        aria-label="제목"
        maxLength={60}
        placeholder="예) 약 알림 소리를 바꾸고 싶어요"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <p className="section">물어볼 내용</p>
      <BodyField
        screen="X12a"
        value={body}
        onChange={setBody}
        placeholder="어떤 화면에서 무엇을 하려고 했는지 적어 주세요"
      />
      <PhotoPick screen="X12a" photos={photos} onChange={setPhotos} label="화면 사진 · 선택" />
      <SupportServerNote screen="X12a" />
      {/* 의료 판단 안내 띠는 늘 보임 */}
      <div className="notice-band prep" role="note" data-testid="X12a-medical">
        <strong>약을 끊거나 바꾸는 건 답할 수 없어요</strong>
        <span className="sub">몸이나 약에 대한 판단은 의료진과 상담해 주세요</span>
      </div>
      {err && <p className="notice">{err}</p>}
    </Screen>
  )
}

// ── X12b 문의 보기

export function AskView(props: { id: string; onBack: () => void; alarm: () => void }) {
  const app = useApp()
  const [t, setT] = useState<TicketDetail | null | undefined>(undefined)
  const [more, setMore] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    getSupport()
      .get(props.id)
      .then((x) => live && setT(x))
      .catch(() => live && setT(null))
    return () => {
      live = false
    }
  }, [props.id, app.tick])
  if (t === undefined)
    return (
      <Screen id="X12b" title="묻고 답하기" onBack={props.onBack}>
        <p className="sub">읽는 중…</p>
      </Screen>
    )
  if (t === null)
    return (
      <Screen id="X12b" title="묻고 답하기" onBack={props.onBack}>
        <p className="sub">이 문의를 열 수 없어요. 연결되면 다시 열어 주세요</p>
      </Screen>
    )
  const answered = t.messages.some((m) => m.author === 'operator')
  const closed = t.status === 'resolved'
  return (
    <Screen id="X12b" title={t.kind === 'bug' ? '오류 신고' : '묻고 답하기'} onBack={props.onBack}>
      <p className="sub">
        {catLabel(t.kind, t.category)} · {dayOf(t.created_at)}
        {t.ref_no ? ` · ${t.ref_no}` : ''}
      </p>
      {t.title && <h2 className="q">{t.title}</h2>}
      {t.messages.map((m) => (
        <div key={m.id} className={m.author === 'user' ? 'bubble me' : 'bubble'} data-testid={`X12b-msg-${m.author}`}>
          {m.author === 'operator' && <span className="sub">다나 운영팀</span>}
          <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
          <span className="sub">
            {dayOf(m.created_at)} {hhmm(m.created_at)}
          </span>
        </div>
      ))}
      <p className="sub" data-testid="X12b-status">
        {t.pending ? '연결되면 보낼게요' : STATUS_LABEL[t.status]}
      </p>
      {(t.fixes ?? []).map((f, i) => (
        <div key={i} className="notice-band" role="note" data-testid={`X12b-fix-${i}`}>
          <strong>고쳤어요</strong>
          <span>{f.summary}</span>
          <span className="sub">
            {dayOf(f.fixed_at)} {hhmm(f.fixed_at)}
            {f.deploy_ver ? ` · ${f.deploy_ver}판` : ''}
          </span>
        </div>
      ))}
      {answered && t.category === 'alarm' && (
        <button className="btn text" onClick={props.alarm}>
          알림 설정 열기 ›
        </button>
      )}
      {more !== null && (
        <>
          <BodyField screen="X12b" value={more} onChange={setMore} placeholder="더 묻고 싶은 것을 적어 주세요" />
          <button
            className="btn primary"
            data-testid="X12b-more-send"
            disabled={!more.trim() || busy}
            onClick={async () => {
              setBusy(true)
              const d = await getSupport()
                .more(t.id, more.trim())
                .catch(() => null)
              setBusy(false)
              if (d) {
                setT(d)
                setMore(null)
              }
            }}
          >
            보내기
          </button>
        </>
      )}
      {!t.pending && more === null && (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn grow" data-testid="X12b-more" onClick={() => setMore('')}>
            더 묻기
          </button>
          {!closed && (
            <button
              className="btn primary grow"
              data-testid="X12b-resolve"
              onClick={async () => {
                await getSupport()
                  .resolve(t.id)
                  .catch(() => undefined)
                app.bump()
                props.onBack()
              }}
            >
              해결됐어요
            </button>
          )}
        </div>
      )}
    </Screen>
  )
}

// ── X13 오류 신고

function useAppVersion(): { app: string | null; web: string | null } {
  const [v, setV] = useState<{ app: string | null; web: string | null }>({
    app: null,
    web: COMMIT ? `web ${COMMIT}` : null,
  })
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    DanaCore.appInfo()
      .then((i) =>
        setV({
          app: `앱 ${i.native} · 화면 ${i.web}`,
          web: COMMIT ? (i.web ? `web ${COMMIT}` : `APK 안 ${COMMIT}`) : null,
        }),
      )
      .catch(() => undefined)
  }, [])
  return v
}

function InfoSwitch(props: { id: string; title: string; value: string; on: boolean; toggle: () => void }) {
  return (
    <button
      className="list-row"
      role="switch"
      aria-checked={props.on}
      data-testid={`X13-info-${props.id}`}
      onClick={props.toggle}
    >
      <span className="grow">
        <strong>{props.title}</strong>
        <small>{props.on ? props.value || '알 수 없음' : '보내지 않아요'}</small>
      </span>
      {/* 디자인 대조 G-3: 앱 공통 켜고 끄기 스위치 */}
      <span className={props.on ? 'switch on' : 'switch'} aria-hidden />
    </button>
  )
}

export function BugReport(props: { onBack: () => void; category?: string; note?: string; sent: (t: Ticket) => void }) {
  const app = useApp()
  const kid = app.persons.find((p) => p.phone_kind === 'child' && p.id !== app.me)
  const [cat, setCat] = useState<string | null>(props.category ?? null)
  const [device, setDevice] = useState<'this' | 'child'>('this')
  const [body, setBody] = useState(props.note ? `${props.note}\n` : '')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [info, setInfo] = useState({ app: true, device: true, time: true, trail: true })
  // R-1220-04: 최근 약 시각 · 일정 바뀐 기록(시각 · 칸 · 날짜만, 이 폰에만 있던 것)
  const trail = useMemo(() => recentChanges(), [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ver = useAppVersion()
  const dev = useMemo(() => deviceFromUa(typeof navigator !== 'undefined' ? navigator.userAgent : ''), [])
  const now = new Date()
  const ok = Boolean(cat && body.trim())
  return (
    <Screen
      id="X13"
      title="오류 신고"
      onBack={props.onBack}
      footer={
        <Next
          label="신고 보내기"
          testid="send"
          ask
          disabled={!ok || busy}
          why={ok ? undefined : !cat ? '분류를 골라 주세요' : '내용을 적어 주세요'}
          focus={!cat ? 'X13-cat' : 'X13-body'}
          onClick={async () => {
            setBusy(true)
            setErr('')
            try {
              const t = await getSupport().create({
                id: newUuid(),
                message_id: newUuid(),
                kind: 'bug',
                category: cat!,
                body: body.trim(),
                target_device: kid ? device : 'this',
                attachments: photos,
                device_info: {
                  app_ver: info.app ? ver.app : null,
                  web_ver: info.app ? ver.web : null,
                  model: info.device ? dev.model : null,
                  os: info.device ? dev.os : null,
                  sent_at: info.time ? new Date().toISOString() : null,
                  ...(info.trail && trail.length ? { trail } : {}),
                },
              })
              props.sent(t)
            } catch {
              setErr('보내지 못했어요. 내용을 줄이거나 사진을 빼고 다시 눌러 주세요')
            } finally {
              setBusy(false)
            }
          }}
        />
      }
    >
      <p className="section">무엇이 이상해요?</p>
      <CatChips screen="X13" options={BUG_CATS} value={cat} onChange={setCat} />
      {kid && (
        <>
          <p className="section">어느 폰이에요?</p>
          <div className="chips" role="group">
            {(['this', 'child'] as const).map((d) => (
              <button
                key={d}
                className={device === d ? 'chip on' : 'chip'}
                aria-pressed={device === d}
                data-testid={`X13-device-${d}`}
                onClick={() => setDevice(d)}
              >
                {d === 'this' ? '이 폰' : `${String(kid.display_name)} 폰`}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="section">무슨 일이 있었나요?</p>
      <BodyField screen="X13" value={body} onChange={setBody} placeholder="예) 아침 8:00 알림이 안 울렸어요" />
      <PhotoPick screen="X13" photos={photos} onChange={setPhotos} label="화면 사진 · 선택" />
      <p className="section">함께 보낼 정보 · 끌 수 있어요</p>
      <div className="group">
        <InfoSwitch
          id="app"
          title="앱 · 화면 판"
          value={[ver.app, ver.web].filter(Boolean).join(' · ')}
          on={info.app}
          toggle={() => setInfo({ ...info, app: !info.app })}
        />
        <InfoSwitch
          id="device"
          title="폰"
          value={[dev.model, dev.os].filter(Boolean).join(' · ')}
          on={info.device}
          toggle={() => setInfo({ ...info, device: !info.device })}
        />
        <InfoSwitch
          id="time"
          title="보낸 시각"
          value={`${monthDay(localDay(now.toISOString()))} ${hhmm(now.toISOString())}`}
          on={info.time}
          toggle={() => setInfo({ ...info, time: !info.time })}
        />
        {trail.length > 0 && (
          <InfoSwitch
            id="trail"
            title="최근 약 시각 바뀐 기록"
            value={`${trail.length}건 · 시각 · 날짜만`}
            on={info.trail}
            toggle={() => setInfo({ ...info, trail: !info.trail })}
          />
        )}
      </div>
      <p className="sub" data-testid="X13-no-health">
        건강 기록 · 약 이름 · 병 이름은 보내지 않아요.
      </p>
      <SupportServerNote screen="X13" />
      {err && <p className="notice">{err}</p>}
    </Screen>
  )
}

// ── X13a 신고를 받았어요

export function BugDone(props: { ticket: Ticket; onOk: () => void; list: () => void }) {
  const app = useApp()
  const t = props.ticket
  const kid = app.persons.find((p) => p.phone_kind === 'child' && p.id !== app.me)
  const step = t.status === 'received' ? 0 : t.status === 'checking' ? 1 : 2
  const steps: ReactNode[] = [`받음 · ${hhmm(t.created_at)}`, '확인 중', '고침 또는 답함']
  return (
    <Screen id="X13a" title="오류 신고" onBack={props.onOk}>
      {t.pending ? (
        <p className="notice" data-testid="X13a-pending">
          연결되면 보낼게요. 보낸 뒤 접수 번호가 생겨요 · {catLabel('bug', t.category)}
        </p>
      ) : (
        // 디자인 대조 G-4: 진한 카드 — 큰 번호 + 분류 · 폰 · 시각
        <div className="ref-card" data-testid="X13a-card">
          <small>접수 번호</small>
          <strong data-testid="X13a-ref">{t.ref_no}</strong>
          <small>
            {catLabel('bug', t.category)} ·{' '}
            {t.target_device === 'child' && kid ? `${String(kid.display_name)} 폰` : '이 폰'} · {dayOf(t.created_at)}{' '}
            {hhmm(t.created_at)}
          </small>
        </div>
      )}
      <ol className="group steps">
        {steps.map((s, i) => (
          <li
            key={i}
            // G-4: 지난 단계는 채운 점, 다음에 올 단계는 진한 링, 남은 단계는 옅은 링
            className={i === step ? 'on done' : i < step ? 'done' : i === step + 1 ? 'upcoming' : ''}
            aria-current={i === step ? 'step' : undefined}
          >
            {s}
          </li>
        ))}
      </ol>
      {t.category === 'alarm' && (
        <div className="notice-band prep" role="note">
          <strong>약 알림 문제는 바로 확인해요</strong>
          <span className="sub">그동안은 약 시간에 직접 대화방을 열어 적어 주세요</span>
        </div>
      )}
      <button className="btn text" data-testid="X13a-list" onClick={props.list}>
        보낸 신고 보기 ›
      </button>
      <button className="btn primary" data-testid="X13a-ok" onClick={props.onOk}>
        확인
      </button>
    </Screen>
  )
}

// ── '문제 알리기 ›'(서버 오류 안내 · 알림 막힘 안내 아래): 셸이 받아 X13을 연다

export function reportProblem(category: string, note?: string): void {
  window.dispatchEvent(new CustomEvent('dana:report', { detail: { category, note } }))
}

/** 지금 화면 ID(맨 위 화면 틀의 이름표) */
function currentScreen(): string {
  const all = document.querySelectorAll('[data-testid^="screen-"]')
  const last = all[all.length - 1]
  return last ? String(last.getAttribute('data-testid')).slice(7) : ''
}

export function ReportLink(props: { category: string }) {
  const app = useApp()
  const { on } = useSupportState()
  const tid = useTestId('report')
  if (!on || !app.me) return null
  return (
    <button
      className="btn text"
      data-testid={tid}
      onClick={() => {
        const screen = currentScreen()
        reportProblem(props.category, screen ? `화면 ${screen}에서 생긴 일:` : undefined)
      }}
    >
      문제 알리기 ›
    </button>
  )
}

/** 서버 오류 안내(D-006 '잠시 뒤 다시 해 주세요') 아래에는 '문제 알리기 ›'(분류 '그 밖') */
export const SERVER_FAIL = '잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요'

/** 동의문구 v4.0 3장(§1-8): 동의를 거둔 상태에서도 문의 · 신고는 내가 보내는 것이라 서버로 간다 — 거둔 사람에게만 한 줄 */
function SupportServerNote(props: { screen: string }) {
  const app = useApp()
  const p = usePause(app.me)
  if (!p.stopped) return null
  return (
    <p className="sub" data-testid={`${props.screen}-server`}>
      {p.withdrawn ? '동의를 취소한' : '동의하지 않은'} 상태여도 보내기를 누르면 적은 내용과 사진은 답을 드리려고 서버에
      보관돼요
    </p>
  )
}

export function FailNote(props: { text: string }) {
  return (
    <>
      <p className="notice">{props.text}</p>
      {props.text === SERVER_FAIL && <ReportLink category="other" />}
    </>
  )
}
