/**
 * 오류 접수 방(B4 v4.119 C13 · C13p · C13a · C13b · C13r · C13c · C13u · C13v, 명세 v4.122, FR-COM-033 · 034).
 * 도움·문의 › 오류 신고(X13)와 같은 접수를 대화처럼 보이고, 여기서도 보내고 이어 적는다. 사람마다 따로라 가족에게 안 보인다.
 * 글마다 폰 기종 · 안드로이드 · 앱과 화면 판을 함께 보낸다(말풍선에는 안 보인다).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { now } from '../app/clock'
import { useApp } from '../app/context'
import { useSeen } from '../app/openTarget'
import { hhmm, localDay, monthDay, todayIso } from '../app/time'
import { DanaCore } from '../bridge/core'
import { attach, isPhoto } from '../data/attach'
import { recentChanges } from '../data/changeLog'
import { doneWord, joinTarget, noteReports, stepOf, untestedAndroid } from '../data/reportRoom'
import { setting } from '../data/settings'
import {
  BUG_CATS,
  deviceFromUa,
  getSupport,
  type DeviceInfo,
  type FileInfo,
  type Message,
  type Photo,
  type TicketDetail,
  type TicketFix,
} from '../data/support'
import { openDownload } from '../data/update'
import { useOldApp, type UpdateKind } from '../data/updateNotice'
import { Attached, DocChip, LineSvg, PhotoView, srcOf } from '../ui/Attached'
import { Composer, DayLine } from '../ui/community/talk'
import { ICONS, Screen, Sheet } from '../ui/kit'
import { ReportFace } from '../ui/ReportFace'
import { Say } from '../ui/yeonami'
import { newUuid, useAppVersion } from './Help'
import { CIcon } from '../ui/colorIcons'

const DRAFT = 'dana.reportDraft'
/** '어디가 이상했나요?'를 물을 접수(방에서 새로 보낸 것) */
const ASK = 'dana.reportAsk'
const STILL = '아직 이상해요'
const DOWN = 'M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14'
const TURN = 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4h-4'

/** 다시 열어도 남는 글 한 줄(이 폰에만) */
function useKept(key: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => localStorage.getItem(key) ?? '')
  const save = useCallback(
    (next: string) => {
      setV(next)
      try {
        if (next) localStorage.setItem(key, next)
        else localStorage.removeItem(key)
      } catch {
        /* 자리가 없으면 이 화면에 있는 동안만 */
      }
    },
    [key],
  )
  return [v, save]
}

const dayText = (day: string) => (day === todayIso() ? `오늘 ${monthDay(day)}` : monthDay(day))
const whenText = (iso: string) => {
  const day = localDay(iso)
  return `${day === todayIso() ? '오늘' : monthDay(day)} ${hhmm(iso)}`
}

