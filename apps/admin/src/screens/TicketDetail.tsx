import { useEffect, useState } from 'react'
import { AdminApiError } from '../api/client'
import {
  checkWords,
  getTicket,
  photoUrl,
  sendReply,
  setMeta,
  setStage,
  type Hit,
  type Ticket,
  type TicketRow,
} from '../api/support'
import { alias } from '../data/alias'
import { CAT_WORD, HIT_WORD, KIND_WORD, STAGE_WORD, STEPS, TRIAGE, statusWord, when } from '../data/support'
import { verWord, wordOf } from '../data/format'

const phoneWord = (p: NonNullable<Ticket['messages'][number]['phone']>) =>
  [p.app_ver && verWord(p.app_ver), p.web_ver && verWord(p.web_ver), p.model, p.os].filter(Boolean).join(' · ')

const TARGET = { this: '이 폰', child: '아이 폰' } as Record<string, string>

/**
 * 문의 하나(ADM-N7-1 답 쓰기 + ADM-F2-1 단계 · 분류 · 연결된 정보).
 * 단계를 누르면 앱 상태가 대응표대로 바뀐다(A4 제안 2). 답은 금지어 검사 뒤 보냄(제안 3, 경고만).
 * 모든 쓰기는 서버가 이유를 자동으로 채워 감사에 남긴다(제안 4).
 */
