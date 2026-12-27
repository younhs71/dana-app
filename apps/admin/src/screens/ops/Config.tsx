import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import {
  addCode,
  getConfig,
  setCodeMeta,
  setCredit,
  setGroupMeta,
  setSetting,
  toggleCode,
  type CodeGroup,
  type CodeValue,
  type ConfigView,
  type SettingChange,
  type SettingField,
  type SettingRow,
} from '../../api/a6'
import { AdminApiError } from '../../api/client'
import { mdhm } from '../../data/format'
import { Head } from '../Head'
import { SortTable } from '../../shell/SortTable'
import { PlaceWords } from './PlaceWords'

const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const errText = (e: unknown) => (e instanceof AdminApiError ? e.info.message : '서버에 닿지 않아요')
// 코드 그룹 트리의 큰 갈래: 그룹 이름 앞부분(예: '약 묶음 · 종류'의 '약 묶음') → 갈래. 모르는 앞부분은 '기타'.
const BRANCH: Record<string, string> = {
  사람: '사람 · 기기',
  기기: '사람 · 기기',
  챙김: '함께하는 사람',
  초대: '함께하는 사람',
  동의: '함께하는 사람',
  '약 묶음': '약',
  약: '약',
  '복용 일정': '약',
  '약 바뀐 내용': '약',
  '복용 기록': '약',
  '복용 예외': '약',
  '필요할 때 약': '약',
  '아픈 곳 기록': '몸 · 생활 기록',
  '괜찮은 날': '몸 · 생활 기록',
  '건강 기록': '몸 · 생활 기록',
  '생활 시간': '몸 · 생활 기록',
  '바쁜 시간': '몸 · 생활 기록',
  대화방: '대화',
  대화: '대화',
  시나리오: '대화',
  문구: '대화',
  설정: '설정 · 알림',
  '알림 받기': '설정 · 알림',
  '지표 사건': '운영',
  '앱 정책': '운영',
}
const branchOf = (name: string) => BRANCH[name.split(' · ')[0]] ?? '기타'
const STATE_WORD: Record<CodeValue['state'], string> = { system: '앱 사용 중', reserved: '예약', hidden: '사용 안 함' }

/**
 * ADM-N11 코드 · 설정값 — 관리자 와이어프레임 v4.2 ⑪ + 희성님 12/20 10:55 카드 '앱 값은 잠그고 예약 등록'.
 * - 운영 값: 크레딧 잔액 손 입력(A6 제안 2).
 * - 설정값: 줄마다 한글 이름 · 설명 · 쓰이는 곳을 고침. 서버 숫자 4개(초대 링크 · 코드 · 옮기기 · 틀림)는 저장 전 확인 뒤 바로 반영.
 * - 공통 코드: 값마다 한글 메타. 앱이 쓰는 값은 잠금(메타만, 저장 전 확인), 새 값은 '예약' 등록 · 숨기기(지우지 않음).
 */
export function Config({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<ConfigView | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    getConfig()
      .then(setData)
      .catch(() => setError('설정값을 받지 못했어요'))
  }, [])
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="코드 · 설정값"
        note="11번 · 한글 메타 · 등록 · 수정 · 숨기기 · 바꿀 때마다 감사에 남음"
        go={go}
      />
      {error && (
        <p className="a-error" role="alert">
          {error}
        </p>
      )}
      <Credit data={data} setData={setData} />
      <Settings rows={data?.settings ?? []} set={(settings) => setData((d) => (d ? { ...d, settings } : d))} />
      <Codes groups={data?.codes ?? []} set={(codes) => setData((d) => (d ? { ...d, codes } : d))} />
      <PlaceWords />
    </>
  )
}

