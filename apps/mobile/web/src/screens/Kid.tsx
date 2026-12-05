import { useState } from 'react'
import { nameOf, RECENT, useApp, useRows } from '../app/context'
import { hhmm, localToDate } from '../app/time'
import { shown } from '../data/rows'
import { newId, todayIso } from '../data/store'
import { useBack } from '../ui/back'
import { Screen } from '../ui/kit'
import { MoodPic } from '../ui/yeonami'
import cheerPic from '../assets/yeonami/cheer.webp'
import facePic from '../assets/yeonami/face.webp'
import { WORDS } from './Body'
import { slotName, useDoses } from './Dose'
import { PhraseEdit, usePersonSetting, usePhrases } from './KidSettings'

const big = { minHeight: 88, fontSize: 26, borderRadius: 24 }

/**
 * 아이 폰(B5 묶음 7): K4 대화창이 첫 화면. 약 시간이면 K2(먹었어요 · 조금 뒤에) → K3 칭찬.
 * 아파요 → K5 곳 → K6 조금·많이·아주 많이 → K7 알렸어요. ＋ → K4p 보낼 말. 설정은 없음(보호자가 F5에서).
 */
export function KidShell() {
  const app = useApp()
  const me = app.me!
  const doses = useDoses()
  const places = useRows('symptom_place', { person_id: me }, 'sort_order').filter(shown)
  const family = useRows('chat_room', { person_id: me, kind: 'family' })[0]
  const msgs = [...useRows('chat_message', family ? { room_id: family.id } : null, 'created_at desc', RECENT)].reverse()
  const [step, setStep] = useState<'K4' | 'K3' | 'K5' | 'K6' | 'K7' | 'K4p' | 'K10' | 'F6'>('K4')
  // 폰 뒤로 버튼: 세기 고르기 → 아픈 곳, 그 밖 → 첫 화면, 첫 화면이면 앱을 뒤로
  useBack(() => {
    if (step === 'K4') return false
    setStep(step === 'K6' ? 'K5' : 'K4')
    return true
  }, 0)
  const setting = usePersonSetting(me)
  const sendPhrases = usePhrases(me, 'send').texts
  const [place, setPlace] = useState<string | null>(null)
  const now = new Date()
  // 약 시간(예정 1시간 전부터) 또는 미룬 시각이 지났고 아직 답이 없으면 K2
  const due = doses.find(
    (d) =>
      (d.status === null && localToDate(d.plannedAt).getTime() - now.getTime() < 3600_000) ||
      (d.status === 'postponed' && d.movedAt && Date.parse(d.movedAt) <= now.getTime()),
  )
  const next = doses.find((d) => d.status !== 'taken' && d.status !== 'not_taken')
  const cheer = [...msgs].reverse().find((m) => m.kind === 'cheer')

  async function send(kind: 'send_phrase' | 'memo', body: string) {
    if (!family) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: family.id,
      sender_kind: 'person',
      sender_id: me,
      kind,
      body,
      quiet: false,
      created_at: new Date().toISOString(),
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
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      duration_unknown: false,
      entered_by: me,
      entered_via: 'child_phone',
      created_at: new Date().toISOString(),
    })
    app.bump()
    setStep('K7')
  }

  if (due && step === 'K4')
    return (
      <Screen>
        <img className="hero" src={facePic} alt="여남이" style={{ marginTop: '6vh' }} />
        <p className="q center">
          {slotName(due)}
          <br />
          먹었어요?
        </p>
        <button
          className="btn primary"
          style={big}
          onClick={async () => {
            await app.store.answer(due.id, 'taken')
            app.bump()
            setStep('K3')
          }}
        >
          먹었어요
        </button>
        <button
          className="btn"
          style={big}
          onClick={async () => {
            await app.store.answer(due.id, 'later', { minutes: Number(setting?.recheck_interval_min ?? 30) })
            app.bump()
          }}
        >
          조금 뒤에
        </button>
      </Screen>
    )

  switch (step) {
    case 'K3':
      return (
        <Screen>
          <img className="hero hop" src={cheerPic} alt="" aria-hidden style={{ marginTop: '10vh' }} />
          <p className="q center">잘했어요!</p>
          <button className="btn primary" style={big} onClick={() => setStep('K4')}>
            확인
          </button>
        </Screen>
      )
    case 'K5':
      return (
        <Screen>
          <div className="row" style={{ justifyContent: 'center' }}>
            <MoodPic mood="pain" small />
            <p className="q">어디가 아파요?</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {places.map((p) => (
              <button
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
        <Screen>
          <p className="q" style={{ textAlign: 'center' }}>
            {String(p?.name ?? '')}가 얼마나 아파요?
          </p>
          {WORDS.child3.map((w) => (
            <button
              key={w.value}
              className={w.n >= 3 ? 'btn primary' : 'btn'}
              style={big}
              onClick={() => pain(w.value)}
            >
              {w.label}
            </button>
          ))}
          <p className="sub">누르면 {nameOf(app.persons, guardianOf(app.persons, me))}에게 바로 알려요</p>
          <button className="btn small" onClick={() => setStep('K5')}>
            ‹ 다시 고를게요
          </button>
        </Screen>
      )
    }
    case 'K7':
      return (
        <Screen>
          <p className="q" style={{ textAlign: 'center', marginTop: '20vh' }}>
            {nameOf(app.persons, guardianOf(app.persons, me))}에게
            <br />
            알렸어요
          </p>
          <button className="btn primary" style={big} onClick={() => setStep('K4')}>
            알았어요
          </button>
        </Screen>
      )
    case 'K10':
      return (
        <Screen title="내 설정" onBack={() => setStep('K4')}>
          <button className="choice" onClick={() => setStep('F6')}>
            {nameOf(app.persons, guardianOf(app.persons, me))}에게 보낼 말 고치기
          </button>
        </Screen>
      )
    case 'F6':
      return <PhraseEdit kind="send" person={me} onDone={() => setStep('K10')} />
    case 'K4p':
      return (
        <Screen title={`${nameOf(app.persons, guardianOf(app.persons, me))}에게 보낼 말`} onBack={() => setStep('K4')}>
          <div className="chips">
            {sendPhrases.map((t) => (
              <button
                key={t}
                className="chip"
                style={{ minHeight: 56, fontSize: 20 }}
                onClick={async () => {
                  await send('send_phrase', t)
                  setStep('K4')
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <p className="sub">누르면 바로 가요</p>
        </Screen>
      )
  }

  return (
    <Screen>
      {setting?.child_show_settings ? (
        <button
          className="btn small"
          aria-label="내 설정"
          style={{ alignSelf: 'flex-end' }}
          onClick={() => setStep('K10')}
        >
          ⚙
        </button>
      ) : null}
      <div className="card soft">
        <strong>다음 약</strong>{' '}
        {next ? `${slotName(next)} ${hhmm(next.movedAt ?? next.plannedAt)}` : '오늘 약은 다 했어요'}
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
      <button className="btn primary" style={{ ...big, minHeight: 120, fontSize: 34 }} onClick={() => setStep('K5')}>
        아파요
      </button>
      <button className="btn" style={big} onClick={() => setStep('K4p')}>
        ＋ 보낼 말
      </button>
    </Screen>
  )
}

function guardianOf(persons: { id: string; created_by?: unknown }[], me: string): string {
  return String(persons.find((p) => p.id === me)?.created_by ?? '')
}

/** C8 가족 방(보호자 쪽): 아이가 보낸 말·응원 주고받기(F4 응원 보내기) */
export function FamilyRoom(props: { onBack: () => void; settings?: () => void }) {
  const app = useApp()
  const cheers = usePhrases(app.person, 'cheer').texts
  const isKid = app.persons.find((p) => p.id === app.person)?.relation === 'child'
  const room = useRows('chat_room', app.person ? { person_id: app.person, kind: 'family' } : null)[0]
  const msgs = [...useRows('chat_message', room ? { room_id: room.id } : null, 'created_at desc', RECENT)].reverse()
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
      created_at: new Date().toISOString(),
    })
    setText('')
    app.bump()
  }
  return (
    <Screen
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
            아직 주고받은 말이 없어요. 아래에서 {nameOf(app.persons, app.person)}에게 응원을 보내 보세요.
          </p>
        </div>
      )}
      {msgs.map((m) => (
        <div key={m.id} className={m.sender_id === app.me ? 'bubble me' : 'bubble'}>
          <div className="sub">
            {nameOf(app.persons, String(m.sender_id))} · {hhmm(String(m.created_at))}
          </div>
          {String(m.body)}
        </div>
      ))}
      <p className="section">응원 보내기</p>
      <div className="chips">
        {cheers.map((t) => (
          <button key={t} className="chip" onClick={() => cheer(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="row">
        <input
          className="field grow"
          aria-label="직접 쓰기"
          placeholder="직접 쓰기"
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn small answer" disabled={!text.trim()} onClick={() => cheer(text)}>
          보내기
        </button>
      </div>
    </Screen>
  )
}
