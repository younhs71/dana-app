import { useEffect, useState, type FormEvent } from 'react'
import {
  dropLink,
  getPlaces,
  importLinks,
  saveLink,
  saveWord,
  type Hold,
  type LinkBody,
  type LinkImport,
  type PlaceData,
  type PlaceLink,
  type PlaceWord,
  type WordBody,
} from '../../api/places'
import { SortTable } from '../../shell/SortTable'
import { Said } from '../community/Said'
import { useAct } from '../community/shared'

const HOLD: Record<Hold, string> = { mind: '마음에 관한 말', urgent: '급할 수 있는 말' }
const BAND = { kid: '아이', adult: '어른', elder: '어르신' }
const split = (t: string) =>
  t
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)
type Act = ReturnType<typeof useAct<PlaceData>>['act']

/**
 * ADM-N11 아픈 곳 말(앱 명세 v4.110 '뒤에서 하는 일', 그림 없음): 말 사전과 병 · 묶음에 이은 말.
 * 말은 지우지 않고 숨긴다(쓰던 목록과 기록은 이름째 남음). 이음에는 출처 주소가 꼭 있어야 한다.
 */
export function PlaceWords() {
  const [data, setData] = useState<PlaceData | null>(null)
  const [fold, setFold] = useState(false)
  const [word, setWord] = useState<PlaceWord | 'new' | null>(null)
  const [link, setLink] = useState<PlaceLink | 'new' | null>(null)
  const [upload, setUpload] = useState(false)
  const { busy, msg, error, act, clear } = useAct<PlaceData>(setData)
  useEffect(() => {
    getPlaces()
      .then((d) => d.words && setData(d))
      .catch(() => undefined)
  }, [])
  if (!data) return null
  const nameOf = (code: string) => data.words.find((w) => w.code === code)?.name ?? code
  const bandOf = (id: string | null) => {
    const g = data.groups.find((x) => x.id === id)
    return g ? `${BAND[g.band]} 묶음` : '병'
  }
  const pick = (f: () => void) => () => {
    clear()
    f()
  }
  return (
    <section className="a-panel" aria-label="아픈 곳 말">
      <div className="a-panel-head">
        <h2 className="a-h2">
          아픈 곳 말 · {data.words.length}개 · 병에 이은 말 {data.links.length}개
        </h2>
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
        <>
          <p className="a-note">
            {data.on ? '모든 사용자가 쓰고 있어요.' : '아직 시험 가구만 써요(배포 화면의 스위치).'} 고치면 앱이 다음에
            켜질 때 받아요. 약 문서에서 말을 읽은 약: {data.drugs.read.toLocaleString()} /{' '}
            {data.drugs.all.toLocaleString()}개. 약 문서에 적힌 말을 고치면 밤 작업이 약마다 다시 읽어요.
          </p>
          <Said msg={msg} error={error} />
          <SortTable
            rows={data.words}
            cols={[
              { label: '말', by: (w) => w.name },
              { label: '아이 말', by: (w) => w.kid_name },
              { label: '약 문서에 적힌 말' },
              { label: '비슷한 말' },
              { label: '상태', by: (w) => wordState(w) },
            ]}
            status={(w) => wordState(w)}
          >
            {(w, _i, no) => (
              <tr key={w.code}>
                {no}
                <td>
                  <button type="button" className="a-link a-link-btn" onClick={pick(() => setWord(w))}>
                    {w.name}
                  </button>
                </td>
                <td>{w.kid_name || '—'}</td>
                <td>{w.doc_words.join(', ')}</td>
                <td>{w.find_words.join(', ')}</td>
                <td>{wordState(w)}</td>
              </tr>
            )}
          </SortTable>
          <div className="a-btns">
            <button type="button" className="a-btn-outline a-btn-pad" onClick={pick(() => setWord('new'))}>
              말 더하기
            </button>
          </div>
          {word && (
            <WordEdit
              key={word === 'new' ? 'new' : word.code}
              word={word === 'new' ? null : word}
              next={Math.max(0, ...data.words.map((w) => w.ord)) + 1}
              act={act}
              busy={busy}
              close={() => setWord(null)}
            />
          )}
          <SortTable
            rows={data.links}
            cols={[
              { label: '병 · 묶음', by: (x) => x.target },
              { label: '말', by: (x) => nameOf(x.word_code) },
              { label: '차례', by: (x) => x.ord },
              { label: '겪는 비율', by: (x) => x.rate ?? -1 },
              { label: '출처' },
              { label: '의료 전문가 확인', by: (x) => x.checked_date ?? '' },
            ]}
            empty="아직 이은 말이 없어요"
            emptyClass="a-empty"
          >
            {(x, _i, no) => (
              <tr key={x.id}>
                {no}
                <td>
                  <button type="button" className="a-link a-link-btn" onClick={pick(() => setLink(x))}>
                    {x.target}
                  </button>
                  <span className="a-cell-sub">{bandOf(x.cond_group_id)}</span>
                </td>
                <td>{nameOf(x.word_code)}</td>
                <td>{x.ord}</td>
                <td>{x.rate === null ? '—' : `${x.rate}%`}</td>
                <td>
                  <a className="a-link" href={x.source_url} target="_blank" rel="noreferrer">
                    {x.source_note || '열기'}
                  </a>
                </td>
                <td>{x.checked_date ?? '아직'}</td>
              </tr>
            )}
          </SortTable>
          <div className="a-btns">
            <button type="button" className="a-btn-outline a-btn-pad" onClick={pick(() => setLink('new'))}>
              병에 잇기
            </button>
            <button type="button" className="a-btn-outline a-btn-pad" onClick={pick(() => setUpload(true))}>
              이음 csv 올리기
            </button>
          </div>
          {upload && <Upload done={setData} close={() => setUpload(false)} />}
          {link && (
            <LinkEdit
              key={link === 'new' ? 'new' : link.id}
              link={link === 'new' ? null : link}
              data={data}
              act={act}
              busy={busy}
              close={() => setLink(null)}
            />
          )}
        </>
      )}
    </section>
  )
}

