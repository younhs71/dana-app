import { useRef, useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import type { Row } from '../bridge/core'
import { newId } from '../data/store'
import { DOSE_NAMESPACE, uuid5 } from '../data/uuid5'
import { minutesLabel, snoozeDefault, useSetting } from '../data/settings'
import { Screen } from '../ui/kit'
import { callTo, josa } from '../app/josa'
import { alertLevel, LEVELS, setAlertLevel } from '../app/guardianRoles'
import { ProfileHead, useProfileFacts } from './Profile'
import { useFill } from '../data/settings'

/** 보낼 말 묶음(K10 · K4p, 와이어프레임 B4 v4.5): 마음 · 지금 나는 · 엄마에게. 묶음마다 4개까지 */
export type SendGroup = 'heart' | 'now' | 'ask'
export const SEND_GROUPS: { grp: SendGroup; texts: string[] }[] = [
  { grp: 'heart', texts: ['사랑해요', '보고 싶어요', '고마워요', '나 잘했지?'] },
  { grp: 'now', texts: ['심심해요', '배고파요', '졸려요', '기분 좋아요'] },
  { grp: 'ask', texts: ['언제 와요?', '안아 주세요', '전화해 주세요', '괜찮아요'] },
]
export const GROUP_MAX = 4
/** B5-6 기본 문구(보호자가 F6 · F6b에서, 아이가 K10에서 고침) */
export const SEND_DEFAULT = SEND_GROUPS.flatMap((g) => g.texts)
/** F6b · K8 답장(아이가 응원을 받으면 누르는 말, 4개까지) */
export const REPLY_DEFAULT = ['고마워요', '사랑해요', '보고 싶어요', '나 잘했지?']
/** F6 · F4 응원(보호자가 누르는 말). 부르는 말이 들어간 기본 문구는 cheerDefaults로 */
export const CHEER_DEFAULT = ['잘했어요!', '금방 갈게', '오늘도 힘내자', '사랑해']
/** 응원 기본 문구에 부르는 이름을 넣는다(와이어프레임 F4: '엄마가 금방 갈게' · '사랑해 하늘아') */
export const cheerDefaults = (call: string, kid: string) => [
  '잘했어요!',
  call ? `${josa(call, '가')} 금방 갈게` : '금방 갈게',
  '오늘도 힘내자',
  kid ? `사랑해 ${callTo(kid)}` : '사랑해',
]

export type PhraseKind = 'send' | 'cheer' | 'reply'
const DEFAULT: Record<PhraseKind, string[]> = { send: SEND_DEFAULT, cheer: CHEER_DEFAULT, reply: REPLY_DEFAULT }
/** 기본 문구의 묶음(보낼 말만). 옛 줄(grp 없음)도 기본 문구면 그 묶음, 아니면 마음 */
export const groupOf = (row: { [k: string]: unknown }): SendGroup =>
  (row.grp as SendGroup) || SEND_GROUPS.find((g) => g.texts.includes(String(row.text)))?.grp || 'heart'

/**
 * 기본 문구를 줄로 옮길 때 id는 사람·종류·순번으로 정한다 — 두 번 옮겨도(두 번 누름 · 두 폰) 같은 줄(D-097).
 * 응원(cheer)은 보호자마다 따로라(C-2 희성님 12/13 재결정) 보호자 id도 넣는다.
 */
export const defaultPhraseId = (person: string, kind: PhraseKind, i: number, guardian?: string | null) =>
  uuid5(
    DOSE_NAMESPACE,
    kind === 'cheer' && guardian ? `phrase:${person}:cheer:${guardian}:${i}` : `phrase:${person}:${kind}:${i}`,
  )

/** 같은 말이 여러 줄이면 앞의 것만(D-097 전에 두 벌로 옮겨진 데이터) */
export function uniquePhrases(rows: Row[]): { keep: Row[]; extra: Row[] } {
  const seen = new Set<string>()
  const keep: Row[] = []
  const extra: Row[] = []
  for (const r of rows) {
    const t = String(r.text)
    if (seen.has(t)) {
      extra.push(r)
    } else {
      seen.add(t)
      keep.push(r)
    }
  }
  return { keep, extra }
}

/** 고친 문구가 있으면 그것, 없으면 기본 문구. 응원(cheer)은 이 폰 보호자(나)의 것만(C-2 보호자마다 따로) */
export function usePhrases(person: string | null, kind: PhraseKind): { rows: Row[]; texts: string[]; extra: Row[] } {
  const app = useApp()
  const all = useRows('phrase', person ? { person_id: person, kind } : null, 'sort_order').filter(
    (r) => !r.deleted_at && (kind !== 'cheer' || r.guardian_id === app.me),
  )
  const { keep: rows, extra } = uniquePhrases(all)
  const links = useRows('care_link', person && kind === 'cheer' ? { person_id: person } : null)
  // 부르는 이름(엄마 등) — 없으면 보호자 자기 이름(B4 방 이름과 같은 규칙)
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    (person !== app.me ? nameOf(app.everybody, app.me) : '')
  const base = kind === 'cheer' ? cheerDefaults(call, nameOf(app.persons, person)) : DEFAULT[kind]
  return { rows, extra, texts: rows.length ? rows.map((r) => String(r.text)) : base }
}

/** 적고 보내기 칸(기본 켜짐). 폰 DB는 0/1, 서버는 true/false */
export const freeTextOn = (v: unknown) => v !== false && v !== 0

export function usePersonSetting(person: string | null): Row | undefined {
  return useRows('person_setting', person ? { person_id: person } : null)[0]
}

/** F5 아이 폰 설정(보호자 폰). 가족 방 톱니에서 열림 */
export function KidPhoneSettings(props: {
  onBack: () => void
  phrases: (kind: PhraseKind) => void
  /** 밤 정리 알람 › → S8g(보호자가 대신 정리) */
  night?: () => void
}) {
  const fill = useFill()
  const app = useApp()
  const kid = app.person!
  const name = nameOf(app.persons, kid)
  const ps = usePersonSetting(kid)
  const snooze = useSetting('snooze_choices')
  // 명세 v4.24 X7p 아이 폰: 아이 폰은 더보기가 없어 프로필 머리 카드를 여기 읽기 전용으로(이름 고치기는 보호자)
  const facts = useProfileFacts(kid)
  const prefs = useRows('alert_pref', { person_id: kid, receiver_id: app.me })
  const risk = prefs.find((p) => p.kind === 'risk_card')

  async function setPs(change: Partial<Row>) {
    await app.store.write('person_setting', ps ? { id: ps.id, ...change } : { id: newId(), person_id: kid, ...change })
    app.bump()
  }
  async function setPref(kind: string, row: Row | undefined, change: Partial<Row>) {
    await app.store.write(
      'alert_pref',
      row ? { id: row.id, ...change } : { id: newId(), person_id: kid, receiver_id: app.me, kind, ...change },
    )
    app.bump()
  }

  const links = useRows('care_link', { person_id: kid })
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    nameOf(app.everybody, app.me)
  const voice = String(ps?.child_voice ?? 'sound')
  async function setVoice(v: string) {
    if (v === voice) return
    await setPs({ child_voice: v })
  }
  const toggle = (on: boolean, flip: () => void, label: string, sub?: string, testId?: string) => (
    <button className="f5-row" role="switch" aria-checked={on} data-testid={testId} onClick={flip}>
      <span className="grow">
        <b>{label}</b>
        {sub && <small>{sub}</small>}
      </span>
      <span className={on ? 'switch on' : 'switch'} aria-hidden />
    </button>
  )
  const seg = <T extends string | number>(
    items: { value: T; label: string }[],
    on: T,
    pick: (v: T) => void,
    testId: string,
  ) => (
    <div className="f5-seg" role="radiogroup">
      {items.map((it) => (
        <button
          key={String(it.value)}
          role="radio"
          aria-checked={it.value === on}
          data-testid={`${testId}-${it.value}`}
          className={it.value === on ? 'btn s primary' : 'btn s'}
          onClick={() => pick(it.value)}
        >
          {it.label}
        </button>
      ))}
    </div>
  )

  // F-05: 아이 폰 설정(K10)은 늘 열림 — '설정 보이기' 줄은 없앤다(와이어프레임 B4 v4.5 F5)
  return (
    <Screen id="F5" title={`${name} 폰 설정`} onBack={props.onBack} className="f5">
      {facts && <ProfileHead facts={facts} />}
      <div className="f5-card">
        <b>&lsquo;조금 뒤에&rsquo;를 누르면</b>
        <small>얼마 뒤에 다시 물을지 정해요</small>
        {seg(
          snooze.map((m) => ({ value: m, label: minutesLabel(m) })),
          Number(ps?.recheck_interval_min ?? snoozeDefault(snooze)),
          (m) => setPs({ recheck_interval_min: m }),
          'F5-recheck',
        )}
      </div>
      <div className="f5-card">
        <b>여남이 목소리</b>
        <small>아이 폰의 ♪ 버튼도 여기에 따라요</small>
        {seg(VOICE_ITEMS, voice, (v) => setVoice(v), 'F5-voice')}
      </div>
      <div className="f5-card">
        {/* B4 v4.11 F5: '엄마에게 알릴 때'(15·30·60분) → '알림 받기'(매번 · 놓쳤을 때만(기본) · 안 받음). 방식은 GM8 */}
        <b>알림 받기</b>
        <small>{fill('기본은 놓쳤을 때만(약 시각 {late_min}분 뒤) · 20분 안팎 늦을 수 있어요')}</small>
        {seg(
          LEVELS,
          alertLevel(prefs),
          (v) => void setAlertLevel(app.store, prefs, { person: kid, receiver: app.me! }, v, app.me).then(app.bump),
          'F5-norecord',
        )}
      </div>
      <div className="f5-card">
        {toggle(
          Boolean(ps?.child_lock_alarm),
          () => setPs({ child_lock_alarm: !ps?.child_lock_alarm }),
          '잠금 화면 알람',
          '잠겨 있어도 약 시간에 화면 가득(K2L)',
          'F5-lock',
        )}
      </div>
      <div className="f5-card">
        {toggle(
          risk?.enabled !== false,
          () => setPref('risk_card', risk, { enabled: risk?.enabled === false }),
          '‘많이 아파요’를 누르면 바로 알리기',
          undefined,
          'F5-risk',
        )}
        {toggle(
          freeTextOn(ps?.child_free_text),
          () => setPs({ child_free_text: !freeTextOn(ps?.child_free_text) }),
          `${name} 폰에서 직접 적어 보내기`,
          '끄면 고른 말만 보낼 수 있어요',
          'F5-free',
        )}
      </div>
      <button className="f5-card f5-link" data-testid="F5-night" onClick={props.night} disabled={!props.night}>
        <span className="grow">
          <b>밤 정리 알람</b>
          <small>기록 없는 약 · 오늘 몸을 {call} 폰에서 정리</small>
        </span>
        <b>밤 10시 ›</b>
      </button>
      <div className="f5-two">
        <button className="f5-card f5-link" data-testid="F5-cheer" onClick={() => props.phrases('cheer')}>
          <b className="grow">응원 문구</b>›
        </button>
        <button className="f5-card f5-link" data-testid="F5-reply" onClick={() => props.phrases('reply')}>
          <b className="grow">답장 문구</b>›
        </button>
      </div>
    </Screen>
  )
}

const VOICE_ITEMS = [
  { value: 'sound', label: '소리로' },
  { value: 'vibrate', label: '진동만' },
  { value: 'off', label: '소리 없이' },
]

/** F6 응원 · 답장 문구: 더하기 · 고치기 · 빼기 · 순서(위로). 처음 고치면 기본 문구를 줄로 옮겨 적는다 */
export function PhraseEdit(props: { kind: PhraseKind; person: string; onDone: () => void }) {
  const app = useApp()
  const { rows, texts, extra } = usePhrases(props.person, props.kind)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  /** 저장 중에 또 누르면 무시(폰 DB에 열 줄 쓰는 동안 두 번 눌림 → 두 벌, D-097) */
  const busy = useRef(false)

  /** 기본 문구뿐이면 먼저 줄로 만든다. 두 벌로 옮겨진 줄이 있으면 지운다 */
  async function materialize(): Promise<Row[]> {
    for (const r of extra) await app.store.write('phrase', { id: r.id }, { delete: true })
    if (rows.length) return rows
    const made: Row[] = []
    for (const [i, t] of texts.entries()) {
      const row = {
        id: defaultPhraseId(props.person, props.kind, i, app.me),
        person_id: props.person,
        kind: props.kind,
        text: t,
        sort_order: i,
        ...(props.kind === 'cheer' ? { guardian_id: app.me } : {}),
        ...(props.kind === 'send' ? { grp: groupOf({ text: t }) } : {}),
      }
      await app.store.write('phrase', row)
      made.push(row as Row)
    }
    return made
  }
  async function once(job: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    try {
      await job()
    } finally {
      busy.current = false
      app.bump()
    }
  }
  const add = () =>
    once(async () => {
      const t = text.trim()
      if (!t) return
      const list = await materialize()
      if (editing !== null) {
        await app.store.write('phrase', { id: list[editing].id, text: t })
      } else if (!list.some((r) => String(r.text) === t)) {
        await app.store.write('phrase', {
          id: newId(),
          person_id: props.person,
          kind: props.kind,
          text: t,
          sort_order: list.length,
          ...(props.kind === 'cheer' ? { guardian_id: app.me } : {}),
        })
      }
      setText('')
      setEditing(null)
    })
  const remove = (i: number) =>
    once(async () => {
      const list = await materialize()
      await app.store.write('phrase', { id: list[i].id }, { delete: true })
    })
  const up = (i: number) =>
    once(async () => {
      if (i === 0) return
      const list = await materialize()
      await app.store.write('phrase', { id: list[i].id, sort_order: i - 1 })
      await app.store.write('phrase', { id: list[i - 1].id, sort_order: i })
    })

  const name = nameOf(app.persons, props.person)
  const links = useRows('care_link', { person_id: props.person })
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    nameOf(app.everybody, app.me)
  const cheer = props.kind === 'cheer'
  // C-2(희성님 12/13 재결정) F6 안내: 응원 문구는 보호자마다 따로 — 다른 보호자의 부르는 말(아빠 등)
  const others = links
    .filter((l) => l.guardian_id !== app.me && l.guardian_id !== props.person && !l.deleted_at)
    .map((l) => String(l.guardian_name ?? ''))
    .filter(Boolean)
    .join(' · ')
  // F6b: 답장 문구는 아이 폰 응원 아래 버튼이라 4개까지
  const full = props.kind === 'reply' && editing === null && texts.length >= GROUP_MAX
  return (
    <Screen
      id={cheer ? 'F6' : props.kind === 'reply' ? 'F6b' : 'F6s'}
      className="f6"
      title={cheer ? '응원 문구' : props.kind === 'reply' ? `${name} 답장 문구` : `${name} 보낼 말`}
      onBack={props.onDone}
      footer={
        <button className="btn l primary" onClick={props.onDone}>
          다 됐어요
        </button>
      }
    >
      <b className="f6-h">
        {cheer ? `${call} 응원 문구` : props.kind === 'reply' ? `${name} 답장 문구` : `${name} 보낼 말`}
      </b>
      <small className="f6-sub">
        {cheer
          ? '응원 보내기에서 바로 누를 말이에요 · 끌어서 순서를 바꿔요'
          : `${josa(name, '가')} 응원을 받으면 누를 말이에요 · 끌어서 순서를 바꿔요`}
      </small>
      <div className="kid-list f6-list">
        {texts.map((t, i) => (
          <div key={`${i}${t}`} className="row">
            <button className="handle" aria-label="위로" disabled={i === 0} onClick={() => up(i)}>
              ≡
            </button>
            <span className="text">{t}</span>
            <button className="edit" onClick={() => (setEditing(i), setText(t))}>
              고치기
            </button>
            <button className="out" onClick={() => remove(i)}>
              빼기
            </button>
          </div>
        ))}
      </div>
      <div className="f6-add">
        <input
          className="field"
          aria-label={editing !== null ? '고칠 말' : '더할 말'}
          placeholder={editing !== null ? '고칠 말' : '새 문구 적기'}
          maxLength={30}
          value={text}
          disabled={full}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn primary" disabled={!text.trim() || full} onClick={add}>
          {editing !== null ? '고치기' : '더하기'}
        </button>
      </div>
      <small className="f6-sub">
        {cheer
          ? `${name} 폰에는 여남이 말풍선으로 가요 · ${others || '다른 가족'} 폰의 문구는 따로예요`
          : props.kind === 'reply'
            ? `${name} 폰의 응원 아래 답 버튼으로 보여요 · ${GROUP_MAX}개까지`
            : `${name} 폰의 ＋에서 골라 보내요`}
      </small>
    </Screen>
  )
}
