import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { monthDay } from '../app/time'
import { DanaCore } from '../bridge/core'
import { OVERSEAS, SENSITIVE } from '../data/consentText'
import { CONSENT_TEXT_VERSION } from '../data/people'
import { newId } from '../data/store'
import { Badge, Choice, ICONS, Screen } from '../ui/kit'
import { ConsentTable } from './Onboarding'

type Status = { notifications: boolean; exactAlarm: boolean; battery?: boolean }

function StatusRow(props: { label: string; sub?: string; on: boolean; fix: () => void }) {
  return (
    <div className="row place-row">
      <span className="grow">
        <strong>{props.label}</strong>
        {props.sub && (
          <small className="sub" style={{ display: 'block' }}>
            {props.sub}
          </small>
        )}
      </span>
      {props.on ? (
        <span className="pill on">켜짐</span>
      ) : (
        <button className="btn small answer" onClick={props.fix}>
          켜기
        </button>
      )}
    </div>
  )
}

/**
 * X5 알림: 폰 허락(알림·정확한 알람·배터리 제한) · 밤 정리 알람(켜고 끄기·시각) · 생활 시간.
 * 설정 화면을 다녀오면 상태를 다시 읽는다(화면이 다시 보일 때).
 * 배터리·밤 정리는 새 APK가 알려 줄 때만 보인다(옛 APK면 숨김).
 */
export function AlarmSettings(props: { onBack: () => void; lifeTime: () => void }) {
  const app = useApp()
  const [st, setSt] = useState<Status | null>(null)
  const ds = useRows('device_setting', {})[0]
  useEffect(() => {
    const read = () => app.store.alarmStatus().then(setSt)
    void read()
    const on = () => document.visibilityState === 'visible' && read()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [app.store])
  const fresh = st?.battery !== undefined
  const nightOn = ds ? ds.night_close_on !== false : true
  const nightAt = String(ds?.night_close_at ?? '22:00').slice(0, 5)
  const setNight = async (row: Record<string, unknown>) => {
    await app.store.write('device_setting', ds ? { id: ds.id, ...row } : { id: newId(), ...row })
    app.bump()
  }
  return (
    <Screen title="알림" onBack={props.onBack}>
      <p className="section">폰 허락</p>
      <div className="group">
        {st ? (
          <>
            <StatusRow
              label="알림"
              sub="약 먹을 시간에 알려 드려요"
              on={st.notifications}
              fix={() => app.store.requestPermission('notifications')}
            />
            <StatusRow
              label="정확한 시간에 울리기"
              sub="절전 중에도 제시간에"
              on={st.exactAlarm}
              fix={() => app.store.requestPermission('exactAlarm')}
            />
            {fresh && (
              <StatusRow
                label="배터리 제한 풀기"
                sub="목록에서 다나를 '제한 없음'으로 바꿔 주세요"
                on={Boolean(st.battery)}
                fix={() => app.store.requestPermission('battery')}
              />
            )}
          </>
        ) : (
          <p className="sub pad">읽는 중…</p>
        )}
      </div>
      {fresh && (
        <>
          <p className="section">밤 정리</p>
          <div className="group">
            <button
              className="choice with-icon"
              role="switch"
              aria-checked={nightOn}
              onClick={() => setNight({ night_close_on: !nightOn })}
            >
              <span className="grow">
                밤 정리 알람
                <small>기록이 없는 약·오늘 몸을 하루 끝에 한 번. 다 적은 날은 울리지 않아요</small>
              </span>
              <span className={nightOn ? 'switch on' : 'switch'} aria-hidden />
            </button>
            {nightOn && (
              <label className="row place-row">
                <strong className="grow">시각</strong>
                <input
                  className="field time"
                  type="time"
                  aria-label="밤 정리 시각"
                  value={nightAt}
                  onChange={(e) => e.target.value && setNight({ night_close_at: e.target.value })}
                />
              </label>
            )}
          </div>
        </>
      )}
      <PushTestRow />
      <p className="section">약 시각</p>
      <div className="group">
        <Choice
          chev
          icon={ICONS.clock}
          title="생활 시간"
          sub="아침·점심·저녁·자기 전 · 일하는/학교 시간엔 조용히"
          onClick={props.lifeTime}
        />
      </div>
    </Screen>
  )
}

const PUSH_STEP: Record<string, string> = {
  server: '서버에 푸시 설정이 없어요(개발팀 확인)',
  token: '이 폰이 아직 푸시 주소를 서버에 알리지 못했어요. 앱을 껐다 켠 뒤 다시 눌러 보세요',
  network: '서버에 닿지 않았어요. 인터넷을 확인해 주세요',
}

/** 가족 소식 푸시가 이 폰까지 오는지 시험(서버 → FCM → 폰). 막힌 단계를 그대로 보여 준다 */
function PushTestRow() {
  const app = useApp()
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    const r = await app.people.pushTest()
    setBusy(false)
    setMsg(
      r.ok
        ? '보냈어요. 몇 초 안에 "알림 시험이에요" 알림이 오면 정상이에요. 안 오면 폰의 다나 알림·배터리 설정을 봐 주세요'
        : r.step === 'fcm'
          ? `구글 알림 서버가 받지 않았어요(${r.reason ?? ''}). 이 내용을 개발팀에 알려 주세요`
          : PUSH_STEP[r.step],
    )
  }
  return (
    <>
      <p className="section">가족 소식 푸시</p>
      <div className="group">
        <div className="row place-row">
          <span className="grow">
            <strong>알림 시험 보내기</strong>
            <small className="sub" style={{ display: 'block' }}>
              이 폰으로 시험 알림 하나를 보내요
            </small>
          </span>
          <button className="btn small answer" disabled={busy} onClick={run}>
            {busy ? '보내는 중…' : '보내기'}
          </button>
        </div>
        {msg && <p className="notice pad">{msg}</p>}
      </div>
    </>
  )
}

