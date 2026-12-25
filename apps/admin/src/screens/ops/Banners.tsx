import { useCallback, useEffect, useState } from 'react'
import { listBanners, saveBanner, type Banner, type BannerIn, type BannerList } from '../../api/a6'
import { AdminApiError } from '../../api/client'
import { Head } from '../Head'

const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const short = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')

const blank = (order: number): BannerIn => ({
  title: '',
  sub: '',
  alt_text: '',
  link: 'MN1',
  starts: todaySeoul(),
  ends: null,
  order,
  on: true,
})

/**
 * ADM-N14 홈 · 배너(서비스 배너 P0, AQ-05) — 관리자 와이어프레임 v4.2 ⑭. 앱 H1 오늘 약 아래 한 칸, 순서대로 3장까지.
 * 그림 올리기는 미룸(앱 H1이 그림을 쓰지 않음, A6 제안 5): 대체 글만. 누르면은 앱이 아는 곳(MN1 · X3 · X14c · 공지)만.
 */
export function Banners({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<BannerList | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [edit, setEdit] = useState<BannerIn>(() => blank(1))
  const [big, setBig] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(
    () =>
      listBanners()
        .then((r) => {
          setData(r)
          return r
        })
        .catch(() => {
          setError('배너 목록을 받지 못했어요')
          return null
        }),
    [],
  )
  const pick = (b: Banner) => {
    setEditId(b.id)
    setEdit({
      title: b.title,
      sub: b.sub,
      alt_text: b.alt_text,
      link: b.link,
      starts: b.starts,
      ends: b.ends,
      order: b.order,
      on: b.on,
    })
    setMsg('')
    setError('')
  }
  useEffect(() => {
    load().then((r) => {
      if (r?.items[0]) pick(r.items[0])
    })
  }, [load])

  const set = (patch: Partial<BannerIn>) => setEdit((e) => ({ ...e, ...patch }))
  const where = (link: string) =>
    data?.links[link] ??
    (link.startsWith('notice:')
      ? `공지 · ${data?.notices.find((n) => n.link === link)?.title ?? ''}`
      : `이름 없는 화면(${link})`)

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await saveBanner(editId, edit)
      setData(r)
      setEditId(r.saved ?? editId)
      const saved = r.items.find((b) => b.id === r.saved)
      setMsg(
        `저장했어요(판 ${saved?.version ?? ''}). 앱이 홈을 열 때 받아요.` +
          (r.over ? ` 켜진 배너가 ${r.live}장이라 순서 앞 ${r.max}장만 보여요.` : ''),
      )
    } catch (e) {
      setError(e instanceof AdminApiError ? e.info.message : '서버에 닿지 않아요')
    } finally {
      setBusy(false)
    }
  }
  const ready = edit.title.trim() !== '' && edit.link !== '' && edit.starts !== ''
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="홈 · 배너"
        note="14번 · 서비스 배너 P0 · 앱 H1 오늘 약 아래 칸 1곳"
        go={go}
      />
      <section className="a-panel" aria-label="배너 목록">
        <div className="a-panel-head">
          <h2 className="a-h2">배너 (최대 {data?.max ?? 3}장 · 순서대로)</h2>
          <button
            type="button"
            className="a-btn-outline a-btn-sm"
            onClick={() => {
              setEditId(null)
              setEdit(blank((data?.items.length ?? 0) + 1))
              setMsg('')
            }}
          >
            새 배너
          </button>
        </div>
        <table className="a-table">
          <thead>
            <tr>
              <th>순서</th>
              <th>제목</th>
              <th>누르면</th>
              <th>기간</th>
              <th>켜짐</th>
              <th>노출 · 누름 · 닫기</th>
            </tr>
          </thead>
          <tbody>
            {data && data.items.length === 0 && (
              <tr>
                <td colSpan={6} className="a-empty">
                  아직 배너가 없어요
                </td>
              </tr>
            )}
            {data?.items.map((b, i) => (
              <tr key={b.id} aria-selected={b.id === editId} className={b.on ? undefined : 'is-off-row'}>
                <td>{b.order}</td>
                <td>
                  <button type="button" className="a-link a-link-btn" onClick={() => pick(b)}>
                    {b.title}
                  </button>
                </td>
                <td>{where(b.link)}</td>
                <td>
                  {short(b.starts)}~{short(b.ends)}
                </td>
                <td>{b.on ? (b.live && !b.shown ? '켬 · 4번째 이후 안 보임' : '켬') : '끔'}</td>
                <td>—{i === 0 && <span className="s-tier a-gap-l">지표 P1</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="a-cols">
        <section className="a-panel a-col" aria-label="배너 고치기">
          <h2 className="a-h2">{editId ? `${edit.order} · 고치기` : '새 배너'}</h2>
          <div className="a-field">
            제목 · 부제
            <span className="a-row">
              <input
                className="a-input a-grow"
                aria-label="제목"
                value={edit.title}
                maxLength={40}
                onChange={(e) => set({ title: e.target.value })}
              />
              <input
                className="a-input a-grow"
                aria-label="부제"
                value={edit.sub}
                maxLength={60}
                onChange={(e) => set({ sub: e.target.value })}
              />
            </span>
          </div>
          <label className="a-field">
            대체 글 (그림 올리기는 앱이 그림을 쓸 때 — 지금은 카메라 아이콘)
            <input
              className="a-input"
              value={edit.alt_text}
              maxLength={100}
              onChange={(e) => set({ alt_text: e.target.value })}
            />
          </label>
          <label className="a-field">
            누르면 (정해진 화면 ID 목록에서만)
            <select className="a-select" value={edit.link} onChange={(e) => set({ link: e.target.value })}>
              {Object.entries(data?.links ?? {}).map(([k, w]) => (
                <option key={k} value={k}>
                  앱 화면 {w}
                </option>
              ))}
              {data?.notices.map((n) => (
                <option key={n.link} value={n.link}>
                  공지 · {n.title}
                </option>
              ))}
            </select>
          </label>
          <div className="a-row a-top">
            <div className="a-field">
              기간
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
            <label className="a-field">
              순서
              <input
                className="a-input a-input-num"
                type="number"
                min={1}
                max={99}
                value={edit.order}
                onChange={(e) => set({ order: Number(e.target.value) || 1 })}
              />
            </label>
            <label className="a-field">
              켜짐
              <span className="a-checkline">
                <input type="checkbox" checked={edit.on} onChange={(e) => set({ on: e.target.checked })} /> 켬
              </span>
            </label>
          </div>
          {msg && (
            <p className={data?.over ? 'a-warnbox' : 'a-done'} role="status">
              {msg}
            </p>
          )}
          {error && (
            <p className="a-error" role="alert">
              {error}
            </p>
          )}
          <div className="a-btns">
            <button type="button" className="a-btn-primary a-btn-pad" disabled={busy || !ready} onClick={save}>
              저장
            </button>
            <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setBig((b) => !b)}>
              큰 글씨로 미리 보기
            </button>
          </div>
        </section>
        <section className="a-panel a-side" aria-label="규칙">
          <h2 className="a-h2">규칙</h2>
          <p className="a-note a-lines">
            · 다음 약이 1시간 안이거나 답할 물음이 열려 있으면 칸을 접음
            <br />· 저절로 넘기지 않음 · 손으로 넘김 · 닫기와 '7일 동안 보지 않기'
            <br />· 아이 · 어르신 화면에는 없음 · 못 받으면 칸째 숨김
            <br />· 소식 방 주 1회에 세지 않음(알림 없음)
            <br />· 대상 지정 · 예약 · 두 사람 승인 <span className="s-tier">P1</span> · 광고 배너{' '}
            <span className="s-tier">P2</span>
          </p>
          {big && (
            <div className={`a-banner-preview is-big`} aria-label="앱 H1 배너 큰 글씨 미리 보기">
              <strong>{edit.title || '제목'}</strong>
              {edit.sub && <small>{edit.sub} ›</small>}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
