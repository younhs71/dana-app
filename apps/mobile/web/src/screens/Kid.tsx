import { liveItems } from '../data/medDraft'
import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import { DanaCore } from '../bridge/core'
import { getFor, setFor } from '../app/personKeys'
import { nameOf, RECENT, useApp, useRows, useWriterName } from '../app/context'
import { addDays, hhmm, localToDate } from '../app/time'
import type { Row } from '../bridge/core'
import { shown } from '../data/rows'
import { newId, todayIso } from '../data/store'
import { markRead } from '../data/reads'
import { useBack } from '../ui/back'
import { Choice, Screen } from '../ui/kit'
import { MoodPic } from '../ui/yeonami'
import cheerPic from '../assets/yeonami/cheer.webp'
import facePic from '../assets/yeonami/face.webp'
import { WORDS } from './Body'
import { slotName, useDoses } from './Dose'
import { freeTextOn, PhraseEdit, usePersonSetting, usePhrases } from './KidSettings'
import { josa } from '../app/josa'
import { now as nowMs, nowDate } from '../app/clock'

const big = { minHeight: 88, fontSize: 26, borderRadius: 24 }

/**
 * 아이 폰(B5 묶음 7): K4 대화창이 첫 화면. 약 시간이면 K2(먹었어요 · 조금 뒤에) → K3 칭찬.
 * 아파요 → K5 곳 → K6 조금·많이·아주 많이 → K7 알렸어요. ＋ → K4p 보낼 말. 설정은 없음(보호자가 F5에서).
 */
/** I-016: 곳에 맞는 물음(열은 '나요', 어지러움·피곤함은 그 느낌으로) */
export function howMuch(place: string): string {
  const name = place.trim()
  if (name === '열') return '열이 얼마나 나요?'
  if (name === '어지러움' || name === '어지러워요') return '얼마나 어지러워요?'
  if (name === '피곤함' || name === '피곤해요') return '얼마나 피곤해요?'
  if (name === '메스꺼움' || name === '속이 메스꺼워요') return '얼마나 메스꺼워요?'
  return `${josa(name, '가')} 얼마나 아파요?`
}