const KIND: Record<string, string> = {
  share: '가족과 같이 보기',
  sensitive: '① 건강 정보(민감 정보) 수집·이용',
  overseas: '② 기록 보관 서버(국외) 이전',
  legal_rep: '법정대리인 확인',
}

/**
 * X7 내 정보: 부르는 이름·태어난 해 고치기 · 폰과 앱 · 동의 다시 보기.
 * 동의 거두기·내보내기·모두 지우기는 서버 지우기 절차와 함께(1.5) — 지금은 보이지 않는다.
 */
export function MyInfo(props: { onBack: () => void }) {
  const app = useApp()
  const me = app.persons.find((p) => p.id === app.person)
  const [name, setName] = useState('')
  const [year, setYear] = useState(0)
  const [saved, setSaved] = useState('')
  const [read, setRead] = useState<'sensitive' | 'overseas' | null>(null)
  const [info, setInfo] = useState<{ native: number; web: number; bridge: number } | null>(null)
  const consents = useRows('consent', app.person ? { person_id: app.person } : null, 'at desc', 50)
  useEffect(() => {
    if (me) {
      setName(String(me.display_name ?? ''))
      setYear(Number(me.birth_year ?? 0))
    }
  }, [me])
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      DanaCore.appInfo()
        .then(setInfo)
        .catch(() => undefined)
  }, [])
  if (!me) return <Screen title="내 정보" onBack={props.onBack} children={null} />
  const THIS_YEAR = new Date().getFullYear()
  async function save() {
    await app.store.write('person', { id: me!.id, display_name: name.trim(), birth_year: year || null })
    app.bump()
    setSaved('고쳤어요')
  }
  const latest = new Map<string, (typeof consents)[number]>()
  for (const c of consents) if (!latest.has(String(c.kind))) latest.set(String(c.kind), c)
  return (
    <Screen title={app.person === app.me ? '내 정보' : `${nameOf(app.persons, app.person)} 정보`} onBack={props.onBack}>
      <p className="section">부르는 이름 · 태어난 해</p>
      <div className="card">
        <input
          className="field"
          aria-label="부르는 이름"
          value={name}
          maxLength={20}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="row">
          <button
            className="btn small"
            aria-label="한 해 앞"
            onClick={() => setYear((y) => Math.max(1900, (y || THIS_YEAR) - 1))}
          >
            −1
          </button>
          <strong className="grow" style={{ textAlign: 'center' }}>
            {year ? `${year}년 · ${THIS_YEAR - year}세` : '모름'}
          </strong>
          <button
            className="btn small"
            aria-label="한 해 뒤"
            onClick={() => setYear((y) => Math.min(THIS_YEAR, (y || THIS_YEAR) + 1))}
          >
            +1
          </button>
        </div>
        <button className="btn answer" disabled={!name.trim()} onClick={save}>
          고친 대로 저장
        </button>
        {saved && <p className="notice">{saved}</p>}
        <p className="sub">실명·전화번호는 받지 않아요. 잠금 화면 알림에는 이름이 나오지 않아요</p>
      </div>
      <p className="section">동의</p>
      <div className="group">
        {latest.size === 0 && <p className="sub pad">받은 동의가 없어요(이 폰에서만 쓰는 중)</p>}
        {[...latest.values()].map((c) => (
          <div key={c.id} className="row place-row">
            <span className="grow">
              <strong>{KIND[String(c.kind)] ?? String(c.kind)}</strong>
              <small className="sub" style={{ display: 'block' }}>
                {c.granted ? '동의함' : '거둠'} · {monthDay(String(c.at).slice(0, 10))} ·{' '}
                {nameOf(app.persons, String(c.given_by))}
                {String(c.text_version) !== CONSENT_TEXT_VERSION ? ' · 예전 문구' : ''}
              </small>
            </span>
            {(c.kind === 'sensitive' || c.kind === 'overseas') && (
              <button className="btn text" onClick={() => setRead(read === c.kind ? null : (c.kind as 'sensitive'))}>
                {read === c.kind ? '접기' : '문구'}
              </button>
            )}
          </div>
        ))}
      </div>
      {read && (
        <div className="card consent-text" style={{ paddingLeft: 16 }}>
          <p>{read === 'sensitive' ? SENSITIVE.lead : OVERSEAS.lead}</p>
          <ConsentTable rows={read === 'sensitive' ? SENSITIVE.rows : OVERSEAS.rows} />
        </div>
      )}
      <p className="sub">동의를 거두거나 기록을 모두 지우는 기능은 다음 판에서 열어요. 지금은 개발팀에 말해 주세요</p>
      {info && (
        <>
          <p className="section">폰과 앱</p>
          <div className="card">
            <span className="sub">
              앱 {info.native} · 화면 {info.web} · 브리지 {info.bridge}
            </span>
          </div>
        </>
      )}
    </Screen>
  )
}

