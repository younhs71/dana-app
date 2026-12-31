import { useEffect, useRef, useState } from 'react'
import { nameOf, useApp } from '../app/context'
import { familyOf, saveFamily, useLocalPref, type FamilyPhone } from '../data/localPrefs'
import { telHref, telOnly, telShow } from '../data/tel'
import { useSetting } from '../data/settings'
import { Screen, Sheet } from '../ui/kit'
import { LineIcon } from '../ui/icons'

/**
 * FR-SHR-011 급할 때 걸 가족 번호(X7a): 3명까지(부르는 이름 + 번호) · 병원 번호.
 * 가족 번호는 이 폰에만 둔다(서버로 보내지 않음, Q-45). 예전에 X7에 적은 번호 하나(person.guardian_phone)는
 * 처음 읽을 때 첫 번째 가족으로 옮기고 서버 쪽 칸은 비운다.
 */
export function useFamilyPhones(person: string | null | undefined): FamilyPhone[] | null {
  const app = useApp()
  const [raw, , ready] = useLocalPref('family_phones')
  const moved = useRef(new Set<string>())
  const legacy = app.persons.find((p) => p.id === person)?.guardian_phone
  const list = familyOf(raw, person)
  useEffect(() => {
    if (!ready || !person || list.length || !telOnly(legacy) || moved.current.has(person)) return
    moved.current.add(person)
    void (async () => {
      await saveFamily(person, [{ name: '가족', tel: telOnly(legacy) }])
      await app.store.write('person', { id: person, guardian_phone: null }).catch(() => undefined)
      app.bump()
    })()
  }, [ready, person, list.length, legacy, app])
  if (!ready) return null
  // 옮기는 사이에도 예전 번호로 걸 수 있게
  return list.length ? list : telOnly(legacy) ? [{ name: '가족', tel: telOnly(legacy) }] : []
}

/** X7b 번호 가운데를 가림(010-••••-1234) — 시트는 남이 볼 수 있는 화면이라 */
export function telMasked(tel: unknown): string {
  const t = telShow(tel)
  const parts = t.split('-')
  return parts.length === 3 ? `${parts[0]}-••••-${parts[2]}` : t
}

/**
 * X7b 누구에게 걸까요(가족 부르기, A-19 · FR-SHR-011): 급할 때 걸 번호(X7a)의 가족. 번호는 이 폰에만.
 * 1명이면 이 시트 없이 바로 전화(FamilyCallButton), 2~3명이면 이 시트. 아래 '번호 바꾸기 · 급할 때 걸 번호 ›' → X7a
 */
export function FamilyCallSheet(props: {
  person: string
  onClose: () => void
  edit?: () => void
  /** 이미 읽은 목록(버튼에서 열 때 · 시트가 빈 채로 깜빡이지 않게) */
  list?: FamilyPhone[]
}) {
  const loaded = useFamilyPhones(props.person)
  const list = loaded?.length ? loaded : (props.list ?? [])
  return (
    <Sheet title="누구에게 걸까요?" onClose={props.onClose} screenId="X7b">
      <div className="call-list">
        {list.length === 0 && <p className="sub">아직 적은 번호가 없어요</p>}
        {list.map((f, i) => (
          <a key={i} className="call-row" data-testid={`call-family-${i}`} href={telHref(f.tel) ?? undefined}>
            <span className="grow">
              <b>{f.name}</b>
              <span className="sub">{telMasked(f.tel)}</span>
            </span>
            <span className="btn s call-btn">전화하기</span>
          </a>
        ))}
      </div>
      {props.edit && (
        <button className="link" data-testid="X7b-edit" onClick={props.edit}>
          번호 바꾸기 · 급할 때 걸 번호 ›
        </button>
      )}
    </Sheet>
  )
}

/** 아플 때 카드 · 중요 증상 · C5의 가족 전화: 1명이면 바로 전화, 0명 · 2~3명이면 X7b 시트 */
export function FamilyCallButton(props: {
  person: string
  testId?: string
  label?: string
  /** 번호가 없을 때도 보이고 X7b에서 번호 적기로(C5 가족 부르기) */
  always?: boolean
  edit?: () => void
  className?: string
}) {
  const list = useFamilyPhones(props.person) ?? []
  const [pick, setPick] = useState(false)
  const label = props.label ?? '가족에게 전화'
  const cls = props.className ?? 'btn'
  if (!list.length && !props.always) return null
  if (list.length === 1)
    return (
      <a className={`${cls} tel`} data-testid={props.testId} href={telHref(list[0].tel) ?? undefined}>
        {label} · {list[0].name}
      </a>
    )
  return (
    <>
      <button className={cls} data-testid={props.testId} onClick={() => setPick(true)}>
        {label}
        {list.length > 1 ? ' ›' : ''}
      </button>
      {pick && <FamilyCallSheet person={props.person} list={list} onClose={() => setPick(false)} edit={props.edit} />}
    </>
  )
}