export function KidShell() {
  const app = useApp()
  const me = app.me!
  const doses = useDoses()
  const places = useRows('symptom_place', { person_id: me }, 'sort_order').filter(shown)
  const family = useRows('chat_room', { person_id: me, kind: 'family' })[0]
  const msgs = [...useRows('chat_message', family ? { room_id: family.id } : null, 'created_at desc', RECENT)].reverse()
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, family, me).catch(() => undefined)
  }, [app.store, me, family, lastMsg])
  const { refresh } = app
  useEffect(() => {
    void refresh()
  }, [refresh])
  const [step, setStep] = useState<'K4' | 'K3' | 'K5' | 'K6' | 'K7' | 'K4p' | 'K10' | 'F6'>('K4')
  // 폰 뒤로 버튼: 세기 고르기 → 아픈 곳, 그 밖 → 첫 화면, 첫 화면이면 앱을 뒤로
  useBack(() => {
    if (step === 'K4') return false
    setStep(step === 'K6' ? 'K5' : 'K4')
    return true
  }, 0)
  // D-098: 아픈 곳 고르기(K5 · K6)는 화면 수준(1)에서 따로 받는다 — 다른 틀의 처리기보다 먼저
  const hurtStep = step === 'K5' || step === 'K6'
  useBack(
    hurtStep
      ? () => {
          setStep(step === 'K6' ? 'K5' : 'K4')
          return true
        }
      : undefined,
  )
  // 적기 칸에서 바로 아파요를 누르면 자판이 남아 첫 뒤로를 자판이 먹는다 → K5로 갈 때 자판을 닫는다
  useEffect(() => {
    if (hurtStep) (document.activeElement as HTMLElement | null)?.blur?.()
  }, [hurtStep])
  const setting = usePersonSetting(me)
  const free = freeTextOn(setting?.child_free_text)
  const sendPhrases = usePhrases(me, 'send').texts
  const [place, setPlace] = useState<string | null>(null)
  const [took, setTook] = useState('') // D-043 K3 '✓ 아침 약 8:41 먹었어요'
  const [draft, setDraft] = useState('')
  const [sent, setSent] = useState('') // D-048 K7 무엇을 언제 보냈는지
  const [focusWrite, setFocusWrite] = useState(false) // K8 '다른 말 적기' → K4 적기 칸
  const typedAt = useRef(0)
  const now = nowDate()
  // 약 시간(예정 1시간 전부터) 또는 미룬 시각이 지났고 아직 답이 없으면 K2
  const due = doses.find(
    (d) =>
      // 네이티브는 답하지 않은 약의 status를 빼고 보낸다(undefined) — null과 같이 본다
      ((d.status ?? null) === null && localToDate(d.plannedAt).getTime() - now.getTime() < 3600_000) ||
      (d.status === 'postponed' && d.movedAt && Date.parse(d.movedAt) <= now.getTime()),
  )
  const next = doses.find((d) => d.status !== 'taken' && d.status !== 'not_taken')
  const cheer = [...msgs].reverse().find((m) => m.kind === 'cheer')
  const guardian = useGuardianName(me)

  // ♪ 여남이 목소리: 이 APK에 음성 기능이 있을 때만 버튼을 보인다
  const [tts, setTts] = useState(false)
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      DanaCore.appInfo()
        .then((i) => setTts(Boolean((i as { tts?: boolean }).tts)))
        .catch(() => undefined)
  }, [])
  const Sound = (p: { text: string }) =>
    tts ? (
      <button
        className="btn text sound"
        aria-label="소리로 듣기"
        onClick={() => DanaCore.speak({ text: p.text }).catch(() => setTts(false))}
      >
        ♪ 소리로 듣기
      </button>
    ) : null

  // K1 처음 열 때 한 번
  const [intro, setIntro] = useState(() => !getFor('dana.kidIntro', me))
  // R7 K1 부르는 말: 처음 소개를 열 때 한 번 받아 보호자 부르는 말이 오면 바로 다시 그림
  useEffect(() => {
    if (intro) void app.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // K8 새 응원(하루 안, 아직 안 본 것)
  const [cheerSeen, setCheerSeen] = useState(() => getFor('dana.cheerSeen', me))
  const newCheer =
    cheer && cheer.id !== cheerSeen && nowMs() - Date.parse(String(cheer.created_at)) < 86_400_000 ? cheer : null
  const markCheer = () => {
    if (!cheer) return
    setFor('dana.cheerSeen', me, String(cheer.id))
    setCheerSeen(String(cheer.id))
  }

  // K7 뒤 다시 묻기(B5-1): 아이 폰에서 적은 기록마다 간격 × 1·2번째. 답은 가족 방에 한 줄로 남긴다
  const recent = useRows('symptom_record', { person_id: me, entered_via: 'child_phone' }, 'created_at desc', 5)
  const mine = useRows('chat_message', { person_id: me }, 'created_at desc', 200)
  const answered = new Set(mine.map((m) => String(m.subject_key ?? '')).filter((k) => k.startsWith('recheck:')))
  const gap = Number(setting?.recheck_interval_min ?? 30) * 60_000
  const recheck = recent
    .flatMap((r) => {
      const at = Date.parse(String(r.created_at))
      if (!at || now.getTime() - at > 3 * 3_600_000 || answered.has(`recheck:${r.id}:done`)) return []
      // 늦게 답한 것은 그 앞 차례도 답한 셈(두 번째에 답하면 첫 번째는 다시 묻지 않음)
      const last = answered.has(`recheck:${r.id}:2`) ? 2 : answered.has(`recheck:${r.id}:1`) ? 1 : 0
      return [1, 2]
        .filter((k) => k > last && now.getTime() >= at + gap * k)
        .slice(-1)
        .map((k) => ({ r, k }))
    })
    .at(0)
  async function answerRecheck(r: Row, k: number, answer: '나아졌어요' | '그대로예요' | '더 아파요') {
    if (!family) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: family.id,
      sender_kind: 'person',
      sender_id: me,
      kind: 'send_phrase',
      subject_key: `recheck:${r.id}:${answer === '그대로예요' ? k : 'done'}`,
      body: `${String(r.place_name)} · 지금은 ${answer}`,
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    app.bump()
    if (answer === '더 아파요') {
      setPlace(String(r.place_id))
      setStep('K6')
    }
  }

  // F22 두 번 누름 막기: 보내는 동안·같은 말 3초 안에는 다시 보내지 않는다
  const sending = useRef<{ body: string; at: number } | null>(null)
  async function send(kind: 'send_phrase' | 'memo', body: string) {
    if (!family) return
    const last = sending.current
    if (last && last.body === body && nowMs() - last.at < 3000) return
    sending.current = { body, at: nowMs() }
    await app.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: family.id,
      sender_kind: 'person',
      sender_id: me,
      kind,
      body,
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    app.bump()
  }

  async function pain(word: string) {
    const p = places.find((x) => x.id === place)!
    const w = WORDS.child3.find((x) => x.value === word)!
    await app.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: p.id,
      place_name: String(p.name),
      severity: w.n,
      severity_word: w.value,
      started_at: nowDate().toISOString(),
      local_date: todayIso(),
      duration_unknown: false,
      entered_by: me,
      entered_via: 'child_phone',
      created_at: nowDate().toISOString(),
    })
    app.bump()
    // D-048 K7 보낸 줄: '배 · 아주 많이 · 14:20 엄마에게 보냄'
    setSent(`${String(p.name)} · ${w.label} · ${hhmm(nowDate().toISOString())} ${guardian}에게 보냄`)
    setStep('K7')
  }

  // K2 약 정보 줄(B4): 무엇을 얼마나 · 언제, 어제 같은 때 기록
  const dueItems = useRows('schedule_item', due ? { schedule_id: due.scheduleId } : null)
  const myMeds = useRows('medication', { person_id: me })
  const dueInfo = due
    ? [
        ...liveItems(dueItems, myMeds, due.plannedAt.slice(0, 10)).map((i) => {
          const m = myMeds.find((x) => x.id === i.medication_id)
          return m ? `${String(m.shape || m.name)} ${Number(i.amount ?? m.amount)}${String(m.unit ?? '')}` : ''
        }),
        hhmm(due.movedAt ?? due.plannedAt),
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const [yesterday, setYesterday] = useState<string>('')
  const dueSlot = due?.slot ?? null
  useEffect(() => {
    if (!dueSlot) return
    let live = true
    app.store
      .doses(addDays(todayIso(), -1), me)
      .then((ds) => {
        const d = ds.find((x) => x.slot === dueSlot)
        if (live && d) setYesterday(d.status === 'taken' ? '어제는 먹었어요' : '어제는 기록이 없어요')
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.store, me, dueSlot])

  // D-082: 처음 이은 아이 폰은 약 시각이어도 K1 소개를 먼저(시작하기 뒤 K2)
  if (due && step === 'K4' && !intro)
    return (
      <Screen id="K2">
        <img className="hero" src={facePic} alt="여남이" style={{ marginTop: '6vh' }} />
        <p className="q center">
          {slotName(due)}
          <br />
          먹었어요?
        </p>
        {dueInfo && <p className="card soft center">{dueInfo}</p>}
        <Sound text={`${slotName(due)} 먹었어요?`} />
        <button
          data-testid="K2-took"
          className="btn primary"
          style={big}
          onClick={async () => {
            await app.store.answer(due.id, 'taken', { personId: me })
            const t = nowDate()
            setTook(`✓ ${slotName(due)} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')} 먹었어요`)
            app.bump()
            setStep('K3')
          }}
        >
          먹었어요
        </button>
        <button
          data-testid="K2-later"
          className="btn"
          style={big}
          onClick={async () => {
            await app.store.answer(due.id, 'later', {
              minutes: Number(setting?.recheck_interval_min ?? 30),
              personId: me,
            })
            app.bump()
          }}
        >
          조금 뒤에
        </button>
        {yesterday && <p className="sub center">{yesterday}</p>}
      </Screen>
    )

  if (recheck && step === 'K4' && !intro)
    return (
      <Screen id="K2r">
        <img className="hero" src={facePic} alt="여남이" style={{ marginTop: '4vh' }} />
        <p className="q center">
          {josa(recheck.r.place_name, '는')}
          <br />
          지금 어때요?
        </p>
        <Sound text={`${josa(recheck.r.place_name, '는')} 지금 어때요?`} />
        {(['나아졌어요', '그대로예요', '더 아파요'] as const).map((a) => (
          <button
            key={a}
            className={a === '더 아파요' ? 'btn primary' : 'btn'}
            style={big}
            onClick={() => answerRecheck(recheck.r, recheck.k, a)}
          >
            {a}
          </button>
        ))}
        <p className="sub center">누르면 {guardian}에게도 보여요</p>
      </Screen>
    )

  if (newCheer && step === 'K4' && !intro)
    return (
      <Screen id="K8">
        <p className="q center" style={{ marginTop: '4vh' }}>
          {josa(guardian, '가')}
          <br />
          응원을 보냈어요
        </p>
        <div className="bubble kid-cheer">{String(newCheer.body)}</div>
        <Sound text={`${josa(guardian, '가')} 응원을 보냈어요. ${String(newCheer.body)}`} />
        <p className="section">{guardian}에게 답하기</p>
        <div className="say-grid" data-testid="K8-grid">
          {sendPhrases.slice(0, 4).map((t) => (
            <button
              key={t}
              className="btn answer"
              onClick={async () => {
                await send('send_phrase', t)
                markCheer()
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="say-list">
          {free && (
            <button
              className="btn"
              data-testid="K8-write"
              onClick={() => {
                markCheer()
                setFocusWrite(true)
              }}
            >
              다른 말 적기
            </button>
          )}
          <button className="btn text" onClick={markCheer}>
            다음에 답할게요
          </button>
        </div>
      </Screen>
    )

  if (intro && step === 'K4')
    return (
      <Screen id="K1">
        <img className="hero hop" src={cheerPic} alt="" aria-hidden style={{ marginTop: '4vh' }} />
        <p className="q center">안녕하세요!</p>
        <p className="center" style={{ fontSize: 20 }}>
          나는 여남이예요.
          <br />
          약 먹는 것도, 아픈 곳도
          <br />
          같이 챙길게요.
        </p>
        <ul className="kid-todo">
          <li>약 먹을 때가 되면 내가 먼저 물어볼게요</li>
          <li>아프면 '아파요'를 눌러요. {josa(guardian, '가')} 바로 알아요</li>
          <li>글자가 어려우면 ♪를 눌러요</li>
        </ul>
        <Sound
          text={`안녕하세요! 나는 여남이예요. 약 먹는 것도, 아픈 곳도 같이 챙길게요. 아프면 아파요를 눌러요. ${josa(guardian, '가')} 바로 알아요.`}
        />
        <button
          data-testid="K1-start"
          className="btn primary"
          style={big}
          onClick={async () => {
            setFor('dana.kidIntro', me, '1')
            setIntro(false)
            // 아이 폰에는 더보기가 없어서 여기서 알림 허락을 한 번 묻는다(약 시간 알림·다시 묻기)
            const st = await app.store.alarmStatus().catch(() => null)
            if (st && !st.notifications) await app.store.requestPermission('notifications').catch(() => undefined)
          }}
        >
          좋아요, 같이 해요
        </button>
      </Screen>
    )

  switch (step) {
    case 'K3':
      return (
        <Screen id="K3">
          <img className="hero hop" src={cheerPic} alt="" aria-hidden style={{ marginTop: '10vh' }} />
          <p className="q center">잘했어요!</p>
          {took && <p className="card soft center">{took}</p>}
          <button data-testid="K3-ok" className="btn primary" style={big} onClick={() => setStep('K4')}>
            확인
          </button>
        </Screen>
      )
    case 'K5':
      return (
        <Screen id="K5">
          <div className="row" style={{ justifyContent: 'center' }}>
            <MoodPic mood="pain" small />
            <p className="q">어디가 아파요?</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {places.map((p) => (
              <button
                data-testid={`K5-place-${p.id}`}
                key={p.id}
                className="btn"
                style={big}
                onClick={() => {
                  setPlace(p.id)
                  setStep('K6')
                }}
              >
                {String(p.name)}
              </button>
            ))}
          </div>
          <button className="btn" style={big} onClick={() => setStep('K4')}>
            괜찮아요
          </button>
        </Screen>
      )
    case 'K6': {
      const p = places.find((x) => x.id === place)
      return (
        <Screen id="K6">
          <p className="q" style={{ textAlign: 'center' }}>
            {howMuch(String(p?.name ?? ''))}
          </p>
          {WORDS.child3.map((w) => (
            <button
              data-testid={`K6-level-${w.value}`}
              key={w.value}
              className={w.n >= 3 ? 'btn warn' : 'btn'}
              style={big}
              onClick={() => pain(w.value)}
            >
              {w.label}
            </button>
          ))}
          <p className="sub">누르면 {guardian}에게 바로 알려요</p>
          <button className="btn small" onClick={() => setStep('K5')}>
            ‹ 다시 고를게요
          </button>
        </Screen>
      )
    }
    case 'K7':
      return (
        <Screen id="K7">
          <p className="q" style={{ textAlign: 'center', marginTop: '20vh' }}>
            {guardian}에게
            <br />
            알렸어요
          </p>
          {sent && (
            <p className="kid-sent center" data-testid="K7-sent">
              {sent}
            </p>
          )}
          <p className="sub center">조금 뒤에 지금은 어떤지 다시 물어볼게요</p>
          {/* D-043(재오픈): K1 · K2처럼 ♪ 소리로 듣기 */}
          <Sound text={`${guardian}에게 알렸어요. ${sent ? `${sent}. ` : ''}조금 뒤에 지금은 어떤지 다시 물어볼게요`} />
          <button data-testid="K7-ok" className="btn primary" style={big} onClick={() => setStep('K4')}>
            알았어요
          </button>
        </Screen>
      )
    case 'K10':
      return (
        <Screen id="K10" title="내 설정" onBack={() => setStep('K4')}>
          <Choice chev title={`${guardian}에게 보낼 말 고치기`} onClick={() => setStep('F6')} />
        </Screen>
      )
    case 'F6':
      return <PhraseEdit kind="send" person={me} onDone={() => setStep('K10')} />
    case 'K4p':
      return (
        <Screen id="K4p" title={`${guardian}에게 보낼 말`} onBack={() => setStep('K4')}>
          <p className="center sub">누르면 바로 가요</p>
          {phraseGroups(sendPhrases).map((g) => (
            <div key={g.name} className="say-group">
              <p className="section">{g.name}</p>
              <div className="say-list">
                {g.texts.map((t) => (
                  <button
                    key={t}
                    className="btn answer"
                    onClick={async () => {
                      await send('send_phrase', t)
                      setStep('K4')
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Screen>
      )
  }

  return (
    <Screen id="K4">
      {setting?.child_show_settings ? (
        <button className="btn text" style={{ alignSelf: 'flex-end' }} onClick={() => setStep('K10')}>
          내 설정
        </button>
      ) : null}
      <div className="card soft">
        <strong>다음 약</strong>{' '}
        {next
          ? `${slotName(next)} ${hhmm(next.movedAt ?? next.plannedAt)}`
          : doses.length
            ? '오늘 약은 다 했어요'
            : '아직 약이 없어요'}
      </div>
      {cheer && (
        <div className="bubble" style={{ fontSize: 20 }}>
          {String(cheer.body)}
        </div>
      )}
      {msgs.slice(-5).map((m) =>
        m.kind === 'cheer' ? null : (
          <div key={m.id} className={m.sender_id === me ? 'bubble me' : 'bubble'} style={{ fontSize: 18 }}>
            {String(m.body)}
          </div>
        ),
      )}
      <button
        data-testid="K4-hurt"
        className="btn warn"
        style={{ ...big, minHeight: 120, fontSize: 34 }}
        onClick={() => {
          // I-007 보내기 직후·자판이 닫히며 화면이 움직일 때 잘못 눌리지 않게 잠깐 무시
          if (nowMs() - typedAt.current < 900) return
          setStep('K5')
        }}
      >
        아파요
      </button>
      <div className="row">
        <button
          data-testid="K4-plus"
          className="btn"
          style={big}
          aria-label="보낼 말 고르기"
          onClick={() => setStep('K4p')}
        >
          ＋
        </button>
        {free && (
          <>
            <input
              className="field grow"
              aria-label={`${guardian}에게 적기`}
              data-testid="K4-write"
              placeholder={`${guardian}에게 적기`}
              maxLength={200}
              value={draft}
              autoFocus={focusWrite}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={() => {
                typedAt.current = nowMs()
                setFocusWrite(false)
              }}
              onBlur={() => (typedAt.current = nowMs())}
            />
            <button
              data-testid="K4-send"
              className="btn answer"
              disabled={!draft.trim()}
              onClick={async () => {
                typedAt.current = nowMs()
                ;(document.activeElement as HTMLElement | null)?.blur()
                await send('memo', draft.trim())
                setDraft('')
                typedAt.current = nowMs()
              }}
            >
              보내기
            </button>
          </>
        )}
      </div>
    </Screen>
  )
}

/**
 * 아이 폰에서 보호자를 부르는 말(F4). 아이 폰은 보호자 사람 행을 받지 않으므로
 * 챙김 관계(care_link.guardian_name, 이을 때 서버가 채움)에서 읽는다. 없으면 '가족'
 */
function useGuardianName(me: string | null): string {
  const app = useApp()
  const links = useRows('care_link', me ? { person_id: me } : null).filter((l) => l.guardian_id !== me && !l.deleted_at)
  const named = links.find((l) => l.guardian_name)
  if (named) return String(named.guardian_name)
  const creator = String(app.persons.find((p) => p.id === me)?.created_by ?? '')
  return nameOf(app.persons, creator) || getFor('dana.guardianName', me) || '가족'
}

/** C8 가족 방(보호자 쪽): 아이가 보낸 말·응원 주고받기(F4 응원 보내기) */
export function FamilyRoom(props: { onBack: () => void; settings?: () => void }) {
  const app = useApp()
  const cheers = usePhrases(app.person, 'cheer').texts
  const isKid = app.persons.find((p) => p.id === app.person)?.relation === 'child'
  const writerName = useWriterName(app.person) // D-050: 다른 보호자(Dad) 말도 부르는 말로
  const room = useRows('chat_room', app.person ? { person_id: app.person, kind: 'family' } : null)[0]
  const msgs = [...useRows('chat_message', room ? { room_id: room.id } : null, 'created_at desc', RECENT)].reverse()
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, room, app.me).catch(() => undefined)
  }, [app.store, app.me, room, lastMsg])
  const { refresh } = app
  useEffect(() => {
    void refresh()
  }, [refresh, app.person])
  const [text, setText] = useState('')
  async function cheer(body: string) {
    if (!room || !body.trim()) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: app.person,
      room_id: room.id,
      sender_kind: 'guardian',
      sender_id: app.me,
      kind: 'cheer',
      body: body.trim(),
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    setText('')
    app.bump()
  }
  return (
    <Screen
      id="F3"
      title={`${nameOf(app.persons, app.person)} · 가족`}
      onBack={props.onBack}
      right={
        isKid && props.settings ? (
          <button className="btn text" onClick={props.settings}>
            폰 설정
          </button>
        ) : undefined
      }
    >
      {msgs.length === 0 && (
        <div className="empty">
          <MoodPic mood="cheer" small />
          <p className="sub">
            {/* D-068: 본인 폰이면 본인에게 응원이 아니라 가족에게 말 */}
            {app.person === app.me
              ? '아직 주고받은 말이 없어요. 아래에서 가족에게 말을 보내 보세요.'
              : `아직 주고받은 말이 없어요. 아래에서 ${nameOf(app.persons, app.person)}에게 응원을 보내 보세요.`}
          </p>
        </div>
      )}
      {msgs.map((m) => (
        <div key={m.id} className={m.sender_id === app.me ? 'bubble me' : 'bubble'}>
          <div className="sub">
            {writerName(String(m.sender_id))} · {hhmm(String(m.created_at))}
          </div>
          {String(m.body)}
        </div>
      ))}
      <p className="section">{app.person === app.me ? '가족에게 한마디' : '응원 보내기'}</p>
      <div className="chips">
        {cheers.map((t) => (
          <button key={t} className="chip" data-testid={`F3-cheer-${cheers.indexOf(t)}`} onClick={() => cheer(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="row">
        <input
          className="field grow"
          aria-label="직접 쓰기"
          data-testid="F3-write"
          placeholder="직접 쓰기"
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn small answer" data-testid="F3-send" disabled={!text.trim()} onClick={() => cheer(text)}>
          보내기
        </button>
      </div>
    </Screen>
  )
}

/** D-043 K4p 보낼 말 묶음(B4 K4p). 기본 문구는 뜻으로 나누고, 고친·더한 말은 '내가 정한 말' */
const GROUPS: { name: string; texts: string[] }[] = [
  { name: '마음 전하기', texts: ['고마워요', '사랑해요', '보고 싶어요', '나 잘했지?', '괜찮아요'] },
  { name: '지금 나는', texts: ['졸려요', '배고파요', '심심해요'] },
  { name: '부탁해요', texts: ['전화해 줘요', '언제 와요?'] },
]
export function phraseGroups(texts: string[]): { name: string; texts: string[] }[] {
  const out = GROUPS.map((g) => ({ name: g.name, texts: texts.filter((t) => g.texts.includes(t)) }))
  const known = new Set(GROUPS.flatMap((g) => g.texts))
  out.push({ name: '내가 정한 말', texts: texts.filter((t) => !known.has(t)) })
  return out.filter((g) => g.texts.length > 0)
}