export function ReportRoom(props: { onBack: () => void }) {
  const { tick } = useApp()
  useSeen('seen_help')
  const [items, setItems] = useState<TicketDetail[] | null>(null)
  const [offline, setOffline] = useState(false)
  const [text, setText] = useKept(DRAFT)
  const [ask, setAsk] = useKept(ASK)
  const [files, setFiles] = useState<Photo[]>([])
  const [picking, setPicking] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  // 이어 적을 접수: undefined 저절로 정함 · null 새 접수(×를 누름) · id 카드를 눌러 고름
  const [chosen, setChosen] = useState<string | null | undefined>(undefined)
  const [clock, setClock] = useState(now)
  const photoInput = useRef<HTMLInputElement>(null)
  const docInput = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const ver = useAppVersion()
  const phone = useMemo(() => deviceFromUa(navigator.userAgent), [])

  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => void (live.current = false)
  }, [])
  const load = useCallback(async () => {
    const r = await getSupport().room()
    if (!live.current) return
    setItems(r.items)
    setOffline(!r.ok)
    setClock(now())
    if (r.ok) noteReports(r.items, true)
  }, [])
  useEffect(() => void load(), [load, tick])

  const count = (items ?? []).reduce((n, t) => n + 1 + t.messages.length + (t.fixes?.length ?? 0), 0)
  const list = items ?? []
  const target = list.find((t) => t.id === (chosen === undefined ? joinTarget(list, clock) : chosen))
  const old = useOldApp()
  // 열 때, 새 말이 생겼을 때, 위아래 줄이 끼어들어 자리가 줄었을 때 맨 아래로
  useLayoutEffect(() => void end.current?.scrollIntoView?.({ block: 'end' }), [count, files.length, target?.id, old])

  const info = (fresh: boolean): DeviceInfo => {
    const trail = fresh ? recentChanges() : []
    return {
      app_ver: ver.app,
      web_ver: ver.web,
      model: phone.model,
      os: phone.os,
      sent_at: new Date().toISOString(),
      ...(trail.length ? { trail } : {}),
    }
  }
  /** 보내는 일 하나를 하고 방을 다시 읽는다. 안 되면 적던 것은 그대로 두고 한 줄로 알린다 */
  async function run(work: () => Promise<unknown>, fail: string): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    setNote('')
    try {
      await work()
      await load()
      return true
    } catch {
      if (live.current) setNote(fail)
      return false
    } finally {
      if (live.current) setBusy(false)
    }
  }
  async function send() {
    const body = text.trim()
    const id = newUuid()
    const ok = await run(
      () =>
        target
          ? getSupport().say(target.id, { id, body, attachments: files, device_info: info(false) })
          : getSupport()
              .create({
                id,
                message_id: newUuid(),
                kind: 'bug',
                category: 'other',
                body,
                target_device: 'this',
                attachments: files,
                device_info: info(true),
              })
              .then(() => setAsk(id)),
      files.length
        ? '보내지 못했어요. 붙인 것을 줄이거나 연결된 뒤 다시 눌러 주세요'
        : '보내지 못했어요. 잠시 뒤 다시 눌러 주세요',
    )
    if (!ok || !live.current) return
    setText('')
    setFiles([])
    setChosen(undefined)
  }
  const add = async (input: HTMLInputElement) => {
    const picked = [...(input.files ?? [])]
    input.value = ''
    const r = await attach(files, picked)
    setFiles(r.list)
    setNote(r.note)
  }

  let day = ''
  const flow: ReactNode[] = []
  const at = (iso: string) => {
    const d = localDay(iso)
    if (d === day) return
    day = d
    flow.push(<DayLine key={`day-${flow.length}`}>{dayText(d)}</DayLine>)
  }
  for (const t of list) {
    const [first, ...rest] = t.messages
    if (first) {
      at(first.created_at)
      flow.push(<Line key={first.id} m={first} t={t} first />)
    }
    flow.push(
      <Card
        key={t.id}
        t={t}
        on={target?.id === t.id}
        onPick={() => setChosen(t.id)}
        onCategory={
          ask === t.id && t.status === 'received' && !t.pending
            ? (c) =>
                void run(() => getSupport().category(t.id, c), '바꾸지 못했어요. 잠시 뒤 다시 눌러 주세요').then(
                  (ok) => ok && setAsk(''),
                )
            : undefined
        }
      />,
    )
    const fixes = t.fixes ?? []
    const later: { at: string; m?: Message; fix?: TicketFix }[] = [
      ...rest.map((m) => ({ at: m.created_at, m })),
      ...fixes.map((fix) => ({ at: fix.fixed_at, fix })),
    ]
    later.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    for (const x of later) {
      at(x.at)
      if (x.m) flow.push(<Line key={x.m.id} m={x.m} t={t} />)
      if (x.fix)
        flow.push(
          <FixSay
            key={`${t.id}-${x.at}`}
            fix={x.fix}
            busy={busy}
            good={
              t.status === 'fixed' && x.fix === fixes[fixes.length - 1]
                ? () => void run(() => getSupport().resolve(t.id), '보내지 못했어요. 잠시 뒤 다시 눌러 주세요')
                : undefined
            }
            still={() =>
              void run(
                () => getSupport().say(t.id, { id: newUuid(), body: STILL, device_info: info(false) }),
                '보내지 못했어요. 잠시 뒤 다시 눌러 주세요',
              )
            }
          />,
        )
    }
  }

  return (
    <Screen
      id="C13"
      topClass="room"
      className="chat-screen"
      lead={<ReportFace />}
      title={
        <span className="room-title">
          <b>오류 접수</b>
          <small className="sub">나와 다나 운영팀만 봐요</small>
        </span>
      }
      onBack={props.onBack}
      head={<OldBar old={old} phone={phone} />}
      bottom={
        <div className="report-foot">
          {note && (
            <p className="report-note" role="alert" data-testid="C13-note">
              {note}
            </p>
          )}
          {target && (
            <div className="report-join" data-testid="C13-join">
              <span>
                <b>{target.ref_no ?? '방금 적은 접수'}</b>에 이어 적기
              </span>
              <button aria-label="이어 적기 그만두기" data-testid="C13-join-x" onClick={() => setChosen(null)}>
                ×
              </button>
            </div>
          )}
          {files.length > 0 && (
            <div className="report-tray" data-testid="C13a-tray">
              <Attached screen="C13a" list={files} onChange={setFiles} />
              <small>
                이름 · 주민번호가 보이면 가리고 올려 주세요 · {files.length}/{setting('support_file_max')}
              </small>
            </div>
          )}
          <Composer
            value={text}
            onChange={setText}
            onSend={() => void send()}
            placeholder="무엇이 이상했나요?"
            busy={busy}
            maxLength={setting('support_body_max')}
            onPlus={() => setPicking(true)}
            plusOpen={picking}
            plusLabel="사진이나 문서 붙이기"
            canSend={files.length > 0}
            sendIcon="up"
          />
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            data-testid="C13p-photo-input"
            onChange={(e) => void add(e.target)}
          />
          {/* 한글 문서는 폰이 종류를 몰라 고르는 창에서 흐려지므로 종류를 좁히지 않고 받은 뒤에 가린다 */}
          <input
            ref={docInput}
            type="file"
            multiple
            hidden
            data-testid="C13p-doc-input"
            onChange={(e) => void add(e.target)}
          />
        </div>
      }
    >
      <div className="chat-flow" data-testid="C13-flow">
        {items !== null && list.length === 0 && (
          <>
            <DayLine>{dayText(todayIso())}</DayLine>
            <Say>
              무엇이 이상했는지 적어 주세요.
              <br />
              화면 사진이 있으면 더 빨리 고쳐요.
            </Say>
            <p className="report-info">폰 기종과 앱 버전이 함께 전해져요</p>
          </>
        )}
        {flow}
        {offline && <p className="report-info">연결되면 새 소식을 받아요</p>}
        <div ref={end} />
      </div>
      {picking && (
        <Sheet title="" label="붙일 것 고르기" screenId="C13p" onClose={() => setPicking(false)}>
          {(
            [
              ['photo', 'image', '사진', '화면을 찍은 사진', photoInput],
              ['doc', 'doc', '문서', 'PDF · 한글 · 워드 · 엑셀 · 글 파일', docInput],
            ] as const
          ).map(([id, d, name, sub, input]) => (
            <button
              key={id}
              className="report-way"
              data-testid={`C13p-${id}`}
              onClick={() => {
                setPicking(false)
                input.current?.click()
              }}
            >
              <CIcon name={d} className="cic-32" />
              <span>
                <b>{name}</b>
                <small>{sub}</small>
              </span>
            </button>
          ))}
        </Sheet>
      )}
    </Screen>
  )
}