export function TicketDetail({ id, go, onChanged }: { id: string; go: (path: string) => void; onChanged: () => void }) {
  const [t, setT] = useState<Ticket | null>(null)
  const [error, setError] = useState('')
  const [answer, setAnswer] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [assignee, setAssignee] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')

  const fail = (e: unknown) => setError(e instanceof AdminApiError ? e.info.message : '서버에 닿지 않아요')

  useEffect(() => {
    let live = true
    getTicket(id)
      .then((x) => {
        if (!live) return
        setT(x)
        setAssignee(x.assignee ?? '')
      })
      .catch(fail)
    return () => {
      live = false
    }
  }, [id])

  const apply = (row: TicketRow, msg: string) => {
    setT((cur) => (cur ? { ...cur, ...row } : cur))
    setDone(msg)
    setError('')
    onChanged()
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  if (error && !t)
    return (
      <p className="a-error" role="alert">
        {error}
      </p>
    )
  if (!t) return <p className="a-sub">문의를 여는 중…</p>

  const steps = STEPS[t.kind]
  const at = steps.indexOf(t.stage as never)
  const first = t.messages.find((m) => m.author === 'user')

  const send = () =>
    run(async () => {
      const text = answer.trim()
      if (!text) return
      if (hits === null) {
        const r = await checkWords(text)
        if (r.hits.length) {
          setHits(r.hits)
          return
        }
      }
      const row = await sendReply(t.id, text)
      const fresh = await getTicket(t.id)
      setT(fresh)
      setAnswer('')
      setHits(null)
      apply(row, '답을 보냈어요. 1분 안에 앱 문의 보기(X12b)에 보여요.')
    })

  const docs = (t.files ?? []).filter((f) => !f.purged && !f.mime.startsWith('image/'))
  const gone = (t.files ?? []).filter((f) => f.purged).length

  return (
    <div className="a-detail" aria-label={`${t.ref_no} 상세`}>
      <div className="a-title-row">
        <h2 className="a-h2-lg">
          {t.ref_no} · {KIND_WORD[t.kind]} · {wordOf(CAT_WORD, t.category)}
          {t.group ? ` · ${t.group}` : ''}
          {t.target_device && TARGET[t.target_device] ? ` · ${TARGET[t.target_device]}` : ''}
        </h2>
        <span className="a-app-state">앱: {statusWord(t.status, t.kind)}</span>
      </div>
      {t.title && <p className="a-quote">“{t.title}”</p>}
      <div className="a-stages" role="group" aria-label="처리 단계(누르면 앱 상태가 함께 바뀜)">
        {steps.map((s, i) => (
          <button
            key={s}
            type="button"
            className="a-stage"
            data-state={i < at ? 'done' : i === at ? 'now' : 'todo'}
            aria-current={i === at ? 'step' : undefined}
            disabled={busy || i === at}
            onClick={() => run(async () => apply(await setStage(t.id, s), `단계를 '${STAGE_WORD[s]}'(으)로 바꿨어요.`))}
          >
            {s === 'received' ? `접수 ${when(t.created_at).split(' ')[1]}` : STAGE_WORD[s]}
          </button>
        ))}
      </div>
      {done && (
        <p className="a-done" role="status">
          {done}
        </p>
      )}
      {error && (
        <p className="a-error" role="alert">
          {error}
        </p>
      )}
      <div className="a-cols">
        <div className="a-col">
          <section className="a-panel" aria-label="대화">
            <div className="a-panel-head">
              <h3 className="a-h2">대화</h3>
              <span className="a-note">
                이 문의 안에서만 보여요 · 암호화 · 본문 1년 · 붙인 것 고친 뒤 30일(가장 길게 90일) 보관
              </span>
            </div>
            {t.messages.map((m) => (
              <div key={m.id} className="a-msg" data-author={m.author}>
                <span className="a-msg-meta">
                  {m.author === 'operator' ? '운영팀' : '사용자'} · {when(m.created_at)}
                  {m.phone ? ` · ${phoneWord(m.phone)}` : ''}
                </span>
                {m.body}
              </div>
            ))}
            {t.photos.length > 0 && (
              <div className="a-photos" aria-label="사용자가 붙인 사진">
                {t.photos.map((p, i) => (
                  <a key={p} href={photoUrl(t.id, p)} target="_blank" rel="noreferrer" className="a-photo">
                    <img src={photoUrl(t.id, p)} alt={`사진 ${i + 1}`} className="a-photo-img" />
                  </a>
                ))}
              </div>
            )}
            {docs.length > 0 && (
              <ul className="a-files" aria-label="사용자가 붙인 문서">
                {docs.map((f) => (
                  <li key={f.id}>
                    <a href={photoUrl(t.id, f.id)} download>
                      {f.name ?? '문서'}
                    </a>{' '}
                    <small>{Math.max(1, Math.round(f.size / 1024)).toLocaleString()}KB</small>
                  </li>
                ))}
              </ul>
            )}
            {gone > 0 && <p className="a-note">붙인 것 {gone}개는 보관 기간이 지나 지웠어요.</p>}
            {t.kind === 'bug' && (
              <p className="a-note">
                폰이 읽은 글 · 사전 맞추기 대조 표는 읽은 값 붙이기(파일럿 전) 때 열려요. 지금은 오류 접수(X13 · C13)에
                붙인 사진과 문서만 있어요.
              </p>
            )}
          </section>
          <section className="a-panel" aria-label="답 쓰기">
            <h3 className="a-h2">{t.ref_no} · 답 쓰기</h3>
            {first && <p className="a-quote-sm">“{first.body.split('\n')[0]}”</p>}
            <label className="a-field">
              답 (1분 안에 앱 문의 보기(X12b)에 보여요 · 실명·병명·약 이름 없이, 몸이나 약 판단은 '의료진과 상담'으로)
              <textarea
                className="a-textarea"
                value={answer}
                maxLength={2000}
                onChange={(e) => {
                  setAnswer(e.target.value)
                  setHits(null)
                }}
              />
            </label>
            {hits && hits.length > 0 && (
              <div className="a-warnbox" role="alert">
                금지어 검사: {hits.map((h) => `${HIT_WORD[h.kind]} '${h.word}'`).join(' · ')}. 고치거나, 그대로 보내려면
                한 번 더 눌러 주세요.
              </div>
            )}
            <div className="a-btns">
              <button
                type="button"
                className="a-btn-primary a-btn-pad"
                disabled={busy || !answer.trim()}
                onClick={send}
              >
                {hits && hits.length > 0 ? '그대로 보내기' : '답 보내기'}
              </button>
            </div>
          </section>
          <section className="a-panel" aria-label="분류">
            <h3 className="a-h2">분류</h3>
            <div className="a-radios" role="radiogroup" aria-label="문의 종류">
              {TRIAGE.map((k) => (
                <label key={k.key} className="a-radio-card">
                  <input
                    type="radio"
                    name={`triage-${t.id}`}
                    checked={t.triage === k.key}
                    disabled={busy}
                    onChange={() =>
                      run(async () => apply(await setMeta(t.id, { triage: k.key }), `${k.label}(으)로 분류했어요.`))
                    }
                  />
                  {k.label}
                </label>
              ))}
            </div>
            <span className="a-note">
              결함이면 결함대장에도 같은 번호로 올려요. 종료할 때 결함은 앱에 '고침', 그 밖은 '해결됐어요'.
            </span>
          </section>
        </div>
        <aside className="a-aside">
          <section className="a-panel a-info" aria-label="연결된 정보">
            <h3 className="a-h2-sm">연결된 정보</h3>
            <span>사람 {alias('person', t.person_id)}</span>
            {t.device_info && (
              <>
                <span>
                  앱 {verWord(t.device_info.app_ver)} · 화면 {verWord(t.device_info.web_ver)}
                </span>
                <span>
                  기기 {t.device_info.model ?? '—'} · {t.device_info.os ?? '—'}
                </span>
                {t.device_info.sent_at && <span>보낸 때 {when(t.device_info.sent_at)}</span>}
              </>
            )}
            <span>
              받은 때 {when(t.created_at)} · 바뀐 때 {when(t.updated_at)}
            </span>
            {t.resolved_by && <span>종료: {t.resolved_by === 'user' ? "사용자 '해결됐어요'" : '운영자'}</span>}
            {t.fixes?.map((f) => (
              <span key={`${f.pr_no}-${f.fixed_at}`}>
                처리 완료: {f.summary} · {f.pr_no ? `PR #${f.pr_no}` : 'PR 없음'} · 판 {f.deploy_ver ?? '—'} ·{' '}
                {when(f.fixed_at)}
              </span>
            ))}
            <span className="a-note">
              사용자가 직접 붙인 사진과 문서만 서버에 있어요. 열어 본 것도 감사에 남아요. 문서는 내려받아 백신이 켜진
              컴퓨터에서 여세요.
            </span>
          </section>
          {t.device_info?.trail && t.device_info.trail.length > 0 && (
            <section className="a-panel a-info" aria-label="진단 기록" data-testid="ticket-trail">
              <h3 className="a-h2-sm">진단 기록 · 최근 약 시각 바뀜 {t.device_info.trail.length}건</h3>
              <ol className="a-trail">
                {[...t.device_info.trail].reverse().map((e, i) => (
                  <li key={i}>
                    <b>{when(e.at)}</b> · {e.screen_word} · {e.what_word}
                    {e.row ? ` (줄 ${e.row})` : ''}: {e.from_word ?? '없음'} → {e.to_word ?? '없음'}
                    {e.via_word && <small>입력 {e.via_word}</small>}
                  </li>
                ))}
              </ol>
              <span className="a-note">폰이 신고 때 붙인 것이에요. 시각 · 칸 · 날짜 · 화면 이름만 있어요.</span>
            </section>
          )}
          {t.kind === 'bug' && (
            <a
              className="a-btn-primary a-btn-block"
              href="/drugs"
              onClick={(e) => {
                e.preventDefault()
                go('/drugs')
              }}
            >
              약·OCR에서 원인 확인 ›
            </a>
          )}
          <div className="a-assign">
            <input
              className="a-input"
              aria-label="담당"
              placeholder="담당(역할·세션 이름)"
              maxLength={20}
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
            />
            <button
              type="button"
              className="a-btn-outline a-btn-block"
              disabled={busy || assignee.trim() === (t.assignee ?? '')}
              onClick={() =>
                run(async () => apply(await setMeta(t.id, { assignee: assignee.trim() }), '담당을 바꿨어요.'))
              }
            >
              담당: {assignee.trim() || '비움'} 지정
            </button>
          </div>
          <section className="a-panel" aria-label="상태 대응 · 알림">
            <h3 className="a-h2-sm">상태 대응 · 알림</h3>
            <table className="a-table">
              <thead>
                <tr>
                  <th>관리자 내부 단계</th>
                  <th>앱 상태</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>접수</td>
                  <td>문의 받음 / 신고 받음</td>
                </tr>
                <tr>
                  <td>분류 · 담당 · 조치{t.kind === 'bug' ? ' · 수정 판 배포 · 재시험' : ''}</td>
                  <td>확인 중</td>
                </tr>
                <tr>
                  <td>답 보냄</td>
                  <td>답이 왔어요</td>
                </tr>
                <tr>
                  <td>종료(사용자 '해결됐어요' 또는 운영자)</td>
                  <td>해결됐어요 / 고침</td>
                </tr>
              </tbody>
            </table>
            <span className="a-note">
              상태가 바뀔 때마다 앱 알림(확인 중 포함) · 약 알림·기록은 바로 메일, 그 밖은 하루 한 번
            </span>
          </section>
        </aside>
      </div>
    </div>
  )
}