function Credit({ data, setData }: { data: ConfigView | null; setData: Dispatch<SetStateAction<ConfigView | null>> }) {
  const [amount, setAmount] = useState('')
  const [on, setOn] = useState(todaySeoul)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await setCredit({ amount: Number(amount), on, reason: `포털 잔액 ${on} 값` })
      setData((d) => (d ? { ...d, credit: r.credit, credit_by: r.credit_by } : d))
      setAmount('')
      setMsg('크레딧 잔액을 넣었어요. 상태판 비용 카드에 바로 보여요.')
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const c = data?.credit
  const amountOk = amount.trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0
  return (
    <section className="a-panel" aria-label="운영 값">
      <div className="a-panel-head">
        <h2 className="a-h2">운영 값 · Azure 크레딧 잔액(수동)</h2>
        <span className="a-note">
          {c
            ? `지금 $${c.amount} · 기준일 ${c.on} · ${c.source === 'admin' ? `${data?.credit_by ?? ''} ${mdhm(c.updated_at)} 입력` : '서버 설정값(예비)'}`
            : '아직 넣지 않았어요'}
        </span>
      </div>
      <div className="a-row">
        <label className="a-field a-field-row">
          잔액(USD)
          <input
            className="a-input a-input-short"
            inputMode="decimal"
            value={amount}
            placeholder="예: 87"
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="a-field a-field-row">
          기준일
          <input
            className="a-input a-input-short"
            type="date"
            value={on}
            max={todaySeoul()}
            onChange={(e) => setOn(e.target.value)}
          />
        </label>
        <button type="button" className="a-btn-primary a-btn-pad" disabled={busy || !amountOk || !on} onClick={save}>
          넣기
        </button>
        <span className="a-note">
          학생 크레딧 잔액은 API로 안 읽혀요. Azure 포털 값을 옮겨 적어 주세요(감사에 남음).
        </span>
      </div>
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {error && (
        <p className="a-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

type Meta = { name_ko: string; description: string; used_in: string; reason: string }

function MetaFields({
  meta,
  set,
  nameLabel = '한글 이름',
}: {
  meta: Meta
  set: (m: Partial<Meta>) => void
  nameLabel?: string
}) {
  return (
    <>
      <label className="a-field">
        {nameLabel}
        <input
          className="a-input"
          value={meta.name_ko}
          maxLength={40}
          onChange={(e) => set({ name_ko: e.target.value })}
        />
      </label>
      <label className="a-field">
        설명
        <input
          className="a-input"
          value={meta.description}
          maxLength={200}
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <label className="a-field">
        쓰이는 곳(화면 · 기능)
        <input
          className="a-input"
          value={meta.used_in}
          maxLength={200}
          onChange={(e) => set({ used_in: e.target.value })}
        />
      </label>
      <label className="a-field">
        바꾸는 이유(감사에 남음)
        <input
          className="a-input"
          value={meta.reason}
          maxLength={500}
          onChange={(e) => set({ reason: e.target.value })}
        />
      </label>
    </>
  )
}

/** 칸 글자 → 값. 목록 키는 '10, 20, 30, 60'(쉼표 · 공백 · 가운뎃점)을 작은 것부터. 범위 · 개수 · 겹침이 틀리면 null */
function parseField(f: SettingField, raw: string | undefined): number | number[] | null {
  const int = (t: string) => (/^\d+$/.test(t.trim()) ? Number(t.trim()) : NaN)
  if (f.list) {
    const items = (raw ?? '')
      .split(/[,\s·]+/)
      .filter(Boolean)
      .map(int)
    const ok =
      items.length >= (f.n_lo ?? 1) &&
      items.length <= (f.n_hi ?? 99) &&
      new Set(items).size === items.length &&
      items.every((v) => Number.isInteger(v) && v >= f.lo && v <= f.hi)
    return ok ? [...items].sort((a, b) => a - b) : null
  }
  const v = int(raw ?? '')
  return Number.isInteger(v) && v >= f.lo && v <= f.hi ? v : null
}

const shown = (v: number | number[]) => (Array.isArray(v) ? v.join(' · ') : String(v))

function Settings({ rows, set }: { rows: SettingRow[]; set: (r: SettingRow[]) => void }) {
  const [key, setKey] = useState<string | null>(null)
  const [meta, setMeta] = useState<Meta>({ name_ko: '', description: '', used_in: '', reason: '' })
  const [values, setValues] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState<SettingChange[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [fold, setFold] = useState(false)
  const row = rows.find((r) => r.key === key)
  const pick = (r: SettingRow) => {
    setKey(r.key)
    setMeta({ name_ko: r.name, description: r.description, used_in: r.where, reason: '' })
    setValues(
      Object.fromEntries(r.fields.map((f) => [f.key, Array.isArray(f.value) ? f.value.join(', ') : String(f.value)])),
    )
    setConfirm(null)
    setMsg('')
    setError('')
    setFold(true)
  }
  const badField = row?.fields.find((f) => parseField(f, values[f.key]) === null)
  const save = async (ok: boolean) => {
    if (!row) return
    setBusy(true)
    setError('')
    try {
      const r = await setSetting(row.key, {
        ...meta,
        values: Object.fromEntries(row.fields.map((f) => [f.key, parseField(f, values[f.key]) ?? 0])),
        confirm: ok,
      })
      set(r.settings)
      setConfirm(null)
      setMsg(
        !ok
          ? '저장했어요.'
          : row.key === 'invite' || row.key === 'transfer'
            ? '저장했어요. 서버 값은 다음 초대 · 옮기기부터 바로 쓰여요.'
            : '저장했어요. 서버는 바로, 앱은 다음 판 확인 때부터 이 값을 써요.',
      )
      setKey(null)
    } catch (e) {
      if (e instanceof AdminApiError && e.info.code === 'ADM0081') {
        setConfirm((e.info as unknown as { changes?: SettingChange[] }).changes ?? [])
      } else setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="a-panel" aria-label="설정값">
      <div className="a-panel-head">
        <h2 className="a-h2">설정값 (지금 값) · {rows.length}개</h2>
        <button
          type="button"
          className="a-btn-outline a-btn-sm"
          aria-expanded={fold}
          onClick={() => setFold((v) => !v)}
        >
          {fold ? '접기' : '펴기'}
        </button>
      </div>
      {fold && (
        <SortTable
          rows={rows}
          cols={[
            { label: '이름', by: (s) => s.name },
            { label: '지금 값', by: (s) => s.value },
            { label: '가족이 바꿈', by: (s) => s.family },
            { label: '등급', by: (s) => s.grade_word },
            { label: '어디에', by: (s) => s.where },
            { label: '고치기' },
          ]}
        >
          {(s, _i, no) => (
            <tr key={s.key} aria-selected={s.key === key}>
              {no}
              <td>
                {s.name}
                {s.description && <span className="a-cell-sub">{s.description}</span>}
              </td>
              <td>
                {s.value}
                <span className="a-cell-sub">
                  {s.source === 'server'
                    ? s.fields.length
                      ? '서버 값 · 여기서 바꿈'
                      : '서버 값 · 조회만'
                    : s.fields.length
                      ? '앱이 받아 씀 · 여기서 바꿈'
                      : '앱 안 값 · 메타만'}
                </span>
              </td>
              <td>{s.family}</td>
              <td>{s.grade_word}</td>
              <td>{s.where}</td>
              <td className="a-cell-act">
                <button type="button" className="a-btn-outline a-btn-sm" onClick={() => pick(s)}>
                  고치기
                </button>
              </td>
            </tr>
          )}
        </SortTable>
      )}
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {row && (
        <div className="a-act is-on" aria-label={`${row.name} 고치기`}>
          <span className="a-act-kicker is-acc">
            설정 고치기 · {row.name} · {row.grade_word}
          </span>
          <MetaFields meta={meta} set={(m) => setMeta((x) => ({ ...x, ...m }))} />
          {row.fields.map((f) => (
            <label key={f.key} className="a-field a-field-row">
              {f.label}({f.unit})
              <input
                className="a-input a-input-num"
                inputMode={f.list ? 'text' : 'numeric'}
                value={values[f.key] ?? ''}
                onChange={(e) => {
                  setValues((v) => ({ ...v, [f.key]: e.target.value }))
                  setConfirm(null)
                }}
              />
              <span className="a-note">
                {f.list
                  ? `항목 ${f.lo}~${f.hi} · ${f.n_lo}~${f.n_hi}개 · 쉼표로 · 처음 값 ${shown(f.default)}`
                  : `${f.lo}~${f.hi} · 처음 값 ${shown(f.default)}`}
              </span>
            </label>
          ))}
          {row.fields.length === 0 && (
            <p className="a-act-desc">
              {row.source === 'app'
                ? '앱 안에 있는 값이라 숫자는 앱이 서버에서 읽게 바뀐 뒤 여기서 바꿔요. 지금은 이름 · 설명만 고쳐요.'
                : '서버가 정한 값이라 조회만 해요. 이름 · 설명만 고쳐요.'}
            </p>
          )}
          {badField && (
            <p className="a-error" role="alert">
              {badField.list
                ? `${badField.label}은 ${badField.lo}~${badField.hi} 사이 정수 ${badField.n_lo}~${badField.n_hi}개를 겹치지 않게 적어 주세요`
                : `${badField.label}은 ${badField.lo}~${badField.hi} 사이 정수로 적어 주세요`}
            </p>
          )}
          {confirm && (
            <div className="a-act a-confirm" role="dialog" aria-label="설정값 바꾸기 확인">
              <span className="a-act-kicker is-bad">저장 전 확인 · 가입 · 옮기기에 바로 쓰여요</span>
              <ul className="a-checks">
                {confirm.map((c) => (
                  <li key={c.key}>
                    {c.label}: {c.before}
                    {c.unit} → {c.after}
                    {c.unit}
                  </li>
                ))}
              </ul>
              <p className="a-act-desc">
                앱 문구('10분 뒤에 다시', '7일' 같은 숫자)도 앱이 다음에 켜질 때 새 값으로 바뀌어요.
              </p>
              <div className="a-btns">
                <button type="button" className="a-btn-danger" disabled={busy} onClick={() => save(true)}>
                  확인하고 저장
                </button>
                <button type="button" className="a-btn-plain a-btn-pad" onClick={() => setConfirm(null)}>
                  취소
                </button>
              </div>
            </div>
          )}
          {error && (
            <p className="a-error" role="alert">
              {error}
            </p>
          )}
          {!confirm && (
            <div className="a-btns">
              <button
                type="button"
                className="a-btn-primary a-btn-pad"
                disabled={busy || !meta.name_ko.trim() || !!badField}
                onClick={() => save(false)}
              >
                저장
              </button>
              <button type="button" className="a-btn-plain a-btn-pad" onClick={() => setKey(null)}>
                닫기
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

type Edit =
  | { kind: 'group'; group: CodeGroup }
  | { kind: 'value'; group: CodeGroup; value: CodeValue }
  | { kind: 'new'; group: CodeGroup }

function Codes({ groups, set }: { groups: CodeGroup[]; set: (g: CodeGroup[]) => void }) {
  const [find, setFind] = useState('')
  const [sel, setSel] = useState('')
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [edit, setEdit] = useState<Edit | null>(null)
  const [meta, setMeta] = useState<Meta>({ name_ko: '', description: '', used_in: '', reason: '' })
  const [code, setCode] = useState('')
  const [sortNo, setSortNo] = useState('')
  const [confirm, setConfirm] = useState<{ before: string; after: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  const q = find.trim().toLowerCase()
  // 트리: 큰 갈래(그룹 이름 앞부분) → 그룹. 찾기는 그룹 · 값 · 한글 이름이 맞는 것만 남김.
  const tree = useMemo(() => {
    const cats = new Map<string, { g: CodeGroup; values: CodeValue[] }[]>()
    for (const g of groups) {
      const hitGroup = !q || g.group.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)
      const values = hitGroup
        ? g.values
        : g.values.filter((v) => v.code.toLowerCase().includes(q) || v.name.toLowerCase().includes(q))
      if (values.length === 0) continue
      const cat = branchOf(g.name)
      cats.set(cat, [...(cats.get(cat) ?? []), { g, values }])
    }
    return [...cats.entries()]
  }, [groups, q])
  const flat = tree.flatMap(([, items]) => items)
  const cur = flat.find((x) => x.g.group === sel) ?? flat[0]
  const toggleCat = (c: string) => setClosed((s) => ({ ...s, [c]: !(s[c] ?? false) }))

  const open = (e: Edit) => {
    setEdit(e)
    setConfirm(null)
    setMsg('')
    setError('')
    setCode('')
    if (e.kind === 'group') {
      setMeta({ name_ko: e.group.name, description: e.group.description, used_in: e.group.used_in, reason: '' })
      setSortNo('')
    } else if (e.kind === 'value') {
      setMeta({ name_ko: e.value.name, description: e.value.description, used_in: e.value.used_in, reason: '' })
      setSortNo(String(e.value.sort_no))
    } else {
      setMeta({ name_ko: '', description: '', used_in: '', reason: '' })
      setSortNo('')
    }
  }
  const run = async (fn: () => Promise<{ codes: CodeGroup[] }>, done: string) => {
    setBusy(true)
    setError('')
    try {
      const r = await fn()
      set(r.codes)
      setMsg(done)
      setEdit(null)
      setConfirm(null)
    } catch (e) {
      if (e instanceof AdminApiError && e.info.code === 'ADM0081') {
        const x = e.info as unknown as { before?: string; after?: string }
        setConfirm({ before: x.before ?? '', after: x.after ?? meta.name_ko })
      } else setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const sortOk =
    sortNo.trim() === '' || (Number.isInteger(Number(sortNo)) && Number(sortNo) >= 1 && Number(sortNo) <= 999)
  const save = (ok: boolean) => {
    if (!edit) return
    const body = { ...meta, sort_no: sortNo.trim() ? Number(sortNo) : null, confirm: ok }
    if (edit.kind === 'group') run(() => setGroupMeta(edit.group.group, body), '그룹 한글 메타를 고쳤어요.')
    else if (edit.kind === 'value')
      run(
        () => setCodeMeta(edit.group.group, edit.value.code, body),
        `${edit.value.name}(${edit.value.code}) 한글 메타를 고쳤어요.`,
      )
    else
      run(
        () => addCode(edit.group.group, { ...body, code: code.trim() }),
        `${code.trim()}를 예약으로 등록했어요. 앱 · DB는 개발 회차에서 반영해요.`,
      )
  }
  const codeOk = /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(code.trim())

  return (
    <section className="a-panel" aria-label="공통 코드">
      <div className="a-panel-head">
        <h2 className="a-h2">공통 코드 · {groups.length}개 그룹</h2>
        <span className="a-note">앱이 쓰는 값은 잠금(메타만 · 저장 전 확인) · 새 코드는 예약 등록</span>
      </div>
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {edit && (
        <div className="a-act is-on" aria-label="코드 고치기">
          <span className="a-act-kicker is-acc">
            {edit.kind === 'group'
              ? `그룹 고치기 · ${edit.group.name}(${edit.group.group})`
              : edit.kind === 'value'
                ? `값 고치기 · ${edit.group.name} · ${edit.value.name}(${edit.value.code}) · ${STATE_WORD[edit.value.state]}`
                : `새 값 등록(예약) · ${edit.group.name}(${edit.group.group})`}
          </span>
          {edit.kind === 'new' && (
            <>
              <label className="a-field">
                값(영문 · 숫자 · _)
                <input
                  className="a-input a-mono"
                  value={code}
                  maxLength={40}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <p className="a-act-desc">
                예약 값은 앱 · DB가 아직 받지 않아요. 개발 회차에서 반영하면 '앱 사용 중'으로 바뀌어요.
              </p>
            </>
          )}
          <MetaFields meta={meta} set={(m) => setMeta((x) => ({ ...x, ...m }))} />
          {edit.kind === 'value' && (
            <label className="a-field a-field-row">
              보이는 순서
              <input
                className="a-input a-input-num"
                inputMode="numeric"
                value={sortNo}
                onChange={(e) => setSortNo(e.target.value)}
              />
            </label>
          )}
          {confirm && (
            <div className="a-act a-confirm" role="dialog" aria-label="앱 사용 코드 확인">
              <span className="a-act-kicker is-bad">저장 전 확인 · 앱이 쓰는 코드예요</span>
              <p className="a-act-desc">
                한글 이름 '{confirm.before}' → '{confirm.after}'. 저장 값({edit.kind === 'value' ? edit.value.code : ''}
                )과 앱 동작은 그대로이고, 관리자 화면 · 문서의 이름만 바뀌어요.
              </p>
              <div className="a-btns">
                <button type="button" className="a-btn-danger" disabled={busy} onClick={() => save(true)}>
                  확인하고 저장
                </button>
                <button type="button" className="a-btn-plain a-btn-pad" onClick={() => setConfirm(null)}>
                  취소
                </button>
              </div>
            </div>
          )}
          {error && (
            <p className="a-error" role="alert">
              {error}
            </p>
          )}
          {!confirm && (
            <div className="a-btns">
              <button
                type="button"
                className="a-btn-primary a-btn-pad"
                disabled={busy || !meta.name_ko.trim() || !sortOk || (edit.kind === 'new' && !codeOk)}
                onClick={() => save(false)}
              >
                {edit.kind === 'new' ? '예약으로 등록' : '저장'}
              </button>
              {edit.kind === 'value' && edit.value.state !== 'system' && (
                <button
                  type="button"
                  className="a-btn-outline a-btn-pad"
                  disabled={busy}
                  onClick={() => {
                    const on = edit.value.state === 'hidden'
                    run(
                      () => toggleCode(edit.group.group, edit.value.code, on, meta.reason),
                      on ? `${edit.value.code}를 다시 써요.` : `${edit.value.code}를 숨겼어요(지우지 않음).`,
                    )
                  }}
                >
                  {edit.value.state === 'hidden' ? '다시 쓰기' : '숨기기(사용 안 함)'}
                </button>
              )}
              <button type="button" className="a-btn-plain a-btn-pad" onClick={() => setEdit(null)}>
                닫기
              </button>
            </div>
          )}
        </div>
      )}
      <div className="a-codes">
        <nav className="a-tree" aria-label="코드 그룹 트리">
          <input
            className="a-input"
            aria-label="찾기"
            value={find}
            placeholder="그룹 · 값 · 한글 이름 찾기"
            onChange={(e) => setFind(e.target.value)}
          />
          {tree.length === 0 && <p className="a-empty">맞는 코드가 없어요</p>}
          {tree.map(([cat, items]) => {
            const isClosed = !q && (closed[cat] ?? false)
            return (
              <div key={cat} className="a-tree-cat">
                <button type="button" className="a-tree-head" aria-expanded={!isClosed} onClick={() => toggleCat(cat)}>
                  <span>{isClosed ? '▸' : '▾'}</span>
                  <span>{cat}</span>
                  <span className="a-note">{items.length}</span>
                </button>
                {!isClosed &&
                  items.map(({ g, values }) => (
                    <button
                      key={g.group}
                      type="button"
                      className="a-tree-item"
                      aria-current={cur?.g.group === g.group}
                      onClick={() => setSel(g.group)}
                    >
                      <span>{g.name}</span>
                      <span className="a-note">{values.length}</span>
                    </button>
                  ))}
              </div>
            )
          })}
        </nav>
        <div className="a-codes-main">
          {cur && (
            <>
              <div className="a-panel-head">
                <div>
                  <h3 className="a-h2-sm">{cur.g.name}</h3>
                  <span className="a-note a-mono">
                    {cur.g.group} · 값 {cur.values.length}개
                  </span>
                  {cur.g.used_in && <span className="a-cell-sub">{cur.g.used_in}</span>}
                </div>
                <div className="a-row">
                  <button
                    type="button"
                    className="a-btn-outline a-btn-sm"
                    onClick={() => open({ kind: 'group', group: cur.g })}
                  >
                    그룹 고치기
                  </button>
                  <button
                    type="button"
                    className="a-btn-primary a-btn-sm"
                    onClick={() => open({ kind: 'new', group: cur.g })}
                  >
                    + 새 코드
                  </button>
                </div>
              </div>
              <SortTable
                rows={cur.values}
                cols={[
                  { label: '값', by: (v) => v.code },
                  { label: '한글 이름', by: (v) => v.name },
                  { label: '설명', by: (v) => v.description },
                  { label: '상태', by: (v) => STATE_WORD[v.state] },
                  { label: '고치기' },
                ]}
                status={(v) => STATE_WORD[v.state]}
              >
                {(v, _i, no) => (
                  <tr key={v.code} className={v.state === 'hidden' ? 'is-off-row' : undefined}>
                    {no}
                    <td className="a-mono">{v.code}</td>
                    <td>{v.name}</td>
                    <td>
                      {v.description}
                      {v.used_in && <span className="a-cell-sub">{v.used_in}</span>}
                    </td>
                    <td>
                      <span className={v.state === 'system' ? 'a-app-state' : 'a-tag'}>{STATE_WORD[v.state]}</span>
                    </td>
                    <td className="a-cell-act">
                      <button
                        type="button"
                        className="a-btn-outline a-btn-sm"
                        aria-label={`${cur.g.group} ${v.code} 고치기`}
                        onClick={() => open({ kind: 'value', group: cur.g, value: v })}
                      >
                        고치기
                      </button>
                    </td>
                  </tr>
                )}
              </SortTable>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
