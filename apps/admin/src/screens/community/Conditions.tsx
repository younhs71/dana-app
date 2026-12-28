import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getLists,
  importConditions,
  mergeCondition,
  openBoard,
  saveBoard,
  saveCondGroup,
  saveCondition,
  type Band,
  type Board,
  type BoardIn,
  type Care,
  type CondGroup,
  type CondGroupIn,
  type Condition,
  type ConditionIn,
  type Grade,
  type GroupKind,
  type ImportResult,
  type Lists,
  type Usage,
} from '../../api/community'
import { Reason } from '../../shell/Reason'
import { SortTable } from '../../shell/SortTable'
import { Head } from '../Head'
import { Said } from './Said'
import { TABS, useAct } from './shared'

const BAND: Record<Band, string> = { kid: '아이 · 청소년', adult: '어른', elder: '어르신' }
const SECTION = { care: '치료 상황', body: '아픈 곳' } as const
const ASK = { none: '묻지 않음', care: '치료 중 · 마침', late: '지금도 챙기는 것' } as const
const CARE: Record<Care, string> = { any: '모두', active: '치료 중', after: '치료 마침' }
const USAGE: Record<Usage, string> = { pick: '고르는 이름', search: '찾기 전용' }
const BANDS = Object.keys(BAND) as Band[]

type View = 'condition' | 'group' | 'board'
const VIEWS: { key: View; label: string }[] = [
  { key: 'condition', label: '병 이름' },
  { key: 'group', label: '병 고르기 묶음' },
  { key: 'board', label: '모임이 보일 병' },
]
const words = (text: string) =>
  text
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)
const wants = (b: Board) => b.groups.reduce((n, g) => n + g.want, 0)
const isOpen = (b: Board) => b.groups.some((g) => g.status === 'open')

const EMPTY: ConditionIn = {
  name: '',
  group_ids: [],
  aliases: [],
  broad: [],
  usage: 'pick',
  grade: null,
  official_url: '',
  published: true,
}

type EditProps = { lists: Lists; act: ReturnType<typeof useAct<Lists>>['act']; busy: boolean }