/** X7a 급할 때 걸 번호 */
export function EmergencyPhones(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.person
  const me = app.persons.find((p) => p.id === person)
  const list = useFamilyPhones(person)
  const max = useSetting('family_phone_max')
  const [edit, setEdit] = useState<{ i: number | null; name: string; tel: string } | null>(null)
  const [hospital, setHospital] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => setHospital(String(me?.hospital_phone ?? '')), [me?.hospital_phone])
  if (!person || !list) return <Screen id="X7a" title="급할 때 걸 번호" onBack={props.onBack} children={null} />
  const save = async () => {
    if (!edit || !telOnly(edit.tel)) return
    const next = [...list]
    const row = { name: edit.name.trim() || '가족', tel: telOnly(edit.tel) }
    if (edit.i === null) next.push(row)
    else next[edit.i] = row
    await saveFamily(person, next)
    setEdit(null)
    setNote('저장했어요')
  }
  const remove = async (i: number) => {
    await saveFamily(
      person,
      list.filter((_, j) => j !== i),
    )
    setNote('지웠어요')
  }
  const saveHospital = async () => {
    await app.store.write('person', { id: person, hospital_phone: telOnly(hospital) || null })
    app.bump()
    setNote('병원 번호를 고쳤어요')
  }
  return (
    <Screen
      id="X7a"
      title={person === app.me ? '급할 때 걸 번호' : `급할 때 걸 번호 · ${nameOf(app.persons, person)}`}
      onBack={props.onBack}
    >
      <p className="section">가족 · {max}명까지</p>
      <div className="group">
        {list.length === 0 && <p className="sub pad">아직 적은 번호가 없어요</p>}
        {list.map((f, i) => (
          <div key={i} className="row place-row" data-testid={`X7a-family-${i}`}>
            <span className="grow">
              <strong>{f.name}</strong>
              <small className="sub" style={{ display: 'block' }}>
                {telShow(f.tel)}
              </small>
            </span>
            <button className="btn text" onClick={() => setEdit({ i, name: f.name, tel: f.tel })}>
              고치기
            </button>
            <button className="btn text" onClick={() => remove(i)}>
              지우기
            </button>
          </div>
        ))}
      </div>
      {list.length < max && (
        <button className="btn answer" data-testid="X7a-add" onClick={() => setEdit({ i: null, name: '', tel: '' })}>
          ＋ 가족 번호 더하기
        </button>
      )}
      <p className="sub">
        <LineIcon name="lock" />
        번호는 이 폰에만 둬요
      </p>
      <p className="section">다니는 병원</p>
      <div className="card">
        <label className="sub" htmlFor="x7a-hospital">
          병원 번호
        </label>
        <input
          id="x7a-hospital"
          className="field"
          inputMode="tel"
          data-testid="X7a-hospital"
          value={hospital}
          onChange={(e) => setHospital(e.target.value)}
        />
        <button
          className="btn"
          disabled={telOnly(hospital) === telOnly(String(me?.hospital_phone ?? ''))}
          onClick={saveHospital}
        >
          병원 번호 저장
        </button>
      </div>
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      {edit && (
        <Sheet title={edit.i === null ? '가족 번호 더하기' : '가족 번호 고치기'} onClose={() => setEdit(null)}>
          <label className="sub" htmlFor="x7a-name">
            부르는 이름
          </label>
          <input
            id="x7a-name"
            className="field"
            autoFocus={edit.i === null}
            data-testid="X7a-name"
            maxLength={12}
            placeholder="예: 엄마"
            value={edit.name}
            onChange={(e) => setEdit({ ...edit, name: e.target.value })}
          />
          <label className="sub" htmlFor="x7a-tel">
            번호
          </label>
          <input
            id="x7a-tel"
            className="field"
            inputMode="tel"
            data-testid="X7a-tel"
            value={edit.tel}
            onChange={(e) => setEdit({ ...edit, tel: e.target.value })}
          />
          {edit.tel && !telOnly(edit.tel) && <p className="sub">번호를 9~11자리로 적어 주세요</p>}
          <button className="btn primary" data-testid="X7a-save" disabled={!telOnly(edit.tel)} onClick={save}>
            저장
          </button>
          <button className="btn text" onClick={() => setEdit(null)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}
