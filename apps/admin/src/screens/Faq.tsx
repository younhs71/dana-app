import { useCallback, useEffect, useRef, useState } from 'react'
import { AdminApiError } from '../api/client'
import {
  FAQ_EXPORT_URL,
  checkWords,
  importFaq,
  listFaq,
  publishFaq,
  saveFaq,
  unpublishFaq,
  type Faq as FaqItem,
  type FaqDraft,
  type Hit,
} from '../api/support'
import { wordOf } from '../data/format'
import { HIT_WORD } from '../data/support'
import { Head, SUPPORT_TABS } from './Head'
import { SortTable } from '../shell/SortTable'

const EMPTY: FaqDraft = { id: '', category: 'start', order: 1, question: '', answer: '' }

function stateWord(f: FaqItem): string {
  if (f.draft) return `초안 · 판 ${f.version + 1}${f.published ? ` (지금 앱은 판 ${f.version})` : ''}`
  return f.published ? `게시 · 판 ${f.version}` : `내림 · 판 ${f.version}`
}

function helpWord(f: FaqItem): string {
  const n = f.helpful + f.not_helpful
  return n ? `${Math.round((f.helpful / n) * 100)}% (${n}명)` : '—'
}

/**
 * ADM-N7-2 자주 묻는 질문 작성 · 게시(A4 제안 5).
 * 고치기는 초안에만(앱은 앞 판 그대로) → 게시하면 판 +1, 앱이 다음 실행 때 받음. 금지어 검사는 게시 전에.
 */
