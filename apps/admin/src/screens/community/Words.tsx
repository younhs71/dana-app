import { useEffect, useRef, useState } from 'react'
import {
  addWord,
  getGuard,
  removeWord,
  setKnob,
  tryWords,
  type Guard,
  type Hit,
  type Knob,
  type WordKind,
} from '../../api/community'
import { Reason } from '../../shell/Reason'
import { SortTable } from '../../shell/SortTable'
import { Head } from '../Head'
import { Said } from './Said'
import { TABS, useAct } from './shared'

const KIND: Record<WordKind, string> = { block: '막기', care: '상담 안내', urgent: '바로 알림' }
const BY: Record<string, string> = {
  phone: '전화번호 모양',
  account: '계좌번호 모양',
  email: '메일 주소 모양',
  link: '인터넷 주소 모양',
  address: '집 주소 모양',
}
/** 켜고 끄는 값인가. '스위치' 칸에 없는 것(새 병 고르기 화면 열기 등)도 숫자로 적게 하지 않는다 */
const onOff = (k: Knob) => k.switch || k.unit === '끔/켬'
const show = (k: Knob, v: number) => (onOff(k) ? (v ? '켬' : '끔') : `${v}${k.unit}`)

/** 법률 검토를 마치기 전에도 켤 수 있는 스위치(서버 gate.BEFORE_LEGAL). 확인 글을 사실대로 적는다 */
const BEFORE_LEGAL = ['cm_open', 'cm_all_open']

/** 값 하나 고치기: 바뀌는 내용과 까닭을 보고 저장. 스위치를 켤 때는 법률 검토 확인까지 */
function KnobEdit({ k, act, busy, close }: { k: Knob; act: Act; busy: boolean; close: () => void }) {
  const [value, setValue] = useState(onOff(k) ? 1 - k.value : k.value)
  const [reason, setReason] = useState('')
  const [legal, setLegal] = useState(false)
  const box = useRef<HTMLElement>(null)
  // 아래 표에서 골라도 고치는 칸이 보이게
  useEffect(() => void box.current?.scrollIntoView?.({ block: 'nearest' }), [])
  // 스위치를 켜거나 단계를 올릴 때는 확인 칸에 표시해야 한다
  const turningOn = (k.switch && value === 1) || (k.key === 'cm_stage' && value > k.value)
  const ok = value !== k.value && value >= k.lo && value <= k.hi && reason.trim() !== '' && (!turningOn || legal)
  return (
    <section ref={box} className="a-panel" aria-label={`${k.label} 고치기`}>
      <h2 className="a-h2">
        {k.label}: {show(k, k.value)}
        {onOff(k) && ` → ${show(k, value)}`}
      </h2>
      {!onOff(k) && (
        <label className="a-field a-field-row">
          새 값 ({k.lo}~{k.hi}
          {k.unit}, 처음 값 {k.default})
          <input
            className="a-input a-input-num"
            type="number"
            min={k.lo}
            max={k.hi}
            value={value}
            onChange={(e) => setValue(Number(e.target.value))}
          />
        </label>
      )}
      {turningOn && (
        <div className="a-warnbox">
          {k.switch
            ? '켜면 실제 사용자에게 바로 보여요. 끈 동안에는 시험 가구만 써요.'
            : '저장하면 안내가 먼저 나가고, 정해 둔 날 뒤에 규칙이 한꺼번에 바뀌어요. 따로 고친 값은 그때 지워져요.'}
          <label className="a-field a-field-row">
            <input type="checkbox" checked={legal} onChange={(e) => setLegal(e.target.checked)} />{' '}
            {BEFORE_LEGAL.includes(k.key)
              ? '법률 검토를 마치기 전에 여는 것일 수 있음을 알고 있어요'
              : '법률 검토를 마쳤어요'}
          </label>
        </div>
      )}
      {k.staged && <p className="a-note">여기서 고치면 다음에 단계를 바꿀 때까지 이 값을 써요.</p>}
      <Reason value={reason} set={setReason} />
      <div className="a-btns">
        <button
          type="button"
          className="a-btn-primary a-btn-pad"
          disabled={busy || !ok}
          onClick={async () => {
            const body = { value, reason, confirm: true, legal }
            if (await act(() => setKnob(k.key, body), `${k.label} ${show(k, k.value)} → ${show(k, value)}`)) close()
          }}
        >
          {onOff(k) ? (value ? '켜기' : '끄기') : '저장'}
        </button>
        <button type="button" className="a-btn-outline a-btn-pad" onClick={close}>
          그만두기
        </button>
      </div>
    </section>
  )
}
type Act = ReturnType<typeof useAct<Guard>>['act']

