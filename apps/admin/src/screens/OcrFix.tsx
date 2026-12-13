import { useCallback, useEffect, useState } from 'react'
import {
  dictUrl,
  getFix,
  newDraft,
  publishTest,
  saveDraft,
  uploadEval,
  type EvalRun,
  type FixItem,
  type FixState,
} from '../api/a5'
import { AdminApiError } from '../api/client'
import { md, mdhm } from '../data/format'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'

const errWord = (e: unknown, fallback: string) => (e instanceof AdminApiError && e.info.message) || fallback
const KIND_WORD = { misread: '오인식 교정', check: '늘 확인' } as const
const DOES = {
  misread: "'혹시 ○○?' 제안만 (이름 자동 변경 안 함)",
  check: "맞아도 '확인 필요' → MN32에서 확인",
} as const

type Row = { kind: FixItem['kind']; read_text: string; item_seq: string; item_name?: string | null; memo: string }
const toRows = (items: FixItem[] = []): Row[] =>
  items.map((i) => ({ ...i, read_text: i.read_text ?? '', memo: i.memo ?? '' }))

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`)

/** 지표 한 줄: 지금 판 · 초안 · 판정(좋아짐 · 같음 · 나빠짐) */
function judge(base: number | null, next: number | null, better: 'up' | 'down' | 'none'): string {
  if (base === null || next === null) return '—'
  if (next === base) return '같음'
  if (better === 'none') return next > base ? `사용자 확인 ${next - base}개 늘어남` : `${base - next}개 줄어듦`
  const good = better === 'up' ? next > base : next < base
  return good ? '좋아짐' : '나빠짐'
}

/** ADM-F2-3 교정표 초안과 전후 비교(와이어프레임 v4.2 ②-3 · 희성님 12/13 A5 제안 1 · 2) */
export function OcrFix({ go }: { go: (to: string) => void }) {
  const [s, setS] = useState<FixState | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [ref, setRef] = useState('')
  const [dirty, setDirty] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    getFix()
      .then((x) => {
        setS(x)
        setRows(toRows(x.draft?.items))
        setRef(x.draft?.ref_ticket ?? '')
        setDirty(false)
      })
      .catch(() => setError('교정표를 읽지 못했어요'))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const act = async (f: () => Promise<unknown>, msg: string) => {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      await f()
      setDone(msg)
      load()
    } catch (e) {
      setError(errWord(e, '하지 못했어요'))
    } finally {
      setBusy(false)
    }
  }

  const draft = s?.draft ?? null
  const live = s?.live ?? null
  const cmp = s?.compare ?? null
  const edit = (i: number, patch: Partial<Row>) => {
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
    setDirty(true)
  }

  if (s && !draft)
    return (
      <>
        <FixHead
          go={go}
          title="교정표"
          note={`지금 발행된 판 v${s.live_version}${live?.live_at ? ` (${md(live.live_at)})` : ''}`}
        />
        <section className="a-panel" aria-label="새 초안">
          {s.test ? (
            <>
              <h2 className="a-h2">v{s.test.version} 시험 가구에 발행됨</h2>
              <span className="a-sub">시험 가구 재시험 · 전체 적용 · 복원은 배포 화면에서 해요.</span>
              <Link className="a-btn-primary a-btn-block" to="/deploy" go={go}>
                배포 · 시험 가구 먼저 ›
              </Link>
            </>
          ) : (
            <>
              <h2 className="a-h2">새 초안 만들기</h2>
              <span className="a-sub">
                지금 발행된 판의 항목을 베껴 시작해요. 고치는 동안 폰은 지금 판을 그대로 써요.
              </span>
              <Reason value={reason} set={setReason} chips={['오류 신고 오인식', '실물 표본 오인식', '정기 점검']} />
              <button
                type="button"
                className="a-btn-primary a-btn-block"
                disabled={busy || !reason.trim()}
                onClick={() => act(() => newDraft(reason), '새 초안을 만들었어요.')}
              >
                초안 만들기
              </button>
            </>
          )}
          {error && <p className="a-error">{error}</p>}
        </section>
      </>
    )

  return (
    <>
      <FixHead
        go={go}
        title={draft ? `교정표 v${draft.version} 초안` : '교정표'}
        tag={draft ? '초안 · 발행 전' : undefined}
        note={s ? `지금 발행된 판 v${s.live_version}${live?.live_at ? ` (${md(live.live_at)})` : ''}` : undefined}
      />
      <section className="a-panel" aria-label="바뀐 항목">
        <div className="a-panel-head">
          <h2 className="a-h2">항목 {rows.length}개</h2>
          <div className="a-btns">
            <label className="a-field a-field-row">
              근거 문의
              <input
                className="a-input a-input-code"
                value={ref}
                placeholder="R-1207-03"
                onChange={(e) => {
                  setRef(e.target.value.toUpperCase())
                  setDirty(true)
                }}
              />
            </label>
            <button
              type="button"
              className="a-btn"
              onClick={() => {
                setRows((r) => [...r, { kind: 'misread', read_text: '', item_seq: '', memo: '' }])
                setDirty(true)
              }}
            >
              + 항목 더하기
            </button>
          </div>
        </div>
        <table className="a-table">
          <thead>
            <tr>
              <th>종류</th>
              <th>읽은 글</th>
              <th>이어 줄 품목</th>
              <th>폰에서 하는 일</th>
              <th>근거</th>
              <th>
                <span className="a-sr">빼기</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6}>항목이 없어요. 오인식 교정(읽은 글 → 품목)이나 늘 확인(품목)을 더해 주세요.</td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <select
                    className="a-select"
                    aria-label="종류"
                    value={r.kind}
                    onChange={(e) => edit(i, { kind: e.target.value as Row['kind'] })}
                  >
                    <option value="misread">{KIND_WORD.misread}</option>
                    <option value="check">{KIND_WORD.check}</option>
                  </select>
                </td>
                <td>
                  {r.kind === 'misread' ? (
                    <input
                      className="a-input"
                      aria-label="읽은 글"
                      value={r.read_text}
                      onChange={(e) => edit(i, { read_text: e.target.value })}
                    />
                  ) : (
                    <span className="a-sub">—</span>
                  )}
                </td>
                <td>
                  <input
                    className="a-input a-input-code"
                    aria-label="품목 번호"
                    value={r.item_seq}
                    onChange={(e) => edit(i, { item_seq: e.target.value.trim(), item_name: null })}
                  />
                  {r.item_name && <span className="a-cell-sub">{r.item_name}</span>}
                </td>
                <td>{DOES[r.kind]}</td>
                <td>
                  <input
                    className="a-input a-input-code"
                    aria-label="근거"
                    value={r.memo}
                    onChange={(e) => edit(i, { memo: e.target.value })}
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="a-btn a-btn-sm"
                    onClick={() => {
                      setRows((x) => x.filter((_, j) => j !== i))
                      setDirty(true)
                    }}
                  >
                    빼기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <span className="a-sub">
          교정표는 데이터라 이 화면에서 발행해요. 폰은 약 사전과 함께 받고, 판이 바뀌면 7일을 기다리지 않고 바로 받아요.
          &apos;함량 주의&apos;는 ER-16(함량 형제 → MN32)이 모든 약에 이미 하고 있어요.
        </span>
      </section>
      <Compare s={s} cmp={cmp} draftVersion={draft?.version ?? 0} dirty={dirty} done={load} />
      <div className="a-foot-row">
        <Reason value={reason} set={setReason} row chips={['같은 시험 자료 비교 통과', '오류 신고 재발 막기']} />
        <button
          type="button"
          className="a-btn-plain a-btn-pad"
          disabled={busy || !draft || !dirty}
          onClick={() =>
            act(
              () =>
                saveDraft(
                  rows.map((r) => ({
                    kind: r.kind,
                    read_text: r.kind === 'misread' ? r.read_text : null,
                    item_seq: r.item_seq,
                    memo: r.memo || null,
                  })),
                  ref.trim() || null,
                ),
              '초안을 저장했어요. 항목이 바뀌었으면 초안 판을 다시 채점해 올려 주세요.',
            )
          }
        >
          초안 저장
        </button>
        <button
          type="button"
          className="a-btn-primary a-btn-pad"
          disabled={busy || dirty || !cmp?.ok || !reason.trim()}
          onClick={() =>
            act(() => publishTest(reason), '시험 가구에 발행했어요. 배포 화면에서 재시험 뒤 전체에 적용해요.')
          }
        >
          시험 가구에 발행 ›
        </button>
      </div>
      {done && (
        <p className="a-done" role="status">
          {done}
        </p>
      )}
      {error && <p className="a-error">{error}</p>}
    </>
  )
}

function FixHead({ go, title, tag, note }: { go: (to: string) => void; title: string; tag?: string; note?: string }) {
  return (
    <header className="a-head-col">
      <Link className="a-back" to="/drugs" go={go}>
        ‹ 약 찾기 시험
      </Link>
      <div className="a-title-row">
        <h1 className="a-h1">{title}</h1>
        {tag && <span className="a-chip">{tag}</span>}
        {note && <span className="a-note">{note}</span>}
      </div>
    </header>
  )
}

/** 같은 시험 자료로 전후 비교: 사전(+교정표) 내려받기 → PC 채점기 → summary.json 올리기(숫자만) */
function Compare({
  s,
  cmp,
  draftVersion,
  dirty,
  done,
}: {
  s: FixState | null
  cmp: FixState['compare']
  draftVersion: number
  dirty: boolean
  done: () => void
}) {
  const [which, setWhich] = useState<'base' | 'new'>('new')
  const [dataset, setDataset] = useState('실물15+합성200')
  const [msg, setMsg] = useState<string | null>(null)
  const base = cmp?.base ?? null
  const next = cmp?.new ?? null
  const liveV = s?.live_version ?? 0
  const rowsOf: {
    label: string
    get: (r: EvalRun) => number | null
    show: (v: number | null) => string
    better: 'up' | 'down' | 'none'
    gate?: boolean
  }[] = [
    { label: '정확 일치율 (이름 · 함량까지)', get: (r) => r.name_exact, show: pct, better: 'up' },
    {
      label: '잘못 매칭 (다른 품목으로 확정)',
      get: (r) => r.wrong_match,
      show: (v) => String(v ?? '—'),
      better: 'down',
      gate: true,
    },
    { label: "'확인 필요' 표시 수", get: (r) => r.needs_check, show: (v) => String(v ?? '—'), better: 'none' },
    { label: '표시 없는 약 중 맞는 비율', get: (r) => r.sure_ok, show: pct, better: 'up' },
    { label: '사전에 없는 약을 맞춰 버림', get: (r) => r.fake_matched, show: (v) => String(v ?? '—'), better: 'down' },
  ]
  const upload = async (f: File | undefined) => {
    if (!f) return
    setMsg(null)
    try {
      const summary = JSON.parse(await f.text())
      await uploadEval(which === 'base' ? liveV : draftVersion, dataset.trim(), summary)
      setMsg('채점 결과를 올렸어요.')
      done()
    } catch (e) {
      setMsg(errWord(e, 'summary.json을 읽지 못했어요'))
    }
  }
  return (
    <section className="a-panel" aria-label="전후 비교">
      <div className="a-panel-head">
        <h2 className="a-h2">같은 시험 자료로 전후 비교</h2>
        <span className="a-note">
          {next
            ? `자료: ${next.dataset} · 사진 ${next.photos}장 · 약 ${next.ref_meds}개 · 채점 score.mts · ${mdhm(next.at)}`
            : '아직 채점 결과가 없어요'}
        </span>
      </div>
      <table className="a-table a-cmp">
        <thead>
          <tr>
            <th>지표</th>
            <th className="a-num">v{liveV} (지금)</th>
            <th className="a-num">v{draftVersion} 초안</th>
            <th>판정</th>
          </tr>
        </thead>
        <tbody>
          {rowsOf.map((m) => {
            const b = base ? m.get(base) : null
            const n = next ? m.get(next) : null
            const j = judge(b, n, m.better)
            return (
              <tr key={m.label} className={m.gate ? 'is-gate' : undefined}>
                <td>{m.label}</td>
                <td className="a-num">{m.show(b)}</td>
                <td className="a-num a-strong">{m.show(n)}</td>
                <td className={j === '좋아짐' ? 'a-res is-ok' : j === '나빠짐' ? 'a-res is-fail' : undefined}>
                  {j}
                  {m.gate && j !== '나빠짐' && j !== '—' ? ' · 발행 조건' : ''}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <span className="a-sub">
        발행 조건: 잘못 매칭이 늘지 않고, 정확 일치율이 {s?.exact_drop_max ?? 1}%p 넘게 떨어지지 않을 것. 어기면 발행
        버튼이 꺼져요.
        {cmp?.why === 'no_base' && ' 지금 판을 같은 자료 이름으로 채점한 결과가 없어요.'}
        {cmp?.why === 'no_new' && ' 초안 판을 채점한 결과가 없어요.'}
        {cmp?.why === 'worse' && ' 조건을 넘지 못했어요.'}
        {dirty && ' 저장하지 않은 항목이 있어요.'}
      </span>
      <div className="a-upload" aria-label="채점 결과 올리기">
        <span className="a-h3">채점</span>
        <a className="a-link-sm" href={dictUrl(String(liveV || 'none'))} download>
          ① 지금 판 사전 내려받기
        </a>
        <a className="a-link-sm" href={dictUrl('draft')} download>
          ① 초안 사전 내려받기
        </a>
        <span className="a-sub">② PC에서 parse --dict · score.mts</span>
        <select
          className="a-select"
          aria-label="어느 판 결과"
          value={which}
          onChange={(e) => setWhich(e.target.value as 'base' | 'new')}
        >
          <option value="new">초안 v{draftVersion} 결과</option>
          <option value="base">지금 v{liveV} 결과</option>
        </select>
        <input
          className="a-input a-input-code"
          aria-label="시험 자료 이름"
          value={dataset}
          onChange={(e) => setDataset(e.target.value)}
        />
        <label className="a-btn a-file">
          ③ summary.json 올리기
          <input
            className="a-sr"
            type="file"
            accept="application/json,.json"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
        </label>
        {msg && <span className="a-sub">{msg}</span>}
      </div>
    </section>
  )
}