/** C13u 최신 앱이 아님 · C13v 시험하지 않은 안드로이드. 겹치면 옛 앱 안내만, 접수는 막지 않는다 */
function OldBar(props: { old: UpdateKind; phone: { model: string | null; os: string | null } }) {
  const { old } = props
  const android = untestedAndroid(props.phone)
  if (old)
    return (
      <div className="report-bar" role="status" data-testid={old === 'app' ? 'C13u' : 'C13u-web'}>
        <LineSvg d={old === 'app' ? DOWN : TURN} />
        <span className="grow">
          <b>{old === 'app' ? '최신 앱이 아니에요' : '최신 화면이 아니에요'}</b>
          {old === 'app' && <small>새 앱에서 이미 고쳤을 수 있어요</small>}
        </span>
        <button data-testid="C13u-go" onClick={() => (old === 'app' ? openDownload() : void DanaCore.restart())}>
          {old === 'app' ? '새 앱 받기' : '다시 열기'} ›
        </button>
      </div>
    )
  if (android === null) return null
  return (
    <div className="report-bar" role="status" data-testid="C13v">
      <LineSvg d={ICONS.info} />
      <span className="grow">
        <b>아직 시험하지 않은 안드로이드예요</b>
        <small>안드로이드 {android} · 접수는 그대로 돼요</small>
      </span>
    </div>
  )
}