/** ADM-CMA8 모임 · 금칙어 · 설정값(명세 v4.102, 그림 없음). 시험해 보기는 아무것도 저장하지 않는다 */
export function Words({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<Guard | null>(null)
  const [failed, setFailed] = useState(false)
  const [kind, setKind] = useState<WordKind>('block')
  const [word, setWord] = useState('')
  const [text, setText] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [knob, setKnobKey] = useState<string | null>(null)
  const { busy, msg, error, act, clear } = useAct<Guard>(setData)
  const probe = useAct<{ hits: Hit[] }>((r) => setHits(r.hits))
  useEffect(() => {
    getGuard()
      .then(setData)
      .catch(() => setFailed(true))
  }, [])
  const edit = (k: Knob) => {
    clear()
    setKnobKey(k.key)
  }
  const now = data?.settings.find((k) => k.key === knob)
  const blocked = hits?.some((h) => h.kind === 'block')
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="모임"
        note="보낼 수 없는 말과 모임 숫자"
        go={go}
        tabs={TABS('/community/guard')}
      />
      {failed && (
        <p className="a-error" role="alert">
          목록을 받지 못했어요
        </p>
      )}
      <section className="a-panel" aria-label="스위치">
        <h2 className="a-h2">스위치</h2>
        <div className="a-grid3">
          {data?.settings
            .filter((k) => k.switch)
            .map((k) => (
              <div key={k.key} className="a-stat">
                <span className="a-stat-label">{k.label}</span>
                <span className="a-stat-num">{show(k, k.value)}</span>
                <button type="button" className="a-btn-outline a-btn-sm" onClick={() => edit(k)}>
                  {k.value ? '끄기' : '켜기'}
                </button>
              </div>
            ))}
        </div>
      </section>
      {now && <KnobEdit key={`${now.key}-${now.value}`} k={now} act={act} busy={busy} close={() => setKnobKey(null)} />}
      <Said msg={msg} error={error} />
      <div className="a-cols">
        <section className="a-panel a-col" aria-label="거를 낱말">
          <h2 className="a-h2">거를 낱말</h2>
          <p className="a-note">전화 · 계좌 · 메일 · 인터넷 주소 · 집 주소 모양은 낱말이 없어도 늘 막아요.</p>
          <form
            className="a-filters"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await act(() => addWord(kind, word), '낱말을 더했어요. 지금부터 걸러요.')) setWord('')
            }}
          >
            <select
              className="a-select"
              aria-label="낱말 종류"
              value={kind}
              onChange={(e) => setKind(e.target.value as WordKind)}
            >
              {Object.entries(KIND).map(([k, w]) => (
                <option key={k} value={k}>
                  {w}
                </option>
              ))}
            </select>
            <input
              className="a-input"
              aria-label="새 낱말"
              maxLength={40}
              value={word}
              onChange={(e) => setWord(e.target.value)}
            />
            <button type="submit" className="a-btn-primary a-btn-pad" disabled={busy || word.trim().length < 2}>
              더하기
            </button>
          </form>
          <SortTable
            rows={data?.words}
            cols={[{ label: '종류', by: (w) => KIND[w.kind] }, { label: '낱말', by: (w) => w.word }, { label: '빼기' }]}
            status={(w) => KIND[w.kind]}
            empty="아직 낱말이 없어요"
            emptyClass="a-empty"
          >
            {(w, _i, no) => (
              <tr key={w.id}>
                {no}
                <td>{KIND[w.kind]}</td>
                <td>{w.word}</td>
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    aria-label={`${w.word} 빼기`}
                    disabled={busy}
                    onClick={() => act(() => removeWord(w.id), '낱말을 뺐어요.')}
                  >
                    빼기
                  </button>
                </td>
              </tr>
            )}
          </SortTable>
        </section>
        <section className="a-panel a-aside" aria-label="시험해 보기">
          <h2 className="a-h2">시험해 보기</h2>
          <p className="a-note">걸리는지만 보고 저장하지 않아요.</p>
          <textarea
            className="a-textarea a-textarea-sm"
            aria-label="시험할 글"
            maxLength={1000}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setHits(null)
            }}
          />
          <button
            type="button"
            className="a-btn-outline a-btn-pad"
            disabled={probe.busy || !text.trim()}
            onClick={() => probe.act(() => tryWords(text), '')}
          >
            시험
          </button>
          {hits && (
            <div role="status">
              <p className="a-p">{blocked ? '보낼 수 없는 글이에요' : '보낼 수 있는 글이에요'}</p>
              <ul className="a-lines-list">
                {hits.map((h, i) => (
                  <li key={i}>
                    {KIND[h.kind]} · {h.by === 'word' ? h.word : (BY[h.by] ?? h.by)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Said msg="" error={probe.error} />
        </section>
      </div>
      <section className="a-panel" aria-label="모임 설정값">
        <h2 className="a-h2">설정값</h2>
        <SortTable
          rows={data?.settings.filter((k) => !k.switch)}
          cols={[
            { label: '이름', by: (k) => k.label },
            { label: '지금 값', by: (k) => k.value },
            { label: '처음 값', by: (k) => k.default },
            { label: '고를 수 있는 값', by: (k) => k.hi },
          ]}
        >
          {(k, _i, no) => (
            <tr key={k.key} aria-selected={k.key === knob}>
              {no}
              <td>
                <button type="button" className="a-link a-link-btn" onClick={() => edit(k)}>
                  {k.label}
                </button>
              </td>
              <td>
                {show(k, k.value)}
                {k.staged && <span className="a-note"> · {k.fixed ? '따로 고침' : '단계가 정함'}</span>}
              </td>
              <td>{show(k, k.default)}</td>
              <td>{onOff(k) ? '끔 · 켬' : `${k.lo}~${k.hi}${k.unit}`}</td>
            </tr>
          )}
        </SortTable>
      </section>
    </>
  )
}
