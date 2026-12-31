import { isIosShell } from '../ui/ios'
import { phoneWords } from '../ui/phoneWords'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useApp } from '../app/context'
import { finishReset } from '../app/resetPhone'
import { localDay, monthDay } from '../app/time'
import { PROVIDER_WORD } from '../data/account'
import { useLocalPref } from '../data/localPrefs'
import { failMessage, FamilyError, NeedNetwork, ResetChanged, ServerError, type ResetPreview } from '../data/people'
import { resetCancel, resetTry } from '../data/resetMark'
import { phoneMedia } from '../data/symptomMedia'
import { Next, Screen, Sheet, useTestId } from '../ui/kit'
import { useAccountStatus } from './Account'
import { FailNote } from './Help'

/** '엄마', '엄마 · 아빠', '엄마 · 아빠 외'(이름 없는 가족은 뺌) */
const names = (list: string[]) => {
  const n = list.filter(Boolean)
  return n.slice(0, 2).join(' · ') + (n.length > 2 ? ' 외' : '')
}

function Check(props: { id: string; on: boolean; toggle: () => void; children: ReactNode }) {
  const testid = useTestId(props.id)
  return (
    <div className="agree-box join">
      <div className="agree-line">
        <button id={props.id} className="agree-tap" data-testid={testid} aria-pressed={props.on} onClick={props.toggle}>
          <span className={props.on ? 'tick square on' : 'tick square'} aria-hidden>
            {props.on && (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3">
                <path d="M5 12l5 5 9-10" />
              </svg>
            )}
          </span>
          <span className="grow">{props.children}</span>
        </button>
      </div>
    </div>
  )
}

/**
 * X7e 앱/프로필 초기화 → X7e2 두 번째 확인(명세 v4.81 · v4.82, FR-PLT-021). 개수 · 이름 · 날짜는 서버가 준 실제 값이고
 * 해당하는 것이 없으면 그 줄을 뺀다. 서버가 끝났다고 답한 뒤에만 이 폰을 비운다(finishReset → O00e).
 */