/**
 * 이은 말 csv: 고르면 무엇이 더해지는지 먼저 보이고, 더하기를 눌러야 저장된다.
 * 병 목록에 있는 줄이 하나도 없으면 까닭을 보이고 막는다. 결과는 이 칸 안에 보인다(맨 위 글은 긴 목록에 가려 안 보임)
 */
function Upload({ done, close }: { done: (d: PlaceData) => void; close: () => void }) {
  const [csv, setCsv] = useState('')
  const [plan, setPlan] = useState<LinkImport | null>(null)
  const look = useAct<{ result: LinkImport }>((r) => setPlan(r.result))
  const save = useAct<PlaceData>(done)
  const none = plan !== null && plan.skipped === plan.rows
  const read = async (f: File | undefined) => {
    setPlan(null)
    save.clear()
    if (!f) return
    const text = await f.text()
    setCsv(text)
    await look.act(() => importLinks(text, true), '')
  }
  return (
    <section className="a-panel" aria-label="이음 csv 올리기">
      <h2 className="a-h2">이음 csv 올리기</h2>
      <p className="a-note">
        머리글: 대상, 나이대, 이름, 말, 비율, 출처, 출처 설명. 병 목록에 없는 줄은 건너뛰어요. 이미 이은 말은 비율과
        출처만 맞춰요.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label="이음 csv 파일"
        onChange={(e) => read(e.target.files?.[0])}
      />
      {plan && (
        <p className="a-warnbox">
          {plan.rows}줄을 읽었어요. 새로 잇기 {plan.added}개 · 병 목록에 없어 건너뜀 {plan.skipped}개예요.
          {none && ' 병 목록에 있는 줄이 없어 더할 수 없어요. 모임 › 병 목록에서 병 목록 csv를 먼저 올려 주세요.'}
        </p>
      )}
      <Said msg={save.msg} error={look.error || save.error} />
      <div className="a-btns">
        <button
          type="button"
          className="a-btn-primary a-btn-pad"
          disabled={save.busy || look.busy || !plan || none}
          onClick={async () => {
            const said = `올렸어요. 새로 이은 말 ${plan?.added ?? 0}개예요.`
            if (await save.act(() => importLinks(csv, false), said)) setPlan(null)
          }}
        >
          더하기
        </button>
        <button type="button" className="a-btn-outline a-btn-pad" onClick={close}>
          닫기
        </button>
      </div>
    </section>
  )
}

const wordState = (w: PlaceWord) => (!w.enabled ? '숨김' : w.hold_kind ? HOLD[w.hold_kind] : '권함')

