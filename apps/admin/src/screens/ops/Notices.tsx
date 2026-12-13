import { useCallback, useEffect, useState } from 'react'
import { listNotices, saveNotice, type Notice, type NoticeIn, type NoticeList } from '../../api/a6'
import { AdminApiError } from '../../api/client'
import { Head } from '../Head'

const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const STATE_WORD: Record<Notice['state'], string> = {
  live: '게시',
  waiting: '게시 전',
  ended: '기간 끝',
  hidden: '내림',
}
const short = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')

const blank = (): NoticeIn => ({
  title: '',
  body: '',
  link: '',
  starts: todaySeoul(),
  ends: null,
  pinned: false,
  important: false,
  published: true,
})

type Confirm = { audience: number; week_news: number; week_limit: number }

/**
 * ADM-N13 공지사항(P0, AQ-04) — 관리자 와이어프레임 v4.2 ⑬. 앱 더보기 › 공지(X17 · X17a), 중요 공지는 다나 소식 방(C12).
 * 중요 공지를 새로 게시할 때는 한 번 더 확인(가족 폰 알림은 되돌릴 수 없음), 이번 주 소식 상한을 넘으면 경고만(A6 제안 4).
 */
export function Notices({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<NoticeList | null>(null)
  const [edit, setEdit] = useState<NoticeIn>(blank)
  const [editId, setEditId] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(
    () =>
      listNotices()
        .then(setData)
        .catch(() => setError('공지 목록을 받지 못했어요')),
    [],
  )
  useEffect(() => {
    load()
  }, [load])

  const set = (patch: Partial<NoticeIn>) => {
    setEdit((e) => ({ ...e, ...patch }))
    setConfirm(null)
  }
  const pick = (n: Notice) => {
    setEditId(n.id)
    setEdit({
      title: n.title,
      body: n.body,
      link: n.link,
      starts: n.starts,
      ends: n.ends,
      pinned: n.pinned,
      important: n.important,
      published: n.published,
    })
    setConfirm(null)
    setMsg('')
    setError('')
  }

  const submit = async (patch: Partial<NoticeIn>) => {
    setBusy(true)
    setError('')
    try {
      const r = await saveNotice(editId, { ...edit, ...patch })
      const said = [
        r.published
          ? r.state === 'live'
            ? '게시했어요. 앱이 다음에 열 때 받아요.'
            : '저장했어요(게시 기간 전).'
          : '앱에서 내렸어요.',
        r.signal
          ? `가족 폰 ${r.signal.sent}대에 알림 신호를 보냈어요${r.signal.failed ? `(${r.signal.failed}대 실패)` : ''}.`
          : '',
        r.week_warn ? '이번 주 소식 상한(주 1회)을 넘었어요.' : '',
      ]
      setMsg(said.filter(Boolean).join(' '))
      setConfirm(null)
      setEditId(r.id)
      setEdit((e) => ({ ...e, ...patch, confirm: undefined }))
      await load()
    } catch (e) {
      if (e instanceof AdminApiError && e.info.code === 'ADM0062') {
        const extra = e.info as unknown as Partial<Confirm>
        setConfirm({
          audience: extra.audience ?? data?.audience ?? 0,
          week_news: extra.week_news ?? data?.week_news ?? 0,
          week_limit: extra.week_limit ?? 1,
        })
      } else setError(e instanceof AdminApiError ? e.info.message : '서버에 닿지 않아요')
    } finally {
      setBusy(false)
    }
  }
  const ready = edit.title.trim() !== '' && edit.body.trim() !== '' && edit.starts !== ''
  const current = editId ? data?.items.find((n) => n.id === editId) : undefined
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="공지사항"
        note="13번 · P0 (AQ-04) · 앱 더보기 › 공지(X17 · X17a) · 중요 공지는 다나 소식 방(C12)"
        go={go}
      />
      <section className="a-panel" aria-label="공지 목록">
        <div className="a-panel-head">
          <h2 className="a-h2">공지 목록</h2>
          <button
            type="button"
            className="a-btn-outline a-btn-sm"
            onClick={() => {
              setEditId(null)
              setEdit(blank())
              setConfirm(null)
              setMsg('')
            }}
          >
            새 공지
          </button>
        </div>
        <table className="a-table">
          <thead>
            <tr>
              <th>제목</th>
              <th>기간</th>
              <th>고정 · 중요</th>
              <th>상태</th>
              <th>읽음</th>
            </tr>
          </thead>
          <tbody>
            {data && data.items.length === 0 && (
              <tr>
                <td colSpan={5} className="a-empty">
                  아직 공지가 없어요
                </td>
              </tr>
            )}
            {data?.items.map((n) => (
              <tr
                key={n.id}
                aria-selected={n.id === editId}
                className={n.state === 'hidden' ? 'is-off-row' : undefined}
              >
                <td>
                  <button type="button" className="a-link a-link-btn" onClick={() => pick(n)}>
                    {n.title}
                  </button>
                </td>
                <td>
                  {short(n.starts)}~{short(n.ends)}
                </td>
                <td>{[n.pinned && '고정', n.important && '중요'].filter(Boolean).join(' · ') || '—'}</td>
                <td>
                  {STATE_WORD[n.state]}
                  {n.link === 'X14c' ? ' · X14c 연결' : ''}
                </td>
                <td>
                  {n.reads} / {data.audience}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="a-cols">
        <section className="a-panel a-col" aria-label="공지 쓰기">
          <h2 className="a-h2">{editId ? '공지 고치기' : '새 공지'}</h2>
          <label className="a-field">
            제목
            <input
              className="a-input"
              value={edit.title}
              maxLength={60}
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
          <label className="a-field">
            본문 (글과 링크만)
            <textarea
              className="a-textarea a-textarea-sm"
              value={edit.body}
              maxLength={2000}
              onChange={(e) => set({ body: e.target.value })}
            />
          </label>
          <div className="a-row a-top">
            <div className="a-field">
              게시 기간
              <span className="a-row">
                <input
                  className="a-input a-input-date"
                  type="date"
                  aria-label="시작 날"
                  value={edit.starts}
                  onChange={(e) => set({ starts: e.target.value })}
                />
                ~
                <input
                  className="a-input a-input-date"
                  type="date"
                  aria-label="끝 날"
                  value={edit.ends ?? ''}
                  onChange={(e) => set({ ends: e.target.value || null })}
                />
              </span>
            </div>
            <div className="a-field">
              표시
              <span className="a-checkline">
                <label>
                  <input type="checkbox" checked={edit.pinned} onChange={(e) => set({ pinned: e.target.checked })} />{' '}
                  상단 고정
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={edit.important}
                    onChange={(e) => set({ important: e.target.checked })}
                  />{' '}
                  중요(소식 방 한 줄 + 알림)
                </label>
              </span>
            </div>
          </div>
          <label className="a-field">
            글 안 링크
            <select className="a-select" value={edit.link} onChange={(e) => set({ link: e.target.value })}>
              <option value="">없음(공지 보기)</option>
              {Object.entries(data?.links ?? {}).map(([k, w]) => (
                <option key={k} value={k}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          {confirm && (
            <div className="a-warnbox" role="alert">
              중요 공지는 가족 폰 {confirm.audience}명(아이 폰 빼고)에게 알림이 가요. 알림은 되돌릴 수 없어요. 이번 주
              소식 {confirm.week_news}/{confirm.week_limit}
              {confirm.week_news >= confirm.week_limit ? ' — 주 1회 상한을 넘어요.' : '.'}
              <div className="a-btns">
                <button
                  type="button"
                  className="a-btn-primary a-btn-pad"
                  disabled={busy}
                  onClick={() => submit({ published: true, confirm: true })}
                >
                  알림 보내고 게시
                </button>
                <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setConfirm(null)}>
                  그만두기
                </button>
              </div>
            </div>
          )}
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
          <div className="a-btns">
            <button
              type="button"
              className="a-btn-primary a-btn-pad"
              disabled={busy || !ready}
              onClick={() => submit({ published: true })}
            >
              게시
            </button>
            <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setPreview((p) => !p)}>
              미리 보기
            </button>
            {current?.published && (
              <button
                type="button"
                className="a-btn-outline a-btn-pad"
                disabled={busy}
                onClick={() => submit({ published: false })}
              >
                앱에서 내리기
              </button>
            )}
          </div>
        </section>
        <section className="a-panel a-side" aria-label="규칙">
          <h2 className="a-h2">규칙</h2>
          <p className="a-note a-lines">
            · 다나 소식 방 글은 공지 포함 주 1회(이번 주 {data?.week_news ?? 0}/{data?.week_limit ?? 1}, B-11)
            <br />· 아이 폰에는 없음 · 성인 · 보호자만
            <br />· 대상 지정(역할 · 앱 판 · 가구 플래그) · 예약 게시는 <span className="s-tier">P1</span>
            <br />· 팝업 공지는 나중(P2)
            <br />· 알림 한 줄은 다음 앱(APK)부터, 그 전엔 앱을 열면 소식 방에 보여요
          </p>
          {preview && (
            <div className="a-preview" aria-label="앱 X17a 미리 보기">
              <span className="a-preview-cat">{edit.important ? '중요 공지' : '공지'}</span>
              <span className="a-preview-q">{edit.title || '제목'}</span>
              <span className="a-preview-a">{edit.body || '본문'}</span>
              {edit.link && <span className="a-preview-foot">{data?.links[edit.link] ?? edit.link} ›</span>}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