export function Reset(props: { onBack: () => void }) {
  const app = useApp()
  const { people } = app
  const [seen, setSeen] = useState<ResetPreview | null>(null)
  const [fail, setFail] = useState('')
  const [album, setAlbum] = useState(0)
  const [withAlbum, setWithAlbum] = useState(false)
  const [withWords, setWithWords] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const account = useAccountStatus()
  const [phones] = useLocalPref('family_phones')
  const look = useCallback(
    () =>
      people
        .resetPreview()
        .then((p) => {
          setSeen(p)
          setFail('')
        })
        .catch((e) => setFail(failMessage(e, '지워질 것을 확인하지 못했어요. 다시 눌러 주세요'))),
    [people],
  )
  useEffect(() => void look(), [look])
  useEffect(() => {
    void phoneMedia()
      ?.albumStats()
      .then((s) => setAlbum(s.photos + s.videos))
      .catch(() => undefined)
  }, [])

  const stays = Boolean(seen?.community_stays)
  const dropWords = stays && withWords
  const list: string[] = []
  if (seen) {
    const together = seen.together.map((p) => p.name)
    // 보호자 본인에게는 약 · 몸 기록이 없다 — 같이 지워지는 환자가 있을 때만
    if (!app.guardianPhone || together.length) list.push(`${seen.meds > 0 ? `약 ${seen.meds}개 · ` : ''}몸 기록 · 대화`)
    if (together.length) list.push(`${names(together)} 기록도 같이 지워져요`)
    if (seen.family.length)
      list.push(`가족 연결(${[names(seen.family), `${seen.family.length}명`].filter(Boolean).join(' ')})`)
    if (seen.community)
      list.push(stays && !dropWords ? '모임 한 줄 소개 · 보여 주던 정보' : '모임에서 쓴 말과 글 · 모임 이름')
    const by = account.known?.linked ? PROVIDER_WORD[account.known.provider ?? 'google'] : null
    list.push(by ? `가입(${by} 계정 연결)과 내 이름` : '내 이름')
    list.push(numbers(phones) ? '이 폰의 알람 · 설정 · 급할 때 걸 번호' : '이 폰의 알람 · 설정')
  }
  // 내 기록이 사라지는 다른 폰: 환자면 이어진 가족 폰, 보호자면 같이 지워지는 아이의 폰
  const others = !seen ? [] : app.guardianPhone ? seen.together.filter((p) => p.phone).map((p) => p.name) : seen.family

  async function reset() {
    if (!seen || busy) return
    setBusy(true)
    setFail('')
    resetTry(withAlbum)
    try {
      const together = seen.together.map((p) => p.person_id)
      await app.account.leave(account.known?.linked ? account.known.provider : null)
      await (dropWords ? people.reset(together, true) : people.reset(together))
      await finishReset(app.store, withAlbum)
    } catch (e) {
      // 답을 못 받았거나 서버 오류면 이미 지워졌을 수 있다 → 표시를 남겨 두고, 폰이 풀린 것을 알면 이어서 비운다
      if (!(e instanceof NeedNetwork) && !(e instanceof ServerError)) resetCancel()
      if (e instanceof ResetChanged) {
        setSheet(false)
        setSure(false)
        await look()
      }
      setFail(e instanceof FamilyError ? e.message : failMessage(e, '지우지 못했어요. 다시 눌러 주세요'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen
      id="X7e"
      title="앱/프로필 초기화"
      onBack={props.onBack}
      footer={
        seen ? (
          <Next label="다음" onClick={() => setSheet(true)} />
        ) : (
          <Next label={fail ? '다시 확인하기' : '확인하는 중…'} testid="look" disabled={!fail} onClick={look} />
        )
      }
    >
      <div className="reset-page">
        <p className="q big">
          모두 지우고
          <br />
          처음부터 다시 시작할까요?
        </p>
        {fail && !sheet && <FailNote text={fail} />}
        {seen && (
          <div className="card">
            <p className="reset-label">지워져요</p>
            <ul data-testid="X7e-list">
              {list.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {stays && !dropWords && (
          <p className="reset-note" data-testid="X7e-stays">
            모임에 쓴 말과 글은 모임 이름 그대로 남아요
          </p>
        )}
        {/* 아이폰만(APP-IOS-08, 명세 v4.132): 애플은 탈퇴할 때 남과 나눈 글도 지울 수 있어야 한다고 한다 */}
        {stays && isIosShell() && (
          <Check id="words" on={withWords} toggle={() => setWithWords((v) => !v)}>
            모임에 쓴 말과 글도 지우기
          </Check>
        )}
        {seen && album > 0 && (
          <Check id="album" on={withAlbum} toggle={() => setWithAlbum((v) => !v)}>
            {phoneWords().albumReset(album)}
          </Check>
        )}
        <p className="reset-note">지우면 되살릴 수 없어요</p>
      </div>
      {sheet && seen && (
        <Sheet title="정말 모두 지울까요?" closeX className="reset-sheet" onClose={() => !busy && setSheet(false)}>
          <p className="sub">
            지우면 바로 이 폰{others.some(Boolean) ? `과 ${names(others)} 폰` : ''}에서 사라지고 되살릴 수 없어요.
            서버에서는 {monthDay(localDay(seen.erase_after))}에 완전히 지워져요.
          </p>
          <Check id="sure" on={sure} toggle={() => setSure((v) => !v)}>
            되살릴 수 없다는 것을 알아요
          </Check>
          {fail && <FailNote text={fail} />}
          <Next
            label={busy ? '지우는 중…' : '모두 지우고 다시 시작'}
            rawTestid="reset-now"
            className="btn warn"
            disabled={!sure || busy}
            why={sure ? undefined : '위 확인을 눌러 주세요'}
            focus="sure"
            onClick={reset}
          />
          <button className="btn" disabled={busy} onClick={() => setSheet(false)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

/** 이 폰에 적어 둔 급할 때 번호가 하나라도 있나(사람마다 따로 적혀 있다) */
function numbers(raw: string | null): boolean {
  try {
    return Object.values(JSON.parse(raw ?? '{}') as Record<string, unknown[]>).some((l) => l?.length > 0)
  } catch {
    return false
  }
}
