import { useRef, useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import type { Row } from '../bridge/core'
import { newId } from '../data/store'
import { DOSE_NAMESPACE, uuid5 } from '../data/uuid5'
import { Chips, Choice, Screen } from '../ui/kit'
import { callTo, josa } from '../app/josa'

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

/** 기본 문구를 줄로 옮길 때 id는 사람·종류·순번으로 정한다 — 두 번 옮겨도(두 번 누름 · 두 폰) 같은 줄(D-097) */
export const defaultPhraseId = (person: string, kind: PhraseKind, i: number) =>
  uuid5(DOSE_NAMESPACE, `phrase:${person}:${kind}:${i}`)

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

/** 고친 문구가 있으면 그것, 없으면 기본 문구 */
export function usePhrases(person: string | null, kind: PhraseKind): { rows: Row[]; texts: string[]; extra: Row[] } {
  const all = useRows('phrase', person ? { person_id: person, kind } : null, 'sort_order').filter((r) => !r.deleted_at)
  const { keep: rows, extra } = uniquePhrases(all)
  const app = useApp()
  const links = useRows('care_link', person && kind === 'cheer' ? { person_id: person } : null)
  // 부르는 이름(엄마 등) — 없으면 보호자 자기 이름(B4 방 이름과 같은 규칙)
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    (person !== app.me ? nameOf(app.persons, app.me) : '')
  const base = kind === 'cheer' ? cheerDefaults(call, nameOf(app.persons, person)) : DEFAULT[kind]
  return { rows, extra, texts: rows.length ? rows.map((r) => String(r.text)) : base }
}

/** 적고 보내기 칸(기본 켜짐). 폰 DB는 0/1, 서버는 true/false */
export const freeTextOn = (v: unknown) => v !== false && v !== 0

export function usePersonSetting(person: string | null): Row | undefined {
  return useRows('person_setting', person ? { person_id: person } : null)[0]
}

/** F5 아이 폰 설정(보호자 폰). 가족 방 톱니에서 열림 */
export function KidPhoneSettings(props: { onBack: () => void; phrases: (kind: PhraseKind) => void }) {
  const app = useApp()
  const kid = app.person!
  const name = nameOf(app.persons, kid)
  const ps = usePersonSetting(kid)
  const prefs = useRows('alert_pref', { person_id: kid, receiver_id: app.me })
  const noRecord = prefs.find((p) => p.kind === 'no_record')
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

  const toggle = (on: boolean, flip: () => void, label: string, sub?: string) => (
    <button className="choice with-icon" role="switch" aria-checked={on} onClick={flip}>
      <span className="grow">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      <span className={on ? 'switch on' : 'switch'} aria-hidden />
    </button>
  )

  return (
    <Screen title={`${name} 폰 설정`} onBack={props.onBack}>
      <p className="section">약 시간</p>
      <p className="sub">‘조금 뒤에’를 누르면 다시 묻는 간격</p>
      <Chips
        options={[10, 20, 30, 60].map((m) => ({ value: m, label: `${m}분` }))}
        value={Number(ps?.recheck_interval_min ?? 30)}
        onChange={(m) => setPs({ recheck_interval_min: m })}
      />
      <p className="sub">약 기록이 없을 때 나에게 알리기</p>
      <Chips
        options={[{ value: 0, label: '알리지 않기' }, ...[15, 30, 60].map((m) => ({ value: m, label: `${m}분 뒤` }))]}
        value={noRecord?.enabled === false ? 0 : Number(noRecord?.delay_min ?? 30)}
        onChange={(m) => setPref('no_record', noRecord, m ? { enabled: true, delay_min: m } : { enabled: false })}
      />
      <p className="section">알림과 화면</p>
      <div className="group">
        {toggle(
          risk?.enabled !== false,
          () => setPref('risk_card', risk, { enabled: risk?.enabled === false }),
          '‘많이 아파요’를 누르면 바로 알리기',
        )}
        {toggle(
          Boolean(ps?.child_lock_alarm),
          () => setPs({ child_lock_alarm: !ps?.child_lock_alarm }),
          '잠금 화면에 약 시간 크게 띄우기',
          `${name} 폰이 잠겨 있을 때`,
        )}
        {toggle(
          Boolean(ps?.child_show_settings),
          () => setPs({ child_show_settings: !ps?.child_show_settings }),
          `${name} 폰에 설정 보이기`,
          '보낼 말을 직접 고칠 수 있어요',
        )}
        {toggle(
          freeTextOn(ps?.child_free_text),
          () => setPs({ child_free_text: !freeTextOn(ps?.child_free_text) }),
          `${name} 폰에서 직접 적어 보내기`,
          '끄면 고른 말만 보낼 수 있어요',
        )}
      </div>
      <p className="section">문구</p>
      <div className="group">
        <Choice chev title="응원 문구" sub="가족 방에서 누르면 바로 가는 말" onClick={() => props.phrases('cheer')} />
        <Choice
          chev
          title={`${name} 답장 문구`}
          sub={`${josa(name, '가')} ＋에서 고르는 말`}
          onClick={() => props.phrases('send')}
        />
      </div>
    </Screen>
  )
}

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
        id: defaultPhraseId(props.person, props.kind, i),
        person_id: props.person,
        kind: props.kind,
        text: t,
        sort_order: i,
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

  return (
    <Screen
      title={props.kind === 'cheer' ? '응원 문구' : '답장 문구'}
      onBack={props.onDone}
      footer={
        <button className="btn primary" onClick={props.onDone}>
          다 됐어요
        </button>
      }
    >
      {texts.map((t, i) => (
        <div key={`${i}${t}`} className="row card">
          <button
            className="grow"
            style={{ textAlign: 'left', background: 'none', border: 0, font: 'inherit', color: 'inherit', padding: 8 }}
            onClick={() => (setEditing(i), setText(t))}
          >
            {t}
          </button>
          <button className="btn small" aria-label="위로" disabled={i === 0} onClick={() => up(i)}>
            ↑
          </button>
          <button className="btn small" onClick={() => remove(i)}>
            빼기
          </button>
        </div>
      ))}
      <div className="row">
        <input
          className="field grow"
          aria-label={editing !== null ? '고칠 말' : '더할 말'}
          placeholder={editing !== null ? '고칠 말' : '더할 말'}
          maxLength={30}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn small" disabled={!text.trim()} onClick={add}>
          {editing !== null ? '고치기' : '더하기'}
        </button>
      </div>
    </Screen>
  )
}