function WordEdit(props: { word: PlaceWord | null; next: number; act: Act; busy: boolean; close: () => void }) {
  const w = props.word
  const [name, setName] = useState(w?.name ?? '')
  const [kid, setKid] = useState(w?.kid_name ?? '')
  const [docs, setDocs] = useState(w?.doc_words.join(', ') ?? '')
  const [find, setFind] = useState(w?.find_words.join(', ') ?? '')
  const [hold, setHold] = useState<Hold | ''>(w?.hold_kind ?? '')
  const [enabled, setEnabled] = useState(w?.enabled ?? true)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body: WordBody = {
      name,
      kid_name: kid,
      doc_words: split(docs),
      find_words: split(find),
      hold_kind: hold || null,
      ord: w?.ord ?? props.next,
      enabled,
    }
    if (await props.act(() => saveWord(w?.code ?? null, body), '저장했어요.')) props.close()
  }
  return (
    <form className="a-panel" aria-label="말 고치기" onSubmit={submit}>
      <h3 className="a-h2">{w ? `${w.name} 고치기` : '말 더하기'}</h3>
      <div className="a-grid3">
        <label className="a-field">
          말(화면에 보이는 이름)
          <input className="a-input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="a-field">
          아이 말
          <input className="a-input" value={kid} maxLength={30} onChange={(e) => setKid(e.target.value)} />
        </label>
        <label className="a-field">
          미리 권하지 않는 까닭
          <select className="a-select" value={hold} onChange={(e) => setHold(e.target.value as Hold | '')}>
            <option value="">없음(권함)</option>
            {Object.entries(HOLD).map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field">
          약 문서에 적힌 말(쉼표로 나눔, 두 글자부터)
          <input className="a-input" value={docs} onChange={(e) => setDocs(e.target.value)} />
        </label>
        <label className="a-field">
          비슷한 말(쉼표로 나눔)
          <input className="a-input" value={find} onChange={(e) => setFind(e.target.value)} />
        </label>
        <label className="a-field a-field-row">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> 찾기와 권하기에
          보임
        </label>
      </div>
      <div className="a-btns">
        <button type="submit" className="a-btn-primary a-btn-pad" disabled={props.busy || !name.trim()}>
          저장
        </button>
        <button type="button" className="a-btn-outline a-btn-pad" onClick={props.close}>
          그만두기
        </button>
      </div>
    </form>
  )
}

function LinkEdit(props: { link: PlaceLink | null; data: PlaceData; act: Act; busy: boolean; close: () => void }) {
  const { link: x, data } = props
  // 'c:병 번호' · 'g:묶음 번호'
  const [target, setTarget] = useState(x ? (x.condition_id ? `c:${x.condition_id}` : `g:${x.cond_group_id}`) : '')
  const [code, setCode] = useState(x?.word_code ?? '')
  const [ord, setOrd] = useState(String(x?.ord ?? 0))
  const [rate, setRate] = useState(x?.rate === null || !x ? '' : String(x.rate))
  const [url, setUrl] = useState(x?.source_url ?? '')
  const [note, setNote] = useState(x?.source_note ?? '')
  const [checked, setChecked] = useState(x?.checked_date ?? '')
  const okUrl = /^https:\/\/\S+$/.test(url.trim())
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const id = target.slice(2)
    const body: LinkBody = {
      word_code: code,
      condition_id: target.startsWith('c:') ? id : null,
      cond_group_id: target.startsWith('g:') ? id : null,
      ord: Number(ord) || 0,
      rate: rate === '' ? null : Number(rate),
      source_url: url.trim(),
      source_note: note,
      checked_date: checked || null,
    }
    if (await props.act(() => saveLink(x?.id ?? null, body), '저장했어요.')) props.close()
  }
  return (
    <form className="a-panel" aria-label="이음 고치기" onSubmit={submit}>
      <h3 className="a-h2">{x ? `${x.target}에 이은 말 고치기` : '병 · 묶음에 말 잇기'}</h3>
      <div className="a-grid3">
        <label className="a-field">
          병 · 묶음
          <select className="a-select" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">고르기</option>
            {data.groups.map((g) => (
              <option key={g.id} value={`g:${g.id}`}>
                [{BAND[g.band]} 묶음] {g.name}
              </option>
            ))}
            {data.conditions.map((c) => (
              <option key={c.id} value={`c:${c.id}`}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field">
          말
          <select className="a-select" value={code} onChange={(e) => setCode(e.target.value)}>
            <option value="">고르기</option>
            {data.words.map((w) => (
              <option key={w.code} value={w.code}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field">
          차례(작은 수가 먼저)
          <input className="a-input" inputMode="numeric" value={ord} onChange={(e) => setOrd(e.target.value)} />
        </label>
        <label className="a-field">
          겪는 비율(%, 화면에는 안 보임)
          <input className="a-input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </label>
        <label className="a-field">
          출처 주소(꼭, https://)
          <input className="a-input" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <label className="a-field">
          출처 설명
          <input className="a-input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="a-field">
          의료 전문가가 확인한 날
          <input className="a-input" type="date" value={checked} onChange={(e) => setChecked(e.target.value)} />
        </label>
      </div>
      <div className="a-btns">
        <button
          type="submit"
          className="a-btn-primary a-btn-pad"
          disabled={props.busy || !target || !code || !okUrl || Number.isNaN(Number(rate))}
        >
          저장
        </button>
        {x && (
          <button
            type="button"
            className="a-btn-outline a-btn-pad"
            disabled={props.busy}
            onClick={async () => {
              if (await props.act(() => dropLink(x.id), '이음을 뺐어요.')) props.close()
            }}
          >
            이음 빼기
          </button>
        )}
        <button type="button" className="a-btn-outline a-btn-pad" onClick={props.close}>
          그만두기
        </button>
      </div>
    </form>
  )
}