const PERM: Record<string, string> = { manage: '보기와 같이 기록', view: '보기만' }

/** X3 가족: 이 사람을 같이 보는 가족(보호자)과 권한, + 가족 초대. 바꾸기·빼기는 서버 권한 절차와 함께(1.5) */
export function FamilyList(props: { onBack: () => void; invite: () => void }) {
  const app = useApp()
  const links = useRows('care_link', app.person ? { person_id: app.person } : null)
  const mine = useRows('care_link', app.me ? { guardian_id: app.me } : null)
  const others = links.filter((l) => l.guardian_id !== app.person)
  return (
    <Screen title="가족" onBack={props.onBack}>
      <p className="section">{nameOf(app.persons, app.person)} · 같이 보는 가족</p>
      <div className="group">
        {others.length === 0 && <p className="sub pad">아직 같이 보는 가족이 없어요</p>}
        {others.map((l) => (
          <div key={l.id} className="row place-row">
            <Badge d={ICONS.family} small />
            <span className="grow">
              <strong>{nameOf(app.persons, String(l.guardian_id)) || '가족'}</strong>
              <small className="sub" style={{ display: 'block' }}>
                {PERM[String(l.permission)] ?? String(l.permission)}
              </small>
            </span>
          </div>
        ))}
      </div>
      {mine.filter((l) => l.person_id !== app.me).length > 0 && (
        <>
          <p className="section">내가 챙기는 사람</p>
          <div className="group">
            {mine
              .filter((l) => l.person_id !== app.me)
              .map((l) => (
                <div key={l.id} className="row place-row">
                  <Badge d={ICONS.child} small />
                  <strong className="grow">{nameOf(app.persons, String(l.person_id))}</strong>
                  <span className="pill">{PERM[String(l.permission)] ?? ''}</span>
                </div>
              ))}
          </div>
        </>
      )}
      <button className="btn answer" onClick={props.invite}>
        ＋ 가족 초대 · 아이 폰 잇기
      </button>
      <p className="sub">권한 바꾸기·빼기는 다음 판에서 열어요</p>
    </Screen>
  )
}
