import { useCallback, useEffect, useState } from 'react'
import {
  answerQuestion,
  keyBytes,
  listQuestions,
  pushKey,
  subscribePush,
  testPush,
  type AutoQuestion,
} from '../api/auto'
import { AdminApiError } from '../api/client'
import { when } from '../data/support'
import { Head, SUPPORT_TABS } from './Head'

/**
 * 자동 처리 질문(오류 신고 자동 처리 설계안 v4.0 6절, 희성님 12/20 09:48 '메일 + 관리자 웹 앱').
 * 위: 이 폰에서 알림 받기(홈 화면 설치 + 웹 푸시). 아래: 자동 실행이 묻는 것 — 고르면 답 메일이 가고 다음 실행이 읽는다.
 * 질문 글은 번호 · 화면 ID · 선택지 이름뿐(신고 글 · 약 이름 없음).
 */
export function AutoQuestions({ go }: { go: (path: string) => void }) {
  const [items, setItems] = useState<AutoQuestion[] | null>(null)
  const [error, setError] = useState('')
  const [pushState, setPushState] = useState('')
  const [busy, setBusy] = useState('')

  const fail = (e: unknown, word: string) => setError(e instanceof AdminApiError ? e.info.message : word)

  const load = useCallback(() => {
    listQuestions()
      .then((r) => {
        setItems(r.items)
        setError('')
      })
      .catch((e: unknown) => fail(e, '질문 목록을 받지 못했어요'))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const turnOnPush = async () => {
    setPushState('')
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushState('이 브라우저는 알림을 받을 수 없어요. 폰 크롬에서 열어 주세요.')
      return
    }
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        setPushState('알림이 꺼져 있어요. 크롬 설정 › 사이트 설정 › 알림에서 허용해 주세요.')
        return
      }
      const { public_key } = await pushKey()
      if (!public_key) {
        setPushState('서버 알림 키가 아직 없어요.')
        return
      }
      const reg = await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
      const old = await reg.pushManager.getSubscription()
      const sub =
        old ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(public_key) }))
      await subscribePush(sub.endpoint)
      setPushState('이 폰에서 알림을 받아요.')
    } catch (e: unknown) {
      setPushState(e instanceof AdminApiError ? e.info.message : '알림 켜기에 실패했어요. 다시 눌러 주세요.')
    }
  }

  const sendTest = () =>
    testPush()
      .then((r) => setPushState(r.sent > 0 ? `시험 알림을 ${r.sent}곳에 보냈어요.` : '알림 받는 폰이 아직 없어요.'))
      .catch((e: unknown) => fail(e, '시험 알림을 보내지 못했어요'))

  const pick = (q: AutoQuestion, i: number) => {
    setBusy(q.id)
    answerQuestion(q.id, i)
      .then(() => load())
      .catch((e: unknown) => fail(e, '답을 보내지 못했어요'))
      .finally(() => setBusy(''))
  }

  const open = items?.filter((q) => q.status === 'open') ?? []
  const done = items?.filter((q) => q.status === 'answered') ?? []

  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="자동 처리 질문"
        note={`오류 신고 자동 처리 · 09시·21시 확인 · 열린 질문 ${open.length}건`}
        go={go}
        tabs={SUPPORT_TABS('auto')}
      />
      <section className="a-panel" aria-label="이 폰에서 알림 받기">
        <div className="a-panel-head">
          <h2 className="a-h2">이 폰에서 알림 받기</h2>
          <span className="a-note">크롬 메뉴 › 홈 화면에 추가로 &apos;다나 운영&apos; 앱을 설치한 뒤 눌러 주세요</span>
        </div>
        <div className="a-btns">
          <button type="button" className="a-btn-primary a-btn-pad" onClick={turnOnPush}>
            알림 받기
          </button>
          <button type="button" className="a-btn-outline a-btn-pad" onClick={sendTest}>
            시험 알림 보내기
          </button>
        </div>
        {pushState && (
          <p className="a-done" role="status">
            {pushState}
          </p>
        )}
      </section>
      {error && (
        <p className="a-error" role="alert">
          {error}
        </p>
      )}
      <section className="a-panel" aria-label="열린 질문">
        <h2 className="a-h2">열린 질문</h2>
        {items === null && <p className="a-sub">질문을 받는 중…</p>}
        {items !== null && open.length === 0 && <p className="a-empty">지금 여쭐 것이 없어요.</p>}
        {open.map((q) => (
          <article key={q.id} className="a-card" aria-label={`${q.ref_no ?? ''} 질문`}>
            <div className="a-title-row">
              <h3 className="a-h3">{q.ref_no ? `${q.ref_no} · ${q.title}` : q.title}</h3>
              <span className="a-note">{when(q.created_at)}</span>
            </div>
            {q.detail && <p className="a-p">{q.detail}</p>}
            <div className="a-btns" role="group" aria-label="답 고르기">
              {q.options.map((o, i) => (
                <button
                  key={o}
                  type="button"
                  className={i === q.recommended ? 'a-btn-primary a-btn-pad' : 'a-btn-outline a-btn-pad'}
                  disabled={busy === q.id}
                  onClick={() => pick(q, i)}
                >
                  {i + 1}. {o}
                  {i === q.recommended ? ' (추천)' : ''}
                </button>
              ))}
            </div>
          </article>
        ))}
      </section>
      {done.length > 0 && (
        <section className="a-panel" aria-label="답한 질문">
          <h2 className="a-h2">답한 질문</h2>
          <ul className="a-lines-list">
            {done.map((q) => (
              <li key={q.id} className="a-sub">
                {q.ref_no ?? ''} {q.title} → {(q.answer ?? 0) + 1}번 {q.options[q.answer ?? 0]} · {when(q.answered_at)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