function ConditionEdit({
  lists,
  act,
  busy,
  now,
  done,
  go,
}: EditProps & { now: Condition | null; done: () => void; go: (to: string) => void }) {
  const [edit, setEdit] = useState<ConditionIn>(() => now ?? EMPTY)
  const [broad, setBroad] = useState(() => (now?.broad ?? []).join(', '))
  const [alias, setAlias] = useState(() => (now?.aliases ?? []).join(', '))
  const [into, setInto] = useState('')
  const [reason, setReason] = useState('')
  const toggle = (id: string) =>
    setEdit((e) => ({
      ...e,
      group_ids: e.group_ids.includes(id) ? e.group_ids.filter((x) => x !== id) : [...e.group_ids, id],
    }))
  const save = async (published: boolean) => {
    const { name, group_ids, usage, grade, official_url } = edit
    const body = { name, group_ids, aliases: words(alias), broad: words(broad), usage, grade, official_url, published }
    const said = published ? '저장했어요. 폰이 다음에 목록을 받을 때 보여요.' : '숨겼어요. 이미 고른 사람은 그대로예요.'
    if (await act(() => saveCondition(now?.id ?? null, body), said)) done()
  }
  return (
    <>
      <h2 className="a-h2">{now ? now.name : '새 병 이름'}</h2>
      {now && <p className="a-note">모임 요청 {now.waiting}명</p>}
      <label className="a-field">
        병 이름
        <input
          className="a-input"
          maxLength={60}
          value={edit.name}
          onChange={(e) => setEdit({ ...edit, name: e.target.value })}
        />
      </label>
      <label className="a-field">
        찾는 말 (다른 이름 · 줄임말, 쉼표로 나눔)
        <textarea className="a-textarea a-textarea-sm" value={alias} onChange={(e) => setAlias(e.target.value)} />
      </label>
      <fieldset className="a-pick">
        <legend>들어갈 묶음 (여러 개)</legend>
        {lists.groups.map((g) => (
          <label key={g.id}>
            <input type="checkbox" checked={edit.group_ids.includes(g.id)} onChange={() => toggle(g.id)} />{' '}
            {BAND[g.band]} · {g.name}
          </label>
        ))}
        {lists.groups.length === 0 && <span className="a-note">묶음을 먼저 만들어 주세요</span>}
      </fieldset>
      <div className="a-btns">
        <button
          type="button"
          className="a-btn-primary a-btn-pad"
          disabled={busy || !edit.name.trim()}
          onClick={() => save(true)}
        >
          {now && !now.published ? '다시 보이기' : '저장'}
        </button>
        {now?.published && (
          <button type="button" className="a-btn-outline a-btn-pad" disabled={busy} onClick={() => save(false)}>
            숨기기
          </button>
        )}
      </div>
      {now && (
        <div className="a-field">
          <label className="a-field">
            다른 병 이름과 합치기
            <select className="a-select" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">남길 병 고르기</option>
              {lists.conditions
                .filter((c) => c.id !== now.id && !c.merged_into)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          {into && (
            <>
              <p className="a-warnbox">
                {now.name}은(는) 찾는 말로 남고, 이 병을 고른 사람은 남길 병으로 이어져요. 되돌리는 단추는 없어요.
              </p>
              <Reason value={reason} set={setReason} chips={['같은 병', '이름이 겹침']} />
              <button
                type="button"
                className="a-btn-outline a-btn-pad"
                disabled={busy || !reason.trim()}
                onClick={async () => {
                  if (await act(() => mergeCondition(now.id, into, reason), '합쳤어요.')) done()
                }}
              >
                합치기
              </button>
            </>
          )}
        </div>
      )}
      {now && (
        <details>
          <summary>등급 · 쓰임 · 넓은 말 · 코드</summary>
          <label className="a-field">
            넓은 말 (여러 병을 뜻해 후보로만 보임, 쉼표로 나눔)
            <textarea className="a-textarea a-textarea-sm" value={broad} onChange={(e) => setBroad(e.target.value)} />
          </label>
          <label className="a-field">
            쓰임
            <select
              className="a-select"
              value={edit.usage}
              onChange={(e) => setEdit({ ...edit, usage: e.target.value as Usage })}
            >
              {Object.entries(USAGE).map(([k, w]) => (
                <option key={k} value={k}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          {now.first_by_code ? (
            <p className="a-note">등급 첫째 · 이어진 코드에서 저절로 정해졌어요</p>
          ) : (
            <label className="a-field">
              등급 (이어진 코드가 없을 때)
              <select
                className="a-select"
                value={edit.grade ?? ''}
                onChange={(e) => setEdit({ ...edit, grade: (Number(e.target.value) || null) as Grade | null })}
              >
                <option value="">비움</option>
                <option value="1">첫째</option>
                <option value="2">둘째</option>
                <option value="3">셋째</option>
              </select>
            </label>
          )}
          <label className="a-field">
            공식 글 주소 (https://)
            <input
              className="a-input"
              type="url"
              maxLength={300}
              value={edit.official_url}
              onChange={(e) => setEdit({ ...edit, official_url: e.target.value })}
            />
          </label>
          <p className="a-note">
            이어진 코드 {now.codes}개 ·{' '}
            <button
              type="button"
              className="a-link a-link-btn"
              onClick={() => go(`/community/codes/${encodeURIComponent(now.id)}`)}
            >
              병 이름과 코드 잇기 ›
            </button>
          </p>
          <button
            type="button"
            className="a-btn-outline a-btn-pad"
            disabled={busy || !edit.name.trim()}
            onClick={() => save(now.published)}
          >
            이대로 저장
          </button>
        </details>
      )}
    </>
  )
}

function GroupEdit({ act, busy, now, done }: EditProps & { now: CondGroup | null; done: () => void }) {
  const [edit, setEdit] = useState<CondGroupIn>(
    () => now ?? { band: 'adult', section: 'care', name: '', hint: '', ask: 'none', order: 0, published: true },
  )
  const set = (patch: Partial<CondGroupIn>) => setEdit((e) => ({ ...e, ...patch }))
  const save = async (published: boolean) => {
    const { band, section, name, hint, ask, order } = edit
    const body = { band, section, name, hint, ask, order, published }
    if (await act(() => saveCondGroup(now?.id ?? null, body), published ? '저장했어요.' : '숨겼어요.')) done()
  }
  return (
    <>
      <h2 className="a-h2">{now ? now.name : '새 묶음'}</h2>
      <p className="a-note">묶음을 바꿔도 이미 고른 병과 들어간 모임은 그대로예요.</p>
      <label className="a-field">
        나이대
        <select className="a-select" value={edit.band} onChange={(e) => set({ band: e.target.value as Band })}>
          {BANDS.map((b) => (
            <option key={b} value={b}>
              {BAND[b]}
            </option>
          ))}
        </select>
      </label>
      <label className="a-field">
        갈래
        <select
          className="a-select"
          value={edit.section}
          onChange={(e) => set({ section: e.target.value as CondGroupIn['section'] })}
        >
          {Object.entries(SECTION).map(([k, w]) => (
            <option key={k} value={k}>
              {w}
            </option>
          ))}
        </select>
      </label>
      <label className="a-field">
        묶음 이름
        <input className="a-input" maxLength={40} value={edit.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <label className="a-field">
        작은 글 (없어도 됨)
        <input className="a-input" maxLength={120} value={edit.hint} onChange={(e) => set({ hint: e.target.value })} />
      </label>
      <label className="a-field">
        고른 뒤 함께 묻는 것
        <select
          className="a-select"
          value={edit.ask}
          onChange={(e) => set({ ask: e.target.value as CondGroupIn['ask'] })}
        >
          {Object.entries(ASK).map(([k, w]) => (
            <option key={k} value={k}>
              {w}
            </option>
          ))}
        </select>
      </label>
      <label className="a-field">
        순서 (작은 수가 위)
        <input
          className="a-input a-input-num"
          type="number"
          min={0}
          max={999}
          value={edit.order}
          onChange={(e) => set({ order: Number(e.target.value) })}
        />
      </label>
      <div className="a-btns">
        <button
          type="button"
          className="a-btn-primary a-btn-pad"
          disabled={busy || !edit.name.trim()}
          onClick={() => save(true)}
        >
          {now && !now.published ? '다시 보이기' : '저장'}
        </button>
        {now?.published && (
          <button type="button" className="a-btn-outline a-btn-pad" disabled={busy} onClick={() => save(false)}>
            숨기기
          </button>
        )}
      </div>
    </>
  )
}

const OPENS: { label: string; said: string; kinds: GroupKind[] }[] = [
  { label: '환우 모임 · 환우 가족 모임 열기', said: '두 모임을 열었어요.', kinds: ['patient', 'family'] },
  { label: '또래 모임(14~19살) 열기', said: '또래 모임을 열었어요.', kinds: ['peer'] },
]

function BoardEdit({ lists, act, busy, now, done }: EditProps & { now: Board | null; done: () => void }) {
  const [edit, setEdit] = useState<BoardIn>(() => now ?? { name: '', order: lists.boards.length, conditions: [] })
  const [reason, setReason] = useState('')
  const closed = OPENS.filter(
    (o) => !o.kinds.every((k) => now?.groups.some((g) => g.kind === k && g.status === 'open')),
  )
  // 고치던 것이 있으면 '모임 열기'를 감춘다(저장하지 않은 범위로 열리지 않게)
  const care = new Map(edit.conditions.map((c) => [c.condition_id, c.care]))
  const put = (id: string, value: Care | null) =>
    setEdit((e) => {
      const rest = e.conditions.filter((c) => c.condition_id !== id)
      return { ...e, conditions: value ? [...rest, { condition_id: id, care: value }] : rest }
    })
  /** 묶음 하나의 병을 한꺼번에 */
  const addGroup = (gid: string) =>
    setEdit((e) => {
      const have = new Set(e.conditions.map((c) => c.condition_id))
      const more = lists.conditions.filter((c) => c.group_ids.includes(gid) && !have.has(c.id))
      return {
        ...e,
        conditions: [...e.conditions, ...more.map((c) => ({ condition_id: c.id, care: 'any' as const }))],
      }
    })
  return (
    <>
      <h2 className="a-h2">{now ? now.name : '새 모임 범위'}</h2>
      <p className="a-note">여기 고른 병을 가진 사람에게 환우 모임과 환우 가족 모임이 보여요.</p>
      <label className="a-field">
        큰 묶음 이름 (모임 이름이 돼요)
        <input
          className="a-input"
          maxLength={60}
          value={edit.name}
          onChange={(e) => setEdit({ ...edit, name: e.target.value })}
        />
      </label>
      <label className="a-field a-field-row">
        순서 (작을수록 먼저 추천)
        <input
          className="a-input a-input-num"
          type="number"
          min={0}
          max={999}
          value={edit.order}
          onChange={(e) => setEdit({ ...edit, order: Number(e.target.value) })}
        />
      </label>
      <label className="a-field">
        묶음의 병을 한꺼번에 넣기
        <select className="a-select" value="" onChange={(e) => addGroup(e.target.value)}>
          <option value="">묶음 고르기</option>
          {lists.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {BAND[g.band]} · {g.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="a-pick">
        <legend>보일 병 {edit.conditions.length}개</legend>
        {lists.conditions
          .filter((c) => !c.merged_into)
          .map((c) => (
            <span key={c.id} className="a-pick-row">
              <label>
                <input
                  type="checkbox"
                  checked={care.has(c.id)}
                  onChange={(e) => put(c.id, e.target.checked ? 'any' : null)}
                />{' '}
                {c.name}
              </label>
              {care.has(c.id) && (
                <select
                  className="a-select"
                  aria-label={`${c.name} 치료 상황`}
                  value={care.get(c.id)}
                  onChange={(e) => put(c.id, e.target.value as Care)}
                >
                  {Object.entries(CARE).map(([k, w]) => (
                    <option key={k} value={k}>
                      {w}
                    </option>
                  ))}
                </select>
              )}
            </span>
          ))}
      </fieldset>
      <button
        type="button"
        className="a-btn-primary a-btn-pad"
        disabled={busy || !edit.name.trim()}
        onClick={async () => {
          const body = { name: edit.name, order: edit.order, conditions: edit.conditions }
          if (await act(() => saveBoard(now?.id ?? null, body), '저장했어요.')) done()
        }}
      >
        저장
      </button>
      {now && closed.length > 0 && now.conditions.length > 0 && edit === now && (
        <>
          <p className="a-warnbox">모임 스위치가 꺼져 있는 동안에는 시험 가구에만 보여요.</p>
          <Reason value={reason} set={setReason} chips={['시험 가구로 확인', '시범 모임']} />
          {closed.map((o) => (
            <button
              key={o.label}
              type="button"
              className="a-btn-dark a-btn-pad"
              disabled={busy || !reason.trim()}
              onClick={async () => {
                if (await act(() => openBoard(now.id, reason, o.kinds), o.said)) done()
              }}
            >
              {o.label}
            </button>
          ))}
        </>
      )}
    </>
  )
}

function Import({ act, busy, close }: Pick<EditProps, 'act' | 'busy'> & { close: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [csv, setCsv] = useState('')
  const [plan, setPlan] = useState<ImportResult | null>(null)
  const look = useAct<{ result: ImportResult }>((r) => setPlan(r.result))
  const read = async (f: File | undefined) => {
    setPlan(null)
    if (!f) return
    const text = await f.text()
    setCsv(text)
    await look.act(() => importConditions(text, true), '')
  }
  return (
    <section className="a-panel" aria-label="후보 csv 올리기">
      <h2 className="a-h2">후보 csv 올리기</h2>
      <p className="a-note">
        머리글: 나이대, 묶음, 병 이름, 함께 묻는 것, 찾는 말, 넓은 말, 등급, 쓰임, 모임. 없는 것만 더하고, 있는 것은
        고치거나 지우지 않아요.
      </p>
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv"
        aria-label="csv 파일"
        onChange={(e) => read(e.target.files?.[0])}
      />
      {plan && (
        <p className="a-warnbox">
          {plan.rows}줄을 읽었어요. 새 묶음 {plan.groups}개 · 새 병 {plan.conditions}개 · 묶음에 넣기 {plan.links}번 ·
          찾는 말 {plan.aliases}개 · 새 모임 {plan.boards}개(열지는 않아요)를 더해요.
        </p>
      )}
      <Said msg="" error={look.error} />
      <div className="a-btns">
        <button
          type="button"
          className="a-btn-primary a-btn-pad"
          disabled={busy || look.busy || !plan}
          onClick={async () => {
            const job = () => importConditions(csv, false).then((r) => r as Lists)
            if (await act(job, '올렸어요.')) close()
          }}
        >
          더하기
        </button>
        <button type="button" className="a-btn-outline a-btn-pad" onClick={close}>
          그만두기
        </button>
      </div>
    </section>
  )
}

/**
 * ADM-CMA3 모임 · 병 목록(관리자 와이어프레임 ⑯-4, 명세 v4.102). 병은 지우지 않고 숨기거나 합친다.
 * 병 고르기 묶음과 '모임이 보일 병'을 따로 둔다(희성님 12/27 16:11 틀) — 그림의 '비슷한 병'은 없앰(14:48).
 */
export function Conditions({ go }: { go: (to: string) => void }) {
  const [lists, setLists] = useState<Lists | null>(null)
  const [view, setView] = useState<View>('condition')
  const [picked, setPicked] = useState<string | null>(null)
  const [turn, setTurn] = useState(0)
  const [band, setBand] = useState<Band | ''>('')
  const [find, setFind] = useState('')
  const [usage, setUsage] = useState<Usage>('pick')
  const [upload, setUpload] = useState(false)
  const [failed, setFailed] = useState(false)
  const { busy, msg, error, act, clear } = useAct<Lists>(setLists)
  useEffect(() => {
    getLists()
      .then(setLists)
      .catch(() => setFailed(true))
  }, [])

  const nameOf = useMemo(() => new Map(lists?.groups.map((g) => [g.id, g])), [lists])
  const open = lists?.boards.filter(isOpen) ?? []
  const openIds = new Set(open.flatMap((b) => b.conditions.map((c) => c.condition_id)))
  const pick = (id: string | null) => {
    setPicked(id)
    setTurn((n) => n + 1)
    clear()
  }
  const show = (v: View) => {
    setView(v)
    pick(null)
  }
  /** 저장 뒤: 새로 만들던 것이면 빈 칸으로, 고치던 것이면 새 값으로 다시 */
  const done = () => setTurn((n) => n + 1)
  const state = (c: Condition) => (c.merged_into ? '합침' : c.published ? '보임' : '숨김')
  const q = find.replace(/\s/g, '').toLowerCase()
  // 찾기 전용 이름은 천 개가 넘는다 — 있을 때만 고르는 칸을 보이고, 처음에는 고르는 이름만 둔다
  const hidden = lists?.conditions.some((c) => c.usage === 'search')
  const rows = lists?.conditions.filter(
    (c) =>
      (!hidden || c.usage === usage) &&
      (!band || c.group_ids.some((g) => nameOf.get(g)?.band === band)) &&
      (!q || [c.name, ...c.aliases, ...c.broad].some((w) => w.replace(/\s/g, '').toLowerCase().includes(q))),
  )
  const props = lists && { lists, act, busy, done }
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="모임"
        note="병 목록은 앱의 병 고르기와 모임이 같이 써요"
        go={go}
        tabs={TABS('/community')}
      />
      <div className="a-grid4">
        {[
          ['병 고르기 묶음', lists?.groups.filter((g) => g.published).length],
          ['병 이름', lists?.conditions.filter((c) => c.published).length],
          ['열린 모임', open.reduce((n, b) => n + b.groups.filter((g) => g.status === 'open').length, 0)],
          ['모임 요청', lists?.conditions.reduce((n, c) => n + c.waiting, 0)],
        ].map(([label, n]) => (
          <div key={label} className="a-stat">
            <span className="a-stat-label">{label}</span>
            <span className="a-stat-num">{lists ? n : '—'}</span>
          </div>
        ))}
      </div>
      {failed && (
        <p className="a-error" role="alert">
          병 목록을 받지 못했어요
        </p>
      )}
      {upload && <Import act={act} busy={busy} close={() => setUpload(false)} />}
      <div className="a-cols">
        <section className="a-panel a-col" aria-label="목록">
          <div className="a-panel-head">
            <div className="a-btns" role="group" aria-label="볼 목록">
              {VIEWS.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  className="a-reason-chip"
                  aria-pressed={view === v.key}
                  onClick={() => show(v.key)}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <div className="a-btns">
              <button type="button" className="a-btn-outline a-btn-sm" onClick={() => setUpload((u) => !u)}>
                csv 올리기
              </button>
              <button type="button" className="a-btn-outline a-btn-sm" onClick={() => pick(null)}>
                새로 더하기
              </button>
            </div>
          </div>
          {view === 'condition' && (
            <>
              <div className="a-filters">
                <select
                  className="a-select"
                  aria-label="나이대"
                  value={band}
                  onChange={(e) => setBand(e.target.value as Band | '')}
                >
                  <option value="">나이대 모두</option>
                  {BANDS.map((b) => (
                    <option key={b} value={b}>
                      {BAND[b]}
                    </option>
                  ))}
                </select>
                {hidden && (
                  <select
                    className="a-select"
                    aria-label="쓰임"
                    value={usage}
                    onChange={(e) => setUsage(e.target.value as Usage)}
                  >
                    {Object.entries(USAGE).map(([k, w]) => (
                      <option key={k} value={k}>
                        {w}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  className="a-input"
                  aria-label="병 이름 · 찾는 말로 찾기"
                  placeholder="병 이름 · 찾는 말"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                />
              </div>
              <SortTable
                rows={rows}
                cols={[
                  { label: '병 이름', by: (c) => c.name },
                  { label: '묶음' },
                  { label: '찾는 말', by: (c) => c.aliases.length },
                  { label: '요청', by: (c) => c.waiting },
                  { label: '모임', by: (c) => Number(openIds.has(c.id)) },
                  { label: '상태', by: state },
                ]}
                status={state}
                empty="병 이름이 없어요. csv를 올리거나 새로 더해 주세요"
                emptyClass="a-empty"
              >
                {(c, _i, no) => (
                  <tr key={c.id} aria-selected={c.id === picked} className={c.published ? undefined : 'is-off-row'}>
                    {no}
                    <td>
                      {c.merged_into ? (
                        c.name
                      ) : (
                        <button type="button" className="a-link a-link-btn" onClick={() => pick(c.id)}>
                          {c.name}
                        </button>
                      )}
                    </td>
                    <td>
                      {c.group_ids
                        .map((g) => nameOf.get(g))
                        .filter((g) => g !== undefined)
                        .map((g) => `${BAND[g.band]} ${g.name}`)
                        .join(' · ') || '묶이지 않음'}
                    </td>
                    <td>{c.aliases.join(' · ') || '—'}</td>
                    <td>{c.waiting ? `${c.waiting}명` : '—'}</td>
                    <td>{openIds.has(c.id) ? <span className="a-chip is-ok">열림</span> : '없음'}</td>
                    <td>{state(c)}</td>
                  </tr>
                )}
              </SortTable>
            </>
          )}
          {view === 'group' && (
            <SortTable
              rows={lists?.groups}
              cols={[
                { label: '나이대', by: (g) => BANDS.indexOf(g.band) },
                { label: '갈래', by: (g) => SECTION[g.section] },
                { label: '묶음', by: (g) => g.name },
                { label: '함께 묻는 것', by: (g) => ASK[g.ask] },
                { label: '병', by: (g) => lists?.conditions.filter((c) => c.group_ids.includes(g.id)).length },
                { label: '순서', by: (g) => g.order },
              ]}
              status={(g) => (g.published ? '보임' : '숨김')}
              empty="묶음이 없어요"
              emptyClass="a-empty"
            >
              {(g, _i, no) => (
                <tr key={g.id} aria-selected={g.id === picked} className={g.published ? undefined : 'is-off-row'}>
                  {no}
                  <td>{BAND[g.band]}</td>
                  <td>{SECTION[g.section]}</td>
                  <td>
                    <button type="button" className="a-link a-link-btn" onClick={() => pick(g.id)}>
                      {g.name}
                    </button>
                  </td>
                  <td>{ASK[g.ask]}</td>
                  <td>{lists?.conditions.filter((c) => c.group_ids.includes(g.id)).length}개</td>
                  <td>{g.order}</td>
                </tr>
              )}
            </SortTable>
          )}
          {view === 'board' && (
            <SortTable
              rows={lists?.boards}
              cols={[
                { label: '큰 묶음', by: (b) => b.name },
                { label: '보일 병', by: (b) => b.conditions.length },
                { label: '알림 받기', by: wants },
                { label: '모임', by: (b) => Number(isOpen(b)) },
                { label: '순서', by: (b) => b.order },
              ]}
              status={(b) => (isOpen(b) ? '열림' : '준비')}
              empty="모임 범위가 없어요. 큰 묶음마다 하나씩 만들어 주세요"
              emptyClass="a-empty"
            >
              {(b, _i, no) => (
                <tr key={b.id} aria-selected={b.id === picked}>
                  {no}
                  <td>
                    <button type="button" className="a-link a-link-btn" onClick={() => pick(b.id)}>
                      {b.name}
                    </button>
                  </td>
                  <td>{b.conditions.length}개</td>
                  <td>{wants(b) ? `${wants(b)}명` : '—'}</td>
                  <td>{isOpen(b) ? <span className="a-chip is-ok">열림</span> : '준비'}</td>
                  <td>{b.order}</td>
                </tr>
              )}
            </SortTable>
          )}
          <p className="a-note">
            사용자가 적은 병 이름은 운영팀 화면에 나오지 않아요. 여기에는 사용자가 보낸 모임 요청 수만 와요.
          </p>
        </section>
        <section className="a-panel a-aside" aria-label="고치기">
          {props && view === 'condition' && (
            <ConditionEdit
              key={`${picked}-${turn}`}
              {...props}
              now={lists.conditions.find((c) => c.id === picked && !c.merged_into) ?? null}
              go={go}
            />
          )}
          {props && view === 'group' && (
            <GroupEdit key={`${picked}-${turn}`} {...props} now={lists.groups.find((g) => g.id === picked) ?? null} />
          )}
          {props && view === 'board' && (
            <BoardEdit key={`${picked}-${turn}`} {...props} now={lists.boards.find((b) => b.id === picked) ?? null} />
          )}
          <Said msg={msg} error={error} />
        </section>
      </div>
    </>
  )
}