/** 말 하나: 내 말은 오른쪽(붙인 것 → 글), 운영팀 말은 왼쪽 */
function Line(props: { m: Message; t: TicketDetail; first?: boolean }) {
  const { m, t, first } = props
  if (m.author === 'operator')
    return (
      <div className="say" data-testid="C13-team">
        <ReportFace />
        <div className="bubble">
          <small className="sub">다나 운영팀</small>
          <div className="report-text">{m.body}</div>
        </div>
      </div>
    )
  const files = (t.files ?? []).filter((f) => f.message_id === m.id || (first && !f.message_id))
  const shown = files.filter((f) => !f.purged)
  const photos = shown.filter((f) => isPhoto(f.mime))
  return (
    <div className="msg-row me" data-testid="C13-mine">
      <div className="bubble me">
        {photos.length > 0 && (
          <div className="report-shots">
            {photos.map((f) => (
              <SentPhoto key={f.id} ticket={t.id} file={f} />
            ))}
          </div>
        )}
        {shown
          .filter((f) => !isPhoto(f.mime))
          .map((f) => (
            <DocChip key={f.id} name={f.name ?? '문서'} size={f.size} />
          ))}
        {files.length > shown.length && <small className="sub">보관 기간이 지나 지웠어요</small>}
        {m.body && <div className="report-text">{m.body}</div>}
      </div>
      <span className="stamp">{m.pending ? '연결되면 보낼게요' : hhmm(m.created_at)}</span>
    </div>
  )
}

/** 한 번 받은 사진은 앱이 켜져 있는 동안 다시 받지 않는다 */
const got = new Map<string, string>()

function SentPhoto(props: { ticket: string; file: FileInfo }) {
  const { ticket, file } = props
  const [src, setSrc] = useState(() =>
    file.data ? srcOf({ mime: file.mime, data: file.data }) : (got.get(file.id) ?? null),
  )
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (src || !box.current) return
    let live = true
    const take = () =>
      void getSupport()
        .file(ticket, file.id)
        .then((p) => {
          if (!p) return
          got.set(file.id, srcOf(p))
          if (live) setSrc(srcOf(p))
        })
    if (typeof IntersectionObserver === 'undefined') take()
    // 화면에 보일 때 받는다(지난 접수의 사진까지 한꺼번에 받지 않게)
    const see =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((es) => {
            if (!es.some((e) => e.isIntersecting)) return
            see?.disconnect()
            take()
          })
    see?.observe(box.current)
    return () => {
      live = false
      see?.disconnect()
    }
  }, [src, ticket, file.id])
  return (
    <>
      <button
        ref={box}
        className="report-shot"
        aria-label="보낸 사진 크게 보기"
        disabled={!src}
        onClick={() => setOpen(true)}
      >
        {src && <img src={src} alt="" />}
      </button>
      {open && src && <PhotoView src={src} onClose={() => setOpen(false)} />}
    </>
  )
}

/** 접수 카드: 번호 · 시각 · 세 단계. 누르면 이 접수에 이어 적는다 */
function Card(props: { t: TicketDetail; on: boolean; onPick: () => void; onCategory?: (c: string) => void }) {
  const { t } = props
  const step = stepOf(t)
  return (
    <div className={props.on ? 'report-card on' : 'report-card'} data-testid={`C13-card-${t.id}`}>
      <button className="rc-head" aria-pressed={props.on} onClick={props.onPick}>
        <span className="rc-top">
          <b>{t.ref_no ?? '연결되면 보낼게요'}</b>
          <small>{whenText(t.created_at)}</small>
        </span>
        {!t.pending && (
          <span className="rc-steps">
            {['접수됨', '확인 중', step === 2 ? doneWord(t) : '고쳤어요'].map((w, i) => (
              <span key={i} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}>
                <i />
                {w}
              </span>
            ))}
          </span>
        )}
      </button>
      {props.onCategory && (
        <div className="rc-cats" role="group" aria-label="어디가 이상했나요?">
          <small>어디가 이상했나요? 안 골라도 돼요</small>
          <div>
            {BUG_CATS.map((c) => (
              <button key={c.id} data-testid={`C13b-cat-${c.id}`} onClick={() => props.onCategory?.(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** 고친 소식. good이 있으면(아직 닫지 않은 마지막 고침) 어땠는지 묻는다 */
function FixSay(props: { fix: TicketFix; busy: boolean; good?: () => void; still: () => void }) {
  const at = props.fix.fixed_at
  return (
    <div data-testid="C13c-fix">
      <Say>
        <strong className="sc-q">고쳤어요</strong>
        <div className="report-text">{props.fix.summary}</div>
        <small className="sub">
          {monthDay(localDay(at))} {hhmm(at)}부터 적용
        </small>
        {props.good && (
          <div className="report-ask">
            <button className="btn primary" data-testid="C13c-good" disabled={props.busy} onClick={props.good}>
              잘 돼요
            </button>
            <button className="btn" data-testid="C13c-still" disabled={props.busy} onClick={props.still}>
              {STILL}
            </button>
          </div>
        )}
      </Say>
    </div>
  )
}
