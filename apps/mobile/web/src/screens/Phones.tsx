import { useEffect, useRef, useState } from 'react'
import { nameOf, useApp } from '../app/context'
import { familyOf, MAX_FAMILY_PHONES, saveFamily, useLocalPref, type FamilyPhone } from '../data/localPrefs'
import { telHref, telOnly, telShow } from '../data/tel'
import { Screen, Sheet } from '../ui/kit'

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

const TEL_STYLE = { display: 'grid', placeItems: 'center', textDecoration: 'none' } as const

/** 아플 때 카드 · 중요 증상의 '가족에게 전화': 1명이면 바로 전화, 2~3명이면 고르는 시트 */
export function FamilyCallButton(props: { person: string; testId?: string; label?: string }) {
  const list = useFamilyPhones(props.person) ?? []
  const [pick, setPick] = useState(false)
  const label = props.label ?? '가족에게 전화'
  if (!list.length) return null
  if (list.length === 1)
    return (
      <a className="btn" data-testid={props.testId} href={telHref(list[0].tel) ?? undefined} style={TEL_STYLE}>
        {label} · {list[0].name}
      </a>
    )
  return (
    <>
      <button className="btn" data-testid={props.testId} onClick={() => setPick(true)}>
        {label} ›
      </button>
      {pick && (
        <Sheet title="누구에게 걸까요?" onClose={() => setPick(false)}>
          {list.map((f, i) => (
            <a
              key={i}
              className="btn"
              data-testid={`call-family-${i}`}
              href={telHref(f.tel) ?? undefined}
              style={TEL_STYLE}
            >
              {f.name} · {telShow(f.tel)}
            </a>
          ))}
          <button className="btn text" onClick={() => setPick(false)}>
            닫기
          </button>
        </Sheet>
      )}
    </>
  )
}

/** X7a 급할 때 걸 번호 */
export function EmergencyPhones(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.person
  const me = app.persons.find((p) => p.id === person)
  const list = useFamilyPhones(person)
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
      <p className="section">가족 · {MAX_FAMILY_PHONES}명까지</p>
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
      {list.length < MAX_FAMILY_PHONES && (
        <button className="btn answer" data-testid="X7a-add" onClick={() => setEdit({ i: null, name: '', tel: '' })}>
          ＋ 가족 번호 더하기
        </button>
      )}
      <p className="sub">
        가족 번호는 이 폰에만 두고 서버로 보내지 않아요. 아플 때 카드 · 중요 증상에서 1명이면 바로, 여럿이면 골라서
        걸어요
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