export function Faq({ go }: { go: (path: string) => void }) {
  const [items, setItems] = useState<FaqItem[] | null>(null)
  const [cats, setCats] = useState<Record<string, string>>({})
  const [edit, setEdit] = useState<FaqDraft | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const load = useCallback(
    () =>
      listFaq()
        .then((r) => {
          setItems(r.items)
          setCats(r.categories)
        })
        .catch((e: unknown) => setError(e instanceof AdminApiError ? e.info.message : '목록을 받지 못했어요')),
    [],
  )
  useEffect(() => {
    load()
  }, [load])

  const pick = (f: FaqItem) => {
    setEdit({
      id: f.id,
      category: f.category,
      order: f.order,
      question: f.draft_question ?? f.question,
      answer: f.draft_answer ?? f.answer,
    })
    setIsNew(false)
    setHits(null)
    setPreview(false)
    setMsg('')
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof AdminApiError ? `${e.info.message} (${e.info.code})` : '서버에 닿지 않아요')
    } finally {
      setBusy(false)
    }
  }

  const current = edit && items?.find((f) => f.id === edit.id)
  const set = (patch: Partial<FaqDraft>) => {
    setEdit((e) => (e ? { ...e, ...patch } : e))
    setHits(null)
  }

  const save = () =>
    run(async () => {
      if (!edit) return
      await saveFaq(edit)
      setIsNew(false)
      setMsg('초안을 저장했어요. 앱에는 게시해야 보여요.')
      await load()
    })

  const publish = () =>
    run(async () => {
      if (!edit) return
      if (hits === null) {
        const r = await checkWords(`${edit.question}\n${edit.answer}`)
        if (r.hits.length) {
          setHits(r.hits)
          return
        }
      }
      await saveFaq(edit)
      const f = await publishFaq(edit.id)
      setIsNew(false)
      setHits(null)
      setMsg(`게시했어요(판 ${f.version}). 앱이 다음 실행 때 받아요.`)
      await load()
    })

  const unpublish = () =>
    run(async () => {
      if (!edit) return
      await unpublishFaq(edit.id)
      setMsg('앱에서 내렸어요.')
      await load()
    })

  const onImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    run(async () => {
      let data: unknown
      try {
        data = JSON.parse(await f.text())
      } catch {
        throw new AdminApiError({ status: 422, code: 'JSON', message: 'JSON 파일이 아니에요' })
      }
      if (!Array.isArray(data))
        throw new AdminApiError({ status: 422, code: 'JSON', message: '목록(JSON 배열)이 아니에요' })
      const r = await importFaq(data)
      setMsg(`${r.imported}건을 초안으로 가져왔어요. 한 줄씩 보고 게시해 주세요.`)
      await load()
    })
    e.target.value = ''
  }

  return (
    <>
      <Head
        back={{ label: '문의함', path: '/support' }}
        title="자주 묻는 질문"
        note="7번 · 앱 자주 묻는 질문(X11 · X11a) · 게시한 판만 앱에 가요"
        go={go}
        tabs={SUPPORT_TABS('faq')}
      />
      <section className="a-panel" aria-label="질문 목록">
        <div className="a-panel-head">
          <h2 className="a-h2">질문 목록</h2>
          <div className="a-btns">
            <button
              type="button"
              className="a-btn-outline a-btn-pad"
              onClick={() => {
                setEdit({ ...EMPTY, order: (items?.length ?? 0) + 1 })
                setIsNew(true)
                setHits(null)
                setPreview(false)
                setMsg('')
              }}
            >
              새 질문
            </button>
            <a className="a-btn-outline a-btn-pad" href={FAQ_EXPORT_URL} download="dana_faq.json">
              내보내기(JSON)
            </a>
            <button type="button" className="a-btn-outline a-btn-pad" onClick={() => file.current?.click()}>
              가져오기
            </button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={onImport} />
          </div>
        </div>
        <SortTable
          rows={items}
          cols={[
            { label: '순서', by: (f) => f.order },
            { label: '분류', by: (f) => wordOf(cats, f.category) },
            { label: '질문', by: (f) => f.draft_question ?? f.question },
            { label: '상태', by: (f) => stateWord(f) },
            { label: '도움이 됐어요', by: (f) => helpWord(f) },
          ]}
          status={(f) => stateWord(f)}
          empty="아직 질문이 없어요. '새 질문'으로 더해 주세요."
          emptyClass="a-empty"
        >
          {(f, _i, no) => (
            <tr key={f.id} aria-selected={edit?.id === f.id && !isNew}>
              {no}
              <td>{f.order}</td>
              <td>{wordOf(cats, f.category)}</td>
              <td>
                <button type="button" className="a-link a-link-btn" onClick={() => pick(f)}>
                  {f.draft_question ?? f.question}
                </button>
              </td>
              <td>{stateWord(f)}</td>
              <td className={f.warn ? 'a-warn-text' : undefined}>
                {helpWord(f)}
                {f.warn ? " · '안 됐어요' 30% 넘음" : ''}
              </td>
            </tr>
          )}
        </SortTable>
      </section>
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
      <div className="a-cols">
        {edit && (
          <section className="a-panel a-col" aria-label="고치기">
            <h2 className="a-h2">{isNew ? '새 질문' : `${edit.order} · 고치기`}</h2>
            {isNew && (
              <label className="a-field">
                ID(영문 소문자 · 숫자 · -, 앱이 질문을 알아보는 이름)
                <input
                  className="a-input"
                  value={edit.id}
                  maxLength={40}
                  onChange={(e) => set({ id: e.target.value.toLowerCase() })}
                />
              </label>
            )}
            <label className="a-field">
              질문
              <input
                className="a-input"
                value={edit.question}
                maxLength={200}
                onChange={(e) => set({ question: e.target.value })}
              />
            </label>
            <label className="a-field">
              답
              <textarea
                className="a-textarea"
                value={edit.answer}
                maxLength={2000}
                onChange={(e) => set({ answer: e.target.value })}
              />
            </label>
            <div className="a-field a-field-row">
              <label className="a-field">
                분류
                <select className="a-select" value={edit.category} onChange={(e) => set({ category: e.target.value })}>
                  {Object.entries(cats).map(([k, w]) => (
                    <option key={k} value={k}>
                      {w}
                    </option>
                  ))}
                </select>
              </label>
              <label className="a-field">
                순서
                <input
                  className="a-input a-input-short"
                  type="number"
                  min={0}
                  max={999}
                  value={edit.order}
                  onChange={(e) => set({ order: Number(e.target.value) || 0 })}
                />
              </label>
            </div>
            {hits && hits.length > 0 && (
              <div className="a-warnbox" role="alert">
                금지어 검사: {hits.map((h) => `${HIT_WORD[h.kind]} '${h.word}'`).join(' · ')}. 고치거나, 그대로
                게시하려면 한 번 더 눌러 주세요.
              </div>
            )}
            <div className="a-btns">
              <button
                type="button"
                className="a-btn-primary a-btn-pad"
                disabled={busy || !edit.id || !edit.question.trim() || !edit.answer.trim()}
                onClick={publish}
              >
                {hits && hits.length > 0 ? '그대로 게시' : '게시'}
              </button>
              <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setPreview((p) => !p)}>
                미리 보기
              </button>
              <button
                type="button"
                className="a-btn-outline a-btn-pad"
                disabled={busy || !edit.id || !edit.question.trim() || !edit.answer.trim()}
                onClick={save}
              >
                초안 저장
              </button>
              {current?.published && (
                <button type="button" className="a-btn-outline a-btn-pad" disabled={busy} onClick={unpublish}>
                  앱에서 내리기
                </button>
              )}
            </div>
          </section>
        )}
        <section className="a-panel a-side" aria-label="반영">
          <h2 className="a-h2">반영</h2>
          <p className="a-note a-lines">
            · 게시하면 앱이 다음 실행 때 받아 폰에 둠(연결 없어도 봄, FR-COM-006)
            <br />· 고치는 동안에는 앱에 앞 판이 그대로 보여요(초안은 폰에 가지 않음)
            <br />· '안 됐어요'가 30%를 넘는 질문(5명 이상)은 주황으로 표시
            <br />· 의료 판단 · 약 이름은 쓰지 않음(게시 전 금지어 검사)
            <br />· 가져오기는 초안으로만 들어와요
          </p>
          {preview && edit && (
            <div className="a-preview" aria-label="앱 X11a 미리 보기">
              <span className="a-preview-cat">{cats[edit.category] ?? '분류 없음'}</span>
              <span className="a-preview-q">{edit.question || '질문'}</span>
              <span className="a-preview-a">{edit.answer || '답'}</span>
              <span className="a-preview-foot">도움이 됐어요 · 안 됐어요</span>
            </div>
          )}
        </section>
      </div>
    </>
  )
}
