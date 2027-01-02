import { useCanInvite } from '../app/useCanInvite'
import { settle } from '../app/arrive'
import type { Sent } from '../data/addressInvites'
import { InviteError } from '../data/invites'
import { inviteText, sendInviteLink } from '../data/inviteShare'
import { AckSheet, sentName, useInbox } from './Invited'
import { AccountSheet, useAccountStatus } from './Account'
import { writeLine } from '../data/recordLines'
import { FailNote, ReportLink } from './Help'
import { Capacitor } from '@capacitor/core'
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { guardianLabel, nameOf, useApp, useCanWrite, useWriteState, useRows, useWriterName } from '../app/context'
import { addDays, localDay, monthDay } from '../app/time'
import { DanaCore } from '../bridge/core'
import { josa } from '../app/josa'
import { collect, toCsv, toJson } from '../data/exportRecords'
import { everAgreed } from '../data/consentState'
import { FAMILY_SHARE, OVERSEAS, SENSITIVE, type ConsentRow } from '../data/consentText'
import { consentTextVersion, failMessage, FamilyError, phoneTextOk, type PhoneInfo } from '../data/people'
import { newId, todayIso } from '../data/store'
import { SEX_OPTIONS } from '../data/conditions'
import { telOnly } from '../data/tel'
import { Badge, Chips, Choice, ICONS, Next, PEN, Screen, Sheet, useGuide } from '../ui/kit'
import { TimeSheet, YearSheet } from '../ui/TimeSheet'
import type { InfoFocus } from './Profile'
import { ampmLabel } from '../app/timePick'
import { faceLabel, myFace, PersonFace } from '../ui/faces'
import { usePhoto } from '../data/photos'
import { AgreeBox } from '../ui/AgreeBox'
import { ConsentTable } from '../ui/ConsentTable'
import { SHARE_KINDS } from '../ui/ShareConsent'
import { PersonChips } from './PersonChips'
import { ringLabel, useRingPrefs } from './Ring'
import { useLeaveGuard } from '../ui/leave'
import { hhmm } from '../app/time'
import type { Row } from '../bridge/core'
import { nowDate } from '../app/clock'
import { conditionPickOn } from '../app/switches'
import { MyConditions } from './community/MyConditions'
import {
  alertLevel,
  cachedStyle,
  cacheStyle,
  canSetWrite,
  LEVEL_LABEL,
  setAlertLevel,
  STYLE_LABEL,
  writeLabel,
  type AlertLevel,
  type AlertStyle,
} from '../app/guardianRoles'
import { setting, useFill } from '../data/settings'
import { LineIcon } from '../ui/icons'
import { isIosShell } from '../ui/ios'
import { phoneWords } from '../ui/phoneWords'

type Status = { notifications: boolean; exactAlarm: boolean; battery?: boolean; fullScreen?: boolean }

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
 * X5 알림: 폰 허락(알림·정확한 알람·배터리 제한) · 밤 정리 알람(켜고 끄기·시각) · 약 먹는 시간.
 * 설정 화면을 다녀오면 상태를 다시 읽는다(화면이 다시 보일 때).
 * 배터리·밤 정리는 새 APK가 알려 줄 때만 보인다(옛 APK면 숨김).
 */
export function AlarmSettings(props: { onBack: () => void; lifeTime: () => void; ring?: () => void; top?: ReactNode }) {
  const app = useApp()
  const rp = useRingPrefs()
  const [st, setSt] = useState<Status | null>(null)
  const ds = useRows('device_setting', {})[0]
  // D-B6-05: 보호자가 GM8에서 정한 내 사람 설정이 있으면 그 값이 앞선다(비면 이 폰 값)
  const myPs = useRows('person_setting', app.me ? { person_id: app.me } : null)[0]
  const read = useCallback(() => app.store.alarmStatus().then(setSt), [app.store])
  useEffect(() => {
    void read()
    const on = () => document.visibilityState === 'visible' && read()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [read])
  const fresh = st?.battery !== undefined
  const ios = isIosShell()
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      DanaCore.appInfo()
        .then((i) => setFull(Boolean(i.fullscreen)))
        .catch(() => undefined)
  }, [])
  // X5 스위치(폰마다). 폰 DB는 0/1
  const flag = (v: unknown, dflt: boolean) => (v === undefined || v === null ? dflt : v !== false && v !== 0)
  const byPerson = (k: 'fullscreen_alarm' | 'body_ask') => myPs?.[k] !== undefined && myPs?.[k] !== null
  const fullOn = byPerson('fullscreen_alarm') ? flag(myPs?.fullscreen_alarm, false) : Boolean(ds?.fullscreen_alarm)
  const preOn = flag(ds?.pre_alarm, false)
  const onTime = flag(ds?.on_time, true) || !preOn
  const againOn = flag(ds?.ask_again, true)
  const bodyOn = byPerson('body_ask') ? flag(myPs?.body_ask, true) : flag(ds?.body_ask, true)
  const nightOn = ds ? ds.night_close_on !== false : true
  const nightAt = String(ds?.night_close_time ?? '22:00').slice(0, 5)
  const [pickNight, setPickNight] = useState(false)
  const setNight = async (row: Record<string, unknown>) => {
    await app.store.write('device_setting', ds ? { id: ds.id, ...row } : { id: newId(), ...row })
    app.bump()
  }
  // 전체화면 · 몸 묻기: 사람 설정이 있으면 같이 바꿔 두 값이 어긋나지 않게
  const setBoth = async (k: 'fullscreen_alarm' | 'body_ask', v: boolean) => {
    if (myPs && byPerson(k)) await app.store.write('person_setting', { id: myPs.id, [k]: v })
    await setNight({ [k]: v })
  }
  return (
    <Screen id="X5" title="알림" onBack={props.onBack}>
      {props.top}
      {/* FR-NTF-014 · 015: 맨 위 울리는 방식 · 간격 → X5a */}
      {props.ring && (
        <div className="group">
          <Choice
            chev
            color="bell"
            title="울리는 방식"
            sub={`${ringLabel(rp.ring)} · 미리 알림 ${preOn ? `${rp.pre}분 전` : '끔'} · 다시 묻기 ${rp.again}분 뒤`}
            testid="ring"
            onClick={props.ring}
          />
        </div>
      )}
      <p className="section">폰 허락</p>
      <div className="group">
        {st ? (
          <>
            <StatusRow
              label="알림"
              sub="약 먹을 시간에 알려 드려요"
              on={st.notifications}
              fix={() => app.store.requestPermission('notifications', { settings: true }).then(read)}
            />
            {/* 아이폰에서 '보통 알림으로'를 골랐으면 알람 허락은 필요 없다 */}
            {rp.ring !== 'n' && (
              <StatusRow
                label={phoneWords().ring}
                sub={phoneWords().ringHow}
                on={st.exactAlarm}
                fix={() => app.store.requestPermission('exactAlarm', { settings: true }).then(read)}
              />
            )}
            {/* K-04: 전체화면 알람을 켰는데 폰 허락이 꺼져 있으면(안드로이드 14+) 허락 줄 */}
            {fullOn && st.fullScreen === false && (
              <StatusRow
                label="전체 화면 알람 허락"
                sub="꺼져 있으면 잠금 화면에 크게 뜨지 않고 보통 알림으로 와요"
                on={false}
                fix={() => app.store.requestPermission('fullScreen')}
              />
            )}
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
      {/* 도움·문의: 알림이 막혔다는 안내 아래 '문제 알리기 ›'(분류 '약 알림') */}
      {st && (!st.notifications || !st.exactAlarm || (fresh && !st.battery)) && <ReportLink category="alarm" />}
      <p className="section">약 시간 알람</p>
      <div className="group">
        <Switch
          on={preOn}
          title="미리 알림"
          sub={
            preOn
              ? `${rp.pre}분 전 · 조용히 한 줄 먼저 · 바꾸기는 울리는 방식에서`
              : '약 시간 전에 조용히 한 줄 먼저 알려요'
          }
          onClick={() => setNight(preOn && !onTime ? { pre_alarm: false, on_time: true } : { pre_alarm: !preOn })}
        />
        <Switch
          on={onTime}
          title="정각에 울리기"
          sub={preOn ? `끄면 ${rp.pre}분 전 알림이 약 알람이 돼요` : '미리 알림을 켜야 끌 수 있어요'}
          disabled={!preOn}
          onClick={() => setNight({ on_time: !onTime })}
        />
        <Switch
          on={againOn}
          title="먹었는지 한 번 더 묻기"
          sub={`답이 없으면 ${rp.again}분 뒤 한 번 더 · 미루면 미룬 시각에`}
          onClick={() => setNight({ ask_again: !againOn })}
        />
        {full && (
          <Switch
            on={fullOn}
            title="전체화면 알람"
            sub="폰이 잠겨 있어도 약 시간에 화면 가득 띄워요. 일하는·학교 시간과 조용한 알림은 빼요"
            onClick={async () => {
              await setBoth('fullscreen_alarm', !fullOn)
              // 명세 v4.28 #13: 주요 알림 방식만 기록 줄(본인 폰에만 보임)
              await writeLine(app.store, {
                person: app.person,
                me: app.me,
                kind: 'alarm_set',
                vals: { after: fullOn ? '보통 알림' : '알람(전체 화면)' },
              })
              // K-04: 켤 때 폰 허락이 없으면 바로 허락 화면
              if (!fullOn && st?.fullScreen === false) await app.store.requestPermission('fullScreen')
            }}
          />
        )}
        <Switch
          on={bodyOn}
          title="몸 상태 묻기"
          sub="새 약을 먹기 시작한 뒤 · 필요할 때 약을 먹고 1시간 뒤 대화방에서"
          onClick={() => setBoth('body_ask', !bodyOn)}
        />
      </div>
      {(fresh || ios) && (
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
              <div className="row place-row" data-testid="X5-night-time">
                <span className="grow">밤 {ampmLabel(nightAt)}</span>
                {/* 와이어프레임 B4 v4.7 X5: '시각 바꾸기' → TP1 시각 고르기 */}
                <button className="link small x5-time" data-testid="X5-night-pick" onClick={() => setPickNight(true)}>
                  시각 바꾸기
                </button>
              </div>
            )}
            {pickNight && (
              <TimeSheet
                title="밤 정리 알람은 몇 시에 울릴까요?"
                value={nightAt}
                onClose={() => setPickNight(false)}
                onPick={(t) => {
                  void setNight({ night_close_time: t })
                  setPickNight(false)
                }}
              />
            )}
          </div>
        </>
      )}
      {/* 아이폰은 가족 소식 푸시가 아직 없다(애플 등록 뒤) */}
      {!ios && <PushTestRow />}
      <p className="section">약 시각</p>
      <div className="group">
        <Choice
          chev
          color="clock"
          title="약 먹는 시간"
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
  sensitive: '건강 정보 수집·이용',
  overseas: '기록 보관 서버(국외)',
  share: '가족과 같이 보기',
  legal_rep: '법정대리인 확인',
  account: '회원 가입',
}

/** X7s 목록 순서(날짜순이면 다시 동의할 때마다 자리가 바뀐다). 초대마다 받는 ④(share_guardian)는 '가족과 같이 보기'와 한 동의라 줄을 따로 두지 않는다(설계 v4.1 R-08) */
const KIND_ORDER = Object.keys(KIND)

/** [문구]로 펼치는 동의 글 */
const KIND_TEXT: Record<string, { lead: string; rows: ConsentRow[] }> = {
  sensitive: SENSITIVE,
  overseas: OVERSEAS,
  share: FAMILY_SHARE,
}

/** 가족 권한·지우기 실패를 짧은 문구로 */
function failText(e: unknown): string {
  if (e instanceof FamilyError) return e.message
  return failMessage(e, '바꾸지 못했어요. 다시 눌러 주세요')
}

/** 본인이거나 그 사람을 '같이 기록'으로 챙기면 동의·가족·지우기를 바꿀 수 있다(useCanWrite와 같은 기준) */
const useCanManage = (person?: string | null) => useCanWrite(person)

/** 프로필에서 고른 항목의 화면(명세 v4.56): 화면 ID · 제목(X7p 줄 이름과 같게, 지우기는 X7e 시트 · X7L 안내 말) */
const PART: Record<InfoFocus, { id: string; title: string }> = {
  cond: { id: 'X7h', title: '병 이름' },
  consent: { id: 'X7s', title: '동의 다시 보기' },
  export: { id: 'X7x', title: '내 기록 내보내기' },
  erase: { id: 'X7e', title: '기록 모두 지우기' },
}

/**
 * X7 기본 정보(명세 v4.56): 부르는 이름·태어난 해(연도 고르기 창)·성별·전화. 병 · 동의 · 내보내기 · 지우기는
 * 항목마다 따로 화면(focus: X7h · X7s · X7x · X7e, 희성님 12/26). '폰과 앱' · '새 폰으로 옮기기'는 X7d 폰 바꾸기 · 동기화.
 * who: 이 사람(X7p = 나, 보호자 폰 X7L 챙기는 사람 줄 = 그 사람). 없으면 지금 보는 사람.
 * openPart: 프로필을 거치지 않고 들어온 길(X7L · GM7 · S3)에서만 — 기본 정보 아래에 항목 줄을 보임.
 */
export function MyInfo(props: {
  onBack: () => void
  phones?: () => void
  face?: () => void
  who?: string
  focus?: InfoFocus
  openPart?: (who: string, focus: InfoFocus) => void
}) {
  const app = useApp()
  const subjectId = props.who ?? app.person
  const me = app.persons.find((p) => p.id === subjectId) ?? app.everybody.find((p) => p.id === subjectId)
  const allLinks = useRows('care_link', {})
  const faceLinks = allLinks.filter((l) => l.guardian_id === app.me && l.person_id !== app.me && !l.deleted_at)
  const [name, setName] = useState('')
  const [year, setYear] = useState(0)
  const [sex, setSex] = useState('')
  const [phone, setPhone] = useState('')
  const [saved, setSaved] = useState('')
  const [read, setRead] = useState<string | null>(null)
  const consents = useRows('consent', subjectId ? { person_id: subjectId } : null, 'at desc', 50)
  const canManage = useCanManage(subjectId)
  const canWrite = useCanWrite(subjectId)
  const denied = useWriteState(subjectId) === 'no'
  const [pickYear, setPickYear] = useState(false)
  const [ask, setAsk] = useState<{ kind: string; granted: boolean } | null>(null)
  const [agree, setAgree] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  const [done, setDone] = useState('')
  useEffect(() => {
    if (me) {
      setName(String(me.display_name ?? ''))
      setYear(Number(me.birth_year ?? 0))
      setSex(String(me.sex ?? ''))
      setPhone(String(me.phone ?? ''))
    }
  }, [me])
  // B-4(백버튼 정비): 고친 칸이 있는데 저장하지 않고 나가면 묻는다
  const nameChg = !!me && name.trim() !== String(me.display_name ?? '').trim()
  const yearChg = !!me && year !== Number(me.birth_year ?? 0)
  const sexChg = !!me && sex !== String(me.sex ?? '')
  // 내 전화번호 칸은 뺐다(희성님 12/27). 번호는 챙기는 사람 것만 고치고, 전에 적은 내 번호는 그대로 둔다
  const phoneChg = !!me && subjectId !== app.me && telOnly(phone) !== telOnly(String(me.phone ?? ''))
  const changedCount = [nameChg, yearChg, sexChg, phoneChg].filter(Boolean).length
  const dirty = changedCount > 0
  const { tryLeave, guard } = useLeaveGuard(dirty)
  const part = props.focus ? PART[props.focus] : null
  const nameGuide = useGuide(!name.trim(), '부르는 이름을 적어 주세요', 'X7-name', true)
  if (!me)
    return <Screen id={part?.id ?? 'X7'} title={part?.title ?? '기본 정보'} onBack={props.onBack} children={null} />
  if (props.focus === 'cond' && conditionPickOn())
    return <MyConditions person={me} canEdit={canManage} onBack={props.onBack} />
  const THIS_YEAR = nowDate().getFullYear()
  async function save() {
    if (nameGuide.blocked()) return
    const want = { display_name: name.trim(), birth_year: year || null, sex: sex || null }
    await app.store.write('person', { id: me!.id, ...want, ...(self ? {} : { phone: telOnly(phone) || null }) })
    app.bump()
    // D-115: 서버가 거절하면(폰이 서버 값으로 되돌림) '고쳤어요' 대신 거절 안내
    await app.store.sync().catch(() => false)
    const now = (await app.store.select('person', { id: me!.id }))[0]
    const kept =
      !now ||
      (String(now.display_name ?? '') === want.display_name &&
        Number(now.birth_year ?? 0) === Number(want.birth_year ?? 0) &&
        String(now.sex ?? '') === String(want.sex ?? ''))
    app.bump()
    setSaved(kept ? '고쳤어요' : '바꾸지 못했어요 · 같이 기록하는 가족만 고칠 수 있어요')
  }
  const latest = new Map<string, (typeof consents)[number]>()
  for (const c of consents) if (!latest.has(String(c.kind))) latest.set(String(c.kind), c)
  // D-1226-01: 가입 없이 혼자 쓴 폰은 동의한 적이 없다 — '거둠 · 다시 동의'가 아니라 '동의 안 함 · 동의하기'
  const agreedOnce = (kind: unknown) => everAgreed(consents, String(kind))
  // D-029: 전화번호가 들어가기 전 문구에 동의했으면, 새 문구에 다시 동의하기 전까지 번호를 새로 적지 않는다
  const sens = latest.get('sensitive')
  const oldText = !!sens?.granted && !phoneTextOk(sens.text_version)
  const self = subjectId === app.me
  const subjectName = String(me.display_name ?? '')
  const who = self ? '내' : `${subjectName}의`
  // 스스로 폰을 쓰는 어른은 본인만 지운다(아이·폰 없는 사람은 같이 기록하는 가족도)
  const canErase = self || (canManage && me.phone_kind !== 'own')
  async function answer() {
    if (!ask || !app.me) return
    await app.people.consent(me!.id, app.me, [ask.kind], ask.granted)
    await app.store.sync().catch(() => false)
    app.bump()
    setAsk(null)
  }
  // R-1220-14: 동의 줄이 하나도 없는 사람(처음에 안 받음)도 여기서 동의한다. 14세 이하는 법정대리인 확인이 있어 뺌
  const canAgreeFirst = canManage && !(Number(me.birth_year) && THIS_YEAR - Number(me.birth_year) <= 14)
  async function agreeFirst() {
    if (!app.me) return
    await app.people.consent(me!.id, app.me, [...SHARE_KINDS], true)
    await app.store.sync().catch(() => false)
    app.bump()
    setAgree(false)
  }
  // 나누기 동의를 한 번도 한 적 없는 사람: 가입 화면(OP5a · AC1)과 같은 동의 한 줄 + 버튼 하나(희성님 12/26 12:50)
  // D-0102-06: 보호자 본인은 자기 건강 기록이 없어 나누기 동의를 받지 않는다(여기서 동의하면 서버가 환자로 본다)
  const noShare = self && app.guardianPhone && !agreedOnce('share')
  const firstTime = canAgreeFirst && !noShare && !SHARE_KINDS.some((k) => agreedOnce(k))
  // 일부만 동의한 사람은 줄이 없는 동의도 '동의 안 함'으로 보여 준다(어느 것이 빠졌는지 알고 여기서 동의하게)
  const some = SHARE_KINDS.some((k) => agreedOnce(k))
  const listed = KIND_ORDER.flatMap((kind): Row[] => {
    const share = SHARE_KINDS.some((k) => k === kind)
    if (firstTime && share) return []
    const row = latest.get(kind)
    if (row) return [row]
    return share && some && canManage && !noShare ? [{ id: kind, kind, granted: false }] : []
  })
  // 서버가 새 기록을 받지 않는 까닭(sync.consent_ok와 같게): 거둔 줄이 있거나 가족 · 건강 정보 동의가 없음. 국외 이전 줄이 아예 없는 옛 가입자는 막지 않는다
  const held = listed.filter((c) => !c.granted && (c.at || c.kind !== 'overseas'))
  async function eraseNow() {
    setBusy(true)
    setFail('')
    try {
      const after = await app.people.erase(me!.id)
      setDone(`지웠어요. ${monthDay(localDay(after))}에 서버에서도 완전히 지워져요`)
      if (app.person === me!.id) app.setPerson(app.me!)
      app.bump()
      setErasing(false)
    } catch (e) {
      setFail(failText(e))
    } finally {
      setBusy(false)
    }
  }
  const basic = !props.focus
  // 병은 환자 것 — 보호자 본인에게는 없음(챙기는 사람 정보에서)
  const hasCond = !(self && app.guardianPhone)
  const showFace = !!props.face && self && faceLinks.length > 0
  const go = (focus: InfoFocus) => tryLeave(() => props.openPart!(me.id, focus))
  return (
    <Screen
      id={part?.id ?? 'X7'}
      title={part?.title ?? (self ? '기본 정보' : `${subjectName} 정보`)}
      onBack={() => tryLeave(props.onBack)}
      footer={
        basic ? (
          <>
            {nameGuide.note}
            <button className="btn primary l answer" {...nameGuide.button} disabled={!canWrite} onClick={save}>
              고친 대로 저장
            </button>
          </>
        ) : undefined
      }
    >
      {guard}
      {basic && (
        <>
          <p className="section">부르는 이름 · 태어난 해</p>
          {/* D-115: 보기만 가족은 칸을 모두 끄고 까닭(D-072 · D-076과 같게) */}
          {denied && (
            <p className="notice" data-testid="X7-readonly">
              보기만이라 바꿀 수 없어요
            </p>
          )}
          {/* 와이어프레임 B4 v4.26 X7-A(희성님 12/20): 한 장에서 바로 고치기 — 이름표가 칸 안 위쪽 · 바꾼 칸은 노랑 · 아래 고정 저장 */}
          <fieldset className="info-form" disabled={!canWrite}>
            <label className={nameChg ? 'field in-label changed' : 'field in-label'}>
              <span className="cap">부르는 이름</span>
              <span className="row">
                <input
                  id="X7-name"
                  aria-label="부르는 이름"
                  value={name}
                  maxLength={20}
                  onChange={(e) => setName(e.target.value)}
                />
                {PEN}
              </span>
            </label>
            {/* 명세 v4.24 X7: 태어난 해 → 연도 고르기 창(공통 시각창 방식) */}
            <button
              type="button"
              className={yearChg ? 'field in-label year-field changed' : 'field in-label year-field'}
              data-testid="X7-year"
              aria-label="태어난 해"
              onClick={() => setPickYear(true)}
            >
              <span className="cap">태어난 해</span>
              <span className="row">
                <span className="val grow">{year ? `${year}년 · ${THIS_YEAR - year}세` : '태어난 해 고르기'}</span>
                <span className="pf-act">고르기</span>
              </span>
            </button>
            <p className="sub">성별</p>
            {/* 성별은 꼭 고름(희성님 12/19): '말하지 않을래요' 없음 · 다시 눌러도 안 풀림, OP2와 같게 */}
            <Chips
              className="sex-chips"
              options={SEX_OPTIONS.filter((x) => x.value !== 'none')}
              value={sex}
              onChange={setSex}
            />
            {!self && oldText && (
              <p className="notice" id="consent-renew">
                동의 문구가 바뀌었어요(전화번호를 적은 경우 암호화해 보관). &lsquo;동의 다시 보기&rsquo;에서 새 문구를
                읽고 다시 동의하면 번호를 고칠 수 있어요
              </p>
            )}
            {!self && (
              <TelField
                label="이 사람 전화번호"
                cap="전화번호 (적고 싶을 때만)"
                value={phone}
                onChange={setPhone}
                disabled={oldText}
                changed={phoneChg}
              />
            )}
            {changedCount > 0 && (
              <p className="field-hint changed-hint">노란 칸 = 바꾼 칸이에요. 아래 저장을 누르면 반영돼요</p>
            )}
            {saved && <p className="notice">{saved}</p>}
            <p className="sub">
              <LineIcon name="lock" />
              {self ? '실명은 받지 않아요' : '실명은 받지 않아요 · 전화번호는 잠금 화면에 안 나와요'}
            </p>
          </fieldset>
        </>
      )}
      {/* 프로필을 거치지 않은 길: 항목 줄에서 각 화면으로(명세 v4.56) */}
      {basic && props.openPart && (
        <>
          <p className="section">다른 항목</p>
          <div className="group">
            {hasCond && <Choice chev color="pencil" title="병 이름" testid="cond" onClick={() => go('cond')} />}
            {showFace && (
              <Choice
                chev
                color="family"
                title="내 캐릭터"
                sub={`가족 대화에서 내 말 옆에 보여요 · ${faceLabel(myFace(allLinks, app.me))}`}
                testid="face"
                onClick={() => tryLeave(props.face!)}
              />
            )}
            {/* FR-SHR-011: 급할 때 걸 번호 — 가족 3명(이 폰에만) · 병원 번호는 X7a에서 */}
            {props.phones && (
              <Choice
                chev
                color="family"
                title="급할 때 걸 번호"
                sub="가족 3명까지 · 병원"
                testid="phones"
                onClick={() => tryLeave(props.phones!)}
              />
            )}
            <Choice chev color="pencil" title="동의 다시 보기" testid="consent" onClick={() => go('consent')} />
            <Choice chev color="pencil" title="내 기록 내보내기" testid="export" onClick={() => go('export')} />
            {canErase && (
              <Choice
                chev
                color="pencil"
                title={self ? '앱/프로필 초기화' : '기록 모두 지우기'}
                testid="erase"
                onClick={() => go('erase')}
              />
            )}
          </div>
        </>
      )}
      {props.focus === 'cond' && <Conditions person={me} canEdit={canManage} />}
      {props.focus === 'consent' && (
        <>
          {noShare && <p className="sub pad">건강 정보 동의는 환자가 해요. 보호자는 하지 않아도 돼요</p>}
          {firstTime && (
            <div className="account-sheet first-agree">
              <AgreeBox
                id="X7-agree-box"
                testid="agree"
                title="건강 정보 수집 · 서버 보관 동의"
                on={agree}
                onToggle={() => setAgree((v) => !v)}
              >
                <p>{SENSITIVE.lead}</p>
                <ConsentTable rows={SENSITIVE.rows} />
                <p>{SENSITIVE.note}</p>
                <p>{OVERSEAS.lead}</p>
                <ConsentTable rows={OVERSEAS.rows} />
              </AgreeBox>
              <p className="why once">
                <LineIcon name="lock" />
                동의하면 이 폰에 적은 기록도 서버에 올라가요
              </p>
              <Next
                label="동의하기"
                rawTestid="X7-agree"
                disabled={!agree}
                why={agree ? undefined : '위 동의를 눌러 주세요'}
                focus="X7-agree-box"
                onClick={agreeFirst}
              />
            </div>
          )}
          <div className="group" hidden={(firstTime || noShare) && !listed.length}>
            {latest.size === 0 && !firstTime && <p className="sub pad">받은 동의가 없어요(이 폰에서만 쓰는 중)</p>}
            {listed.map((c) => (
              <Fragment key={c.id}>
                {/* 윗줄 이름 + '문구 ›' · 상태 줄 · 같은 너비 버튼(12/27 D-1226-42: 옆으로 놓으면 이름이 세로로 눌림) */}
                <div className="place-row consent-row">
                  <div className="consent-head">
                    <strong>{KIND[String(c.kind)] ?? String(c.kind)}</strong>
                    {KIND_TEXT[String(c.kind)] && (
                      <button className="btn text" onClick={() => setRead(read === c.kind ? null : String(c.kind))}>
                        {read === c.kind ? '접기' : '문구 ›'}
                      </button>
                    )}
                  </div>
                  <small className="sub">
                    {c.granted ? '동의함' : agreedOnce(c.kind) ? '동의 취소함' : '동의 안 함'}
                    {agreedOnce(c.kind) &&
                      [
                        '',
                        monthDay(localDay(c.at)),
                        // 보호자 폰의 persons에는 나(보호자)가 없다
                        nameOf(app.persons, String(c.given_by)) || nameOf(app.everybody, String(c.given_by)),
                      ]
                        .filter((t, i) => !i || t)
                        .join(' · ')}
                    {!!c.granted && String(c.text_version) !== consentTextVersion() ? ' · 예전 문구' : ''}
                  </small>
                  <div className="consent-btns">
                    {canManage && !!c.granted && String(c.text_version) !== consentTextVersion() && (
                      <button
                        className="btn small primary"
                        onClick={() => setAsk({ kind: String(c.kind), granted: true })}
                      >
                        새 문구 동의
                      </button>
                    )}
                    {/* 가입 동의는 여기서 거두지 않고 프로필 › 계정 › 연결 끊기로(끊으면 거둔 줄이 남는다) */}
                    {canManage && c.kind !== 'account' && (
                      <button
                        className={c.granted ? 'btn small' : 'btn small primary'}
                        onClick={() => setAsk({ kind: String(c.kind), granted: !c.granted })}
                      >
                        {c.granted ? '동의 취소' : agreedOnce(c.kind) ? '다시 동의' : '동의하기'}
                      </button>
                    )}
                  </div>
                </div>
                {read && read === c.kind && KIND_TEXT[read] && (
                  <div className="consent-text">
                    <p>{KIND_TEXT[read].lead}</p>
                    <ConsentTable rows={KIND_TEXT[read].rows} />
                  </div>
                )}
              </Fragment>
            ))}
          </div>
          {held.length > 0 && (
            <p className="notice">
              {/* D-1221-04(동의문구 3장 1): 다시 동의하면 보관한 기록도 올라간다 */}
              {held.some((c) => agreedOnce(c.kind))
                ? '동의하지 않은 항목이 있어 새 기록이 서버로 가지 않아요 · 동의하면 그동안 이 폰에 적은 기록도 서버에 올라가 같이 보는 가족도 봐요'
                : '동의하지 않아 새 기록이 서버로 가지 않아요 · 동의하면 이 폰에 적은 기록도 서버에 올라가 같이 보는 가족도 봐요'}
            </p>
          )}
        </>
      )}
      {props.focus === 'export' && subjectId && <ExportRecords person={subjectId} />}
      {props.focus === 'erase' && canErase && !self && (
        <>
          <div className="card">
            <p className="sub">
              {who} 약·몸 기록과 대화가 모두 지워지고, 같이 보던 가족도 더는 볼 수 없어요. 30일이 지나면 서버에서도
              완전히 지워져 되살릴 수 없어요
            </p>
            <button className="btn answer" onClick={() => setErasing(true)}>
              {who} 기록 모두 지우기
            </button>
          </div>
        </>
      )}
      {done && <p className="notice">{done}</p>}
      {ask && (
        <Sheet
          title={ask.granted ? (agreedOnce(ask.kind) ? '다시 동의할까요?' : '동의할까요?') : '동의를 취소할까요?'}
          onClose={() => setAsk(null)}
        >
          <p>
            <strong>{KIND[ask.kind] ?? ask.kind}</strong>
          </p>
          {ask.granted && KIND_TEXT[ask.kind] && (
            <div className="consent-text">
              <p className="sub">{KIND_TEXT[ask.kind].lead}</p>
              <ConsentTable rows={KIND_TEXT[ask.kind].rows} />
            </div>
          )}
          <p className="sub">
            {ask.granted
              ? agreedOnce(ask.kind)
                ? '동의하면 기록을 다시 서버에 보관해요. 그동안 이 폰에만 있던 기록도 함께 올라가, 같이 보는 가족도 그 기록을 봐요.'
                : '동의하면 기록을 서버에 보관해요. 이 폰에만 있던 기록도 함께 올라가, 같이 보는 가족도 그 기록을 봐요.'
              : '동의를 취소하면 새로 적는 기록은 서버로 가지 않아 가족이 볼 수 없고, 보호자 알림도 멈춰요. 이미 보낸 기록은 남아요 — 지우려면 ' +
                (self ? '더보기 › 프로필 › 앱/프로필 초기화' : '"기록 모두 지우기"') +
                '에서 지워 주세요.'}
          </p>
          <button className="btn primary" onClick={answer}>
            {ask.granted ? '동의해요' : '취소할게요'}
          </button>
          <button className="btn text" onClick={() => setAsk(null)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
      {erasing && (
        <Sheet title="기록을 모두 지울까요?" onClose={() => setErasing(false)}>
          <p className="sub">
            지우면 바로 가족 폰에서 보이지 않아요. 30일 뒤(
            {monthDay(addDays(todayIso(), 30))})에는 서버에서도 완전히 지워져 누구도 되살릴 수 없어요.
          </p>
          <button
            id="erase-sure"
            className="row agree-item"
            style={{ width: '100%' }}
            onClick={() => setSure((v) => !v)}
          >
            <span className={sure ? 'check on' : 'check'} aria-hidden>
              ✓
            </span>
            <span className="grow" style={{ textAlign: 'left' }}>
              되살릴 수 없다는 것을 알아요
            </span>
          </button>
          {fail && <FailNote text={fail} />}
          <Next
            label={busy ? '지우는 중…' : '모두 지우기'}
            rawTestid="erase-now"
            disabled={!sure || busy}
            why={sure ? undefined : '위 확인을 눌러 주세요'}
            focus="erase-sure"
            onClick={eraseNow}
          />
          <button className="btn text" onClick={() => setErasing(false)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
      {pickYear && (
        <YearSheet
          value={year || THIS_YEAR - 40}
          max={THIS_YEAR}
          onClose={() => setPickYear(false)}
          onPick={(y) => {
            setYear(y)
            setPickYear(false)
          }}
        />
      )}
    </Screen>
  )
}

/**
 * X7L 연결 관리(명세 v4.24 · 와이어프레임 B4 v4.19, 전 X3 가족을 합침 — X3의 동작을 그대로 가짐):
 * 이 사람을 같이 보는 가족(보호자)과 대신 적기 · 알림 받기(설계 v4.0 2장),
 * + 가족 초대 · 대신 적기 바꾸기 · 빼기 · 그만 보기(1.5). 대신 적기는 환자 본인이(아이 폰 · 가상 환자면 대신 적기 켠 보호자),
 * 알림 받기 · 방식은 보호자 본인이 GM8에서 바꾼다
 */
export function FamilyList(props: {
  onBack: () => void
  /** 환자 연결(X7P, 보호자 폰). 없으면 가족(보호자) 연결(X7L) — 희성님 1/1 15:37 둘로 나눔 */
  patient?: boolean
  invite: () => void
  /** v4.152 아직 연결되지 않은 환자 본인 폰 연결(F2p) */
  connect?: () => void
  join?: () => void
  /** 명세 v4.21 X3 '새 폰 연결해 주기'(정의 v4.2 M2): 고른 가족의 새 폰 번호 화면 */
  move?: (person: string, who: string) => void
  /** 보호자 폰 환자 줄 → 그 사람 정보(X7, 가상 환자 이름 바꾸기) */
  info?: (who: string) => void
}) {
  const app = useApp()
  const links = useRows('care_link', app.person ? { person_id: app.person } : null)
  const mine = useRows('care_link', app.me ? { guardian_id: app.me } : null)
  const canManage = useCanManage()
  const others = links.filter((l) => l.guardian_id !== app.person)
  const subject = app.persons.find((p) => p.id === app.person)
  const canWriteSwitch = canSetWrite(subject, app.me, links)
  const prefs = useRows('alert_pref', app.person ? { person_id: app.person } : null)
  const levelOf = (guardian: unknown) =>
    LEVEL_LABEL[alertLevel(prefs.filter((p) => p.receiver_id === guardian && !p.deleted_at))]
  const managers = links.filter((l) => l.permission === 'manage').length
  // D-099: 내가 그 사람의 마지막 같이 기록 가족이면 '그만 보기'를 끄고 까닭을 한 줄(서버 FAM0007과 같은 기준)
  const allLinks = useRows('care_link', mine.length ? {} : null).filter((l) => !l.deleted_at)
  const soleMe = (person: unknown) =>
    allLinks.some((l) => l.person_id === person && l.guardian_id === app.me && l.permission === 'manage') &&
    !allLinks.some((l) => l.person_id === person && l.guardian_id !== app.me && l.permission === 'manage')
  const soleNames = [...new Set(mine.map((l) => String(l.person_id)))].filter((p) => p !== app.me && soleMe(p))
  // 고를 일: 권한 바꾸기 · 빼기 · (내가 챙기는 사람) 그만 보기
  const [ask, setAsk] = useState<{ kind: 'perm' | 'remove' | 'leave'; person: string; guardian: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  const writerName = useWriterName(app.person)
  const name = (id: unknown) => writerName(String(id)) // D-050: 다른 보호자도 부르는 말로

  function open(kind: 'perm' | 'remove' | 'leave', person: string, guardian: string) {
    setFail('')
    setAsk({ kind, person, guardian })
  }
  async function run() {
    if (!ask) return
    setBusy(true)
    setFail('')
    try {
      if (ask.kind === 'perm') {
        const link = links.find((l) => l.guardian_id === ask.guardian)
        await app.people.setPermission(ask.person, ask.guardian, link?.permission === 'manage' ? 'view' : 'manage')
      } else {
        await app.people.removeGuardian(ask.person, ask.guardian)
        if (ask.kind === 'leave' && app.person === ask.person) app.setPerson(app.me!)
      }
      app.bump()
      setAsk(null)
    } catch (e) {
      setFail(failText(e))
    } finally {
      setBusy(false)
    }
  }

  // D-073: 가족 화면을 열 때 한 번 받기(새 보호자 · 권한 바뀜이 바로 보이게)
  useEffect(() => {
    void app.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [phone, setPhone] = useState<PhoneInfo | null>(null)
  useEffect(() => {
    setPhone(null)
    if (!app.person || app.person === app.me) return
    let live = true
    app.people
      .phoneInfo(app.person)
      .then((p) => live && setPhone(p))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.people, app.person, app.me])
  // M2 '새 폰 연결해 주기': 이 폰과 바로 이어진 가족 중 폰이 있는 사람 — 환자 폰이면 보호자들,
  // 보호자 폰이면 챙기는 환자(본인 폰 · 아이 폰, 폰 없는 가상 환자는 빼고). 서버도 이어진 쌍만 받는다
  const writes = mine.some((l) => l.person_id === app.person && !l.deleted_at && l.permission === 'manage')
  // v4.152: 환자 폰이 아직 연결되지 않았으면 같은 자리에 '○○ 폰 연결하기', 연결되면 '새 폰 연결해 주기'
  const connect = app.person !== app.me && writes && phone?.linked === false ? props.connect : undefined
  const canInvite = useCanInvite()
  const moveTargets: { id: string; who: string }[] =
    app.person === app.me
      ? others.map((l) => ({
          id: String(l.guardian_id),
          who: String(l.guardian_name ?? '') ? guardianLabel(l, app.everybody) : name(l.guardian_id),
        }))
      : subject &&
          subject.phone_kind !== 'none' &&
          // 환자의 새 폰은 '대신 적기'가 켜진 보호자만 연결해 준다(명세 v4.116)
          writes
        ? [{ id: String(app.person), who: nameOf(app.persons, app.person) }]
        : []
  const [pickMove, setPickMove] = useState(false)
  const askLink = ask && links.find((l) => l.guardian_id === ask.guardian)
  const toView = askLink?.permission === 'manage'
  const cared = mine.filter((l) => l.person_id !== app.me && !l.deleted_at)
  const selfView = app.person === app.me
  // IDN-4: 내가 보낸 Google 주소 초대(수락 기다리는 중 · 확인할 것) + 초대 앞의 가입(AC1)
  const { box, reload } = useInbox()
  const sent = box.sent.filter(
    (x) => x.person_id === app.person && (x.role === 'patient_phone') === Boolean(props.patient),
  )
  const [ackOf, setAckOf] = useState<Sent | null>(null)
  const [inviteFail, setInviteFail] = useState('')
  /** 새 링크를 만들어 공유 창으로. 앞에 보낸 링크는 못 쓴다 */
  async function sendAgain(x: Sent) {
    setInviteFail('')
    try {
      const { link_token } = await app.invites.renewLink(x.invite_id)
      const childPhone = x.role === 'patient_phone' && subject?.phone_kind === 'child'
      setInviteFail(await sendInviteLink(link_token, inviteText(x.person_name, childPhone)))
    } catch (e) {
      setInviteFail(e instanceof InviteError ? e.message : failMessage(e))
    }
    reload()
  }
  const [joinFirst, setJoinFirst] = useState(false)
  const acct = useAccountStatus()
  // 아이 폰만 이을 사람은 가입이 필요 없다 → F2에서 가족을 부를 때 묻는다
  const needJoin =
    setting('family_requires_account') === 1 &&
    acct.can &&
    acct.status?.linked === false &&
    subject?.phone_kind !== 'child'
  const label = (l: Row) => (String(l.guardian_name ?? '') ? guardianLabel(l, app.everybody) : name(l.guardian_id))
  const patient = nameOf(app.persons, app.person)
  // v4.152(희성님 1/1 14:53): 끊기는 줄마다 두지 않고 메뉴 하나씩 — 가족 연결 끊기 · 환자 연결 끊기
  const cuttable = canManage ? others.filter((l) => l.guardian_id !== app.me) : []
  const [pickCut, setPickCut] = useState<'remove' | 'leave' | null>(null)
  const startCut = (kind: 'remove' | 'leave') => {
    const list = kind === 'remove' ? cuttable : cared
    if (list.length > 1) setPickCut(kind)
    else open(kind, String(list[0].person_id), String(list[0].guardian_id))
  }
  /** 글 + 오른쪽 버튼 한 줄 */
  const line = (o: {
    title: string
    sub: string
    act: string
    testid: string
    onClick: () => void
    off?: boolean
    why?: string
  }) => (
    <div className="row place-row" data-testid={o.testid}>
      <span className="grow">
        <strong>{o.title}</strong>
        <br />
        <small className="sub">{o.sub}</small>
      </span>
      <button
        className="btn text"
        data-testid={`${o.testid}-go`}
        disabled={o.off}
        aria-describedby={o.off ? o.why : undefined}
        onClick={o.onClick}
      >
        {o.act}
      </button>
    </div>
  )
  // 명세 v4.21 X3 · B4 v4.17: 이전 폰이 없는 가족의 새 폰이 O03a에서 넣을 번호(10분 · 한 번)
  const moveLine =
    props.move &&
    !connect &&
    moveTargets.length > 0 &&
    line({
      title: `${selfView ? '가족이' : josa(patient, '가')} 폰을 바꿨나요?`,
      sub: '새 폰에 넣을 번호를 만들어요',
      act: '번호 만들기',
      testid: 'X7L-move',
      onClick: () =>
        moveTargets.length === 1 ? props.move!(moveTargets[0].id, moveTargets[0].who) : setPickMove(true),
    })
  /** 챙기는 사람 이름 아래 한 줄: 지금 보는 사람은 폰 연결, 다른 사람은 대신 적기 */
  const caredSub = (l: Row) =>
    l.person_id !== app.person
      ? writeLabel(l.permission)
      : !phone
        ? ''
        : !phone.linked
          ? '폰이 아직 연결되지 않았어요'
          : phone.lastSeenAt && subject?.phone_kind === 'child'
            ? `폰 연결됨 · 마지막으로 본 때 ${monthDay(localDay(phone.lastSeenAt))} ${hhmm(phone.lastSeenAt)}`
            : '폰 연결됨'
  return (
    <Screen
      id={props.patient ? 'X7P' : 'X7L'}
      title={props.patient ? '환자 연결' : '가족(보호자) 연결'}
      onBack={props.onBack}
      footer={
        <>
          {props.patient && connect && (
            <button className="btn primary" data-testid="X7L-connect" onClick={connect}>
              ＋ 환자 초대하기
            </button>
          )}
          {!props.patient && canInvite && (
            <button
              className="btn primary"
              data-testid="X7L-invite"
              onClick={needJoin ? () => setJoinFirst(true) : props.invite}
            >
              ＋ 가족(보호자) {others.length > 0 ? '추가로 ' : ''}초대하기
            </button>
          )}
          {!props.patient && canInvite === false && (
            <p className="foot-note" data-testid="X7L-patient-invites">
              가족(보호자) 초대는 {patient} 폰에서 해요
            </p>
          )}
          {/* 명세 v4.53: 보기만 하고 나가는 길(희성님 12/26 05:02) */}
          <button className="link" data-testid="X7L-close" onClick={props.onBack}>
            닫기
          </button>
        </>
      }
    >
      {props.patient && cared.length === 0 && <p className="sub">연결된 환자가 없어요</p>}
      {props.patient && cared.length > 0 && (
        <>
          <p className="section">환자</p>
          <div className="group">
            {cared.map((l) => {
              const p = app.persons.find((x) => x.id === l.person_id)
              const n = nameOf(app.persons, String(l.person_id))
              const none = p?.phone_kind === 'none'
              return (
                <Fragment key={l.id}>
                  <div className="row place-row" data-testid="X7L-cared">
                    <CaredFace person={String(l.person_id)} />
                    <span className="grow">
                      <strong>{n}</strong>
                      <br />
                      <small className="sub">{caredSub(l)}</small>
                    </span>
                  </div>
                  {props.info &&
                    // 명세 v4.24 X7L: 보호자 폰은 챙기는 사람 정보 — 가상 환자(폰 없음)는 이름 바꾸기
                    line({
                      title: none ? `${n} 이름 바꾸기` : `${n} 정보`,
                      sub: none
                        ? '부르는 이름 · 태어난 해 · 병 · 기록 내보내기'
                        : '병 이름 · 태어난 해 · 기록 내보내기',
                      act: none ? '바꾸기' : '보기',
                      testid: `info-${String(l.person_id)}`,
                      onClick: () => props.info!(String(l.person_id)),
                    })}
                </Fragment>
              )
            })}
            {!selfView && moveLine}
            {line({
              title: '환자 연결 끊기',
              sub: '이 폰에서 더 보지 않아요',
              act: '끊기',
              testid: 'X7L-leave',
              onClick: () => startCut('leave'),
              off: cared.every((l) => soleMe(l.person_id)),
              why: 'sole-me',
            })}
          </div>
        </>
      )}
      {props.patient && soleNames.length > 0 && (
        <p className="sub" id="sole-me">
          {josa(soleNames.map((p) => nameOf(app.persons, p)).join(' · '), '를')} 혼자 챙기고 있어서 연결을 끊을 수
          없어요. 다른 가족(보호자)를 초대해 &lsquo;대신 적기&rsquo;를 켜면 끊을 수 있어요. 더 챙기지 않을 거면 그 사람
          정보 › 기록 모두 지우기로 정리해요
        </p>
      )}
      {!props.patient && (
        <>
          <p className="section">가족(보호자)</p>
          <div className="group">
            {others.length === 0 && <p className="sub pad">아직 연결된 가족(보호자)가 없어요</p>}
            {others.map((l) => (
              <div key={l.id} className="row place-row" data-testid="X7L-family">
                {/* B4 v4.69: 그 가족이 올린 사진, 없으면 이름 첫 글자 */}
                <PersonFace
                  person={String(l.guardian_id)}
                  name={String(l.guardian_name ?? '') || name(l.guardian_id)}
                  size="row"
                />
                <span className="grow">
                  <strong>
                    {/* 설계 v4.1 R-03: '엄마(서연)' */}
                    {label(l)}
                    {l.guardian_id === app.me ? ' · 나' : ''}
                  </strong>
                  <br />
                  <small className="sub">
                    {writeLabel(l.permission)}
                    <br />
                    알림: {levelOf(l.guardian_id)}
                    {l.guardian_id === app.me ? ` · ${STYLE_LABEL[cachedStyle(String(app.person))]}` : ''}
                  </small>
                </span>
                {canWriteSwitch && (
                  // I-008 마지막 대신 적기 가족은 끌 수 없음 — 버튼을 끄고 까닭을 한 줄
                  <button
                    className="btn text"
                    disabled={l.permission === 'manage' && managers <= 1}
                    aria-describedby={l.permission === 'manage' && managers <= 1 ? 'last-manager' : undefined}
                    onClick={() => open('perm', app.person!, String(l.guardian_id))}
                  >
                    대신 적기 {l.permission === 'manage' ? '끄기' : '켜기'}
                  </button>
                )}
              </div>
            ))}
            {selfView && moveLine}
            {cuttable.length > 0 &&
              line({
                title: '가족(보호자) 연결 끊기',
                sub: '그 가족(보호자) 폰에서 기록이 안 보여요',
                act: '끊기',
                testid: 'X7L-cut',
                onClick: () => startCut('remove'),
              })}
          </div>
        </>
      )}
      {!props.patient && canWriteSwitch && managers <= 1 && others.some((l) => l.permission === 'manage') && (
        <p className="sub" id="last-manager">
          대신 적는 가족(보호자)가 한 명이라 &lsquo;대신 적기&rsquo;를 끌 수 없어요. 다른 가족(보호자)의 대신 적기를
          먼저 켜 주세요
        </p>
      )}
      {sent.length > 0 && (
        <>
          <p className="section">보낸 초대</p>
          <div className="group">
            {sent.map((x) => (
              <div key={x.invite_id} className="row place-row sent-row" data-testid="X7L-sent">
                <span className="grow">
                  <strong>{sentName(x)}</strong>
                  <br />
                  <small className="sub">
                    {x.state === 'confirm'
                      ? '초대를 수락했어요 · 확인하면 연결돼요'
                      : `수락 기다리는 중 · ${monthDay(localDay(x.expires_at))}까지`}
                  </small>
                </span>
                {x.state === 'confirm' ? (
                  <button className="btn text" data-testid="X7L-ack" onClick={() => setAckOf(x)}>
                    확인하기
                  </button>
                ) : (
                  <>
                    {x.via === 'link' && (
                      <button className="btn text" data-testid="X7L-again" onClick={() => void sendAgain(x)}>
                        다시 보내기
                      </button>
                    )}
                    <button
                      className="btn text"
                      data-testid="X7L-cancel"
                      onClick={() => {
                        setInviteFail('')
                        app.invites.address
                          .cancel(x.invite_id, true)
                          .catch((e) => setInviteFail(e instanceof InviteError ? '' : failMessage(e)))
                          .finally(reload)
                      }}
                    >
                      취소
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          {inviteFail && (
            <p className="notice" role="alert">
              {inviteFail}
            </p>
          )}
        </>
      )}
      {ackOf && (
        <AckSheet
          sent={ackOf}
          onClose={() => setAckOf(null)}
          onDone={(r) => {
            setAckOf(null)
            reload()
            if (r) void settle(app, r.me, r.person_id)
          }}
        />
      )}
      {joinFirst && (
        <AccountSheet
          why="family"
          onClose={() => setJoinFirst(false)}
          onJoined={props.invite}
          onSwitched={props.onBack}
        />
      )}
      {pickCut && (
        <Sheet
          title={pickCut === 'remove' ? '누구와 연결을 끊을까요?' : '어느 환자와 연결을 끊을까요?'}
          onClose={() => setPickCut(null)}
        >
          {(pickCut === 'remove' ? cuttable : cared).map((l) => (
            <button
              key={l.id}
              className="btn"
              disabled={pickCut === 'leave' && soleMe(l.person_id)}
              onClick={() => {
                setPickCut(null)
                open(pickCut, String(l.person_id), String(l.guardian_id))
              }}
            >
              {pickCut === 'remove' ? label(l) : nameOf(app.persons, String(l.person_id))}
            </button>
          ))}
          <button className="btn text" onClick={() => setPickCut(null)}>
            닫기
          </button>
        </Sheet>
      )}
      {pickMove && props.move && (
        <Sheet title="누구의 새 폰인가요?" onClose={() => setPickMove(false)}>
          {moveTargets.map((t) => (
            <button
              key={t.id}
              className="btn"
              onClick={() => {
                setPickMove(false)
                props.move!(t.id, t.who)
              }}
            >
              {t.who}
            </button>
          ))}
        </Sheet>
      )}
      {props.join && cared.length === 0 && (props.patient || others.length === 0) && (
        // D-100: 가입된 폰도 가족이 보낸 초대(6자리 코드)를 받아 새 사람과 이어진다. 이미 이어진 폰에는 안 보임(v4.152)
        <button className="btn text" data-testid="X7L-join" onClick={props.join}>
          받은 초대 코드 넣기 ›
        </button>
      )}
      {ask && (
        <Sheet
          title={
            ask.kind === 'perm'
              ? `${name(ask.guardian)} 대신 적기를 ${toView ? '끌' : '켤'}까요?`
              : ask.kind === 'leave'
                ? `${josa(nameOf(app.persons, ask.person), '와')} 연결을 끊을까요?`
                : `${josa(askLink ? label(askLink) : name(ask.guardian), '와')} 연결을 끊을까요?`
          }
          onClose={() => setAsk(null)}
        >
          <p className="sub">
            {ask.kind === 'perm'
              ? toView
                ? '끄면 기록을 볼 수는 있지만 대신 적거나 약을 고칠 수 없어요.'
                : '켜면 대신 답하고 약 · 아픈 곳 · 일정도 고칠 수 있어요. 카드에 누가 대신 적었는지 남아요.'
              : ask.kind === 'leave'
                ? '끊으면 이 폰에서 그 사람의 기록이 지워지고 알림도 오지 않아요. 다시 보려면 새 초대를 받아요.'
                : '끊으면 그 가족(보호자) 폰에서 이 기록이 지워지고 알림도 가지 않아요. 다시 같이 보려면 새로 초대해요.'}
          </p>
          {ask.kind !== 'leave' && toView && managers <= 1 && (
            <p className="notice">
              대신 적는 가족(보호자)가 이 한 명뿐이에요. 다른 가족(보호자)의 대신 적기를 먼저 켜 주세요
            </p>
          )}
          {fail && <FailNote text={fail} />}
          <button className="btn primary" disabled={busy} onClick={run}>
            {busy ? '바꾸는 중…' : ask.kind === 'perm' ? (toView ? '대신 적기 끄기' : '대신 적기 켜기') : '연결 끊기'}
          </button>
          <button className="btn text" onClick={() => setAsk(null)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

type Cond = { name: string; year: number | null }

function parseConds(raw: unknown): Cond[] {
  try {
    const v = JSON.parse(String(raw ?? '[]')) as Cond[]
    return Array.isArray(v) ? v.filter((c) => c && typeof c.name === 'string') : []
  } catch {
    return []
  }
}

/** 새 병 고르기를 켜기 전의 X7h(켠 뒤에는 community/MyConditions). OP7·OP8 병 이름 · 처음 진단받은 해(서버에 암호화해 저장, 12/5 팀장). 진료 한 장에 함께 적힌다 */
function Conditions(props: { person: Row; canEdit: boolean }) {
  const app = useApp()
  const list = parseConds(props.person.conditions)
  const [name, setName] = useState('')
  const [year, setYear] = useState<number | ''>('')
  const THIS_YEAR = nowDate().getFullYear()
  const addGuide = useGuide(
    !name.trim() || (year !== '' && year < 1900),
    !name.trim() ? '병 이름을 적어 주세요' : '진단받은 해를 네 자리로 적어 주세요',
    !name.trim() ? 'cond-name' : 'cond-year',
    true,
  )
  async function save(next: Cond[]) {
    await app.store.write('person', { id: props.person.id, conditions: JSON.stringify(next) })
    app.bump()
  }
  return (
    <>
      <p className="section">병 이름 · 처음 진단받은 해</p>
      <div className="group">
        {list.length === 0 && <p className="sub pad">아직 적지 않았어요. 진료 받고 나서 적어도 돼요</p>}
        {list.map((c, i) => (
          <div key={`${c.name}-${i}`} className="row place-row">
            <span className="grow">
              <strong>{c.name}</strong>
              <small className="sub" style={{ display: 'block' }}>
                {c.year ? `${c.year}년 진단 · ${Math.max(0, THIS_YEAR - c.year)}년 됐어요` : '진단받은 해 모름'}
              </small>
            </span>
            {props.canEdit && (
              <button className="btn text" onClick={() => save(list.filter((_, j) => j !== i))}>
                빼기
              </button>
            )}
          </div>
        ))}
      </div>
      {props.canEdit && (
        <div className="card">
          <input
            id="cond-name"
            className="field"
            aria-label="병 이름"
            placeholder="병원에서 들은 병 이름"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            id="cond-year"
            className="field"
            aria-label="처음 진단받은 해"
            inputMode="numeric"
            placeholder="처음 진단받은 해(모르면 비워 두세요)"
            value={year}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, '').slice(0, 4))
              setYear(n ? Math.min(n, THIS_YEAR) : '')
            }}
          />
          {addGuide.note}
          <button
            className="btn answer"
            {...addGuide.button}
            onClick={async () => {
              if (addGuide.blocked()) return
              await save([...list, { name: name.trim(), year: year === '' ? null : year }])
              setName('')
              setYear('')
            }}
          >
            병 이름 더하기
          </button>
          <p className="sub">이 정보는 암호화해 보관하고, 잠금 화면 알림에는 나오지 않아요</p>
        </div>
      )}
    </>
  )
}

// GM8(B4 v4.11): 맨 위 '알림 받기'(약을 안 먹었을 때만 · 매번 · 안 받음) · '알림 방식'(푸시 · 알람), 그 아래 켜고 끄는 줄
const ALERT_KIND: [string, string, string][] = [
  ['risk_card', '많이 아플 때 · 중요 증상', '바로'],
  ['daily_summary', '하루 요약', '저녁 {evening}시, 숫자만'],
  ['visit', '진료 전날 · 다녀온 뒤', '대화방에서 알려요'],
  ['end_soon', '약 끝나기 전', '{end_days}일 전 · 하루 전'],
]

/**
 * GM8 알림 · 사람별(와이어프레임 B4 v4.5): 사람 탭 아래, 그 사람에 대해 내 폰으로 받을 알림.
 * 본인(나) 탭은 내 폰 알림(X5). 보기만 가족도 자기 알림은 고친다.
 */
export function PersonAlarm(props: { onBack: () => void; lifeTime: () => void; ring?: () => void }) {
  const app = useApp()
  const top = <PersonChips />
  if (!app.person || app.person === app.me) return <AlarmSettings {...props} top={top} />
  return (
    <Screen id="GM8" title="알림" onBack={props.onBack}>
      {top}
      <PersonAlerts person={app.person} />
      <PersonPhoneAlerts person={app.person} />
      <p className="field-hint">조용한 시간과 소리는 &lsquo;내 폰 알림 방식&rsquo;에서 한 번만 정해요</p>
    </Screen>
  )
}

/**
 * GM8 아래 묶음 '그 사람 폰에 가는 알림'(D-B6-05): 약 시간 전체 화면 · 먹고 나서 몸 묻기.
 * 사람 설정(person_setting)에 두고, 그 사람 폰은 '사람 값 → 비면 그 폰 X5 값'으로 읽는다.
 * 관리 보호자만 바꾼다(보기만 가족은 보기만). 아이 폰은 F5(하늘이 폰 설정)에서 정하므로 여기엔 없다.
 */
function PersonPhoneAlerts(props: { person: string }) {
  const app = useApp()
  const canWrite = useCanWrite(props.person)
  const denied = useWriteState(props.person) === 'no'
  const ps = useRows('person_setting', { person_id: props.person })[0]
  const p = app.persons.find((x) => x.id === props.person)
  if (!p || p.phone_kind === 'child') return null
  const name = nameOf(app.persons, props.person)
  const flag = (v: unknown, dflt: boolean) => (v === undefined || v === null ? dflt : v !== false && v !== 0)
  const fullOn = flag(ps?.fullscreen_alarm, false)
  const bodyOn = flag(ps?.body_ask, true)
  const set = async (change: Record<string, unknown>) => {
    await app.store.write(
      'person_setting',
      ps ? { id: ps.id, ...change } : { id: newId(), person_id: props.person, ...change },
    )
    app.bump()
  }
  const rows: [string, string, boolean, () => void, string][] = [
    ['약 시간', '전체 화면 · 크게 읽어 주기', fullOn, () => set({ fullscreen_alarm: !fullOn }), 'GM8-full'],
    ['먹고 나서 몸 묻기', '새 약 시작 1~3일', bodyOn, () => set({ body_ask: !bodyOn }), 'GM8-body'],
  ]
  return (
    <>
      <p className="section">{name} 폰에 가는 알림</p>
      <div className="group">
        {rows.map(([title, sub, on, go, testid]) => (
          <button
            key={testid}
            className="choice with-icon"
            role="switch"
            aria-checked={on}
            data-testid={testid}
            disabled={!canWrite}
            onClick={go}
          >
            <span className="grow">
              {title}
              <small>{sub}</small>
            </span>
            <span className={on ? 'switch on' : 'switch'} aria-hidden />
          </button>
        ))}
      </div>
      {denied && <p className="field-hint">보기만 하는 가족은 바꿀 수 없어요</p>}
      {canWrite && p.phone_kind === 'none' && <p className="field-hint">{name} 폰을 이으면 그 폰에 적용돼요</p>}
    </>
  )
}

/** 이 사람에 대해 내 폰으로 받을 소식(받는 보호자 본인이 올리고 낮춤, 설계 v4.0 2.2 — 보기만 가족도) */
function PersonAlerts(props: { person: string }) {
  const fill = useFill()
  const app = useApp()
  const prefs = useRows('alert_pref', { person_id: props.person, receiver_id: app.me })
  const level = alertLevel(prefs)
  const [style, setStyle] = useState<AlertStyle>(() => cachedStyle(props.person))
  const [styleOpen, setStyleOpen] = useState(false)
  const [fail, setFail] = useState('')
  useEffect(() => {
    let live = true
    app.people
      .alertStyle(props.person)
      .then((v) => {
        if (!live || !v) return
        setStyle(v)
        cacheStyle(props.person, v)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.people, props.person])
  const set = async (row: Row, patch: Record<string, unknown>) => {
    await app.store.write('alert_pref', { id: row.id, ...patch })
    app.bump()
  }
  const pickLevel = async (v: AlertLevel) => {
    await setAlertLevel(app.store, prefs, { person: props.person, receiver: app.me! }, v, app.me)
    app.bump()
  }
  const pickStyle = async (v: AlertStyle) => {
    setFail('')
    try {
      await app.people.setAlertStyle(props.person, v)
      setStyle(v)
      cacheStyle(props.person, v)
      setStyleOpen(false)
    } catch (e) {
      setFail(failMessage(e, '바꾸지 못했어요. 다시 눌러 주세요'))
    }
  }
  const name = nameOf(app.persons, props.person)
  return (
    <>
      <p className="section">{name}에 대해 내 폰으로 받을 알림</p>
      <div className="group">
        {prefs.length === 0 && <p className="sub pad">받을 알림 설정이 아직 없어요</p>}
        {prefs.length > 0 && (
          <>
            <button
              className="choice with-icon"
              role="switch"
              aria-checked={level !== 'off'}
              data-testid="GM8-level"
              onClick={() => pickLevel(level === 'off' ? 'missed' : 'off')}
            >
              <span className="grow">
                알림 받기
                <small>
                  {level === 'every'
                    ? '약 시간마다 · 먹었을 때도'
                    : level === 'missed'
                      ? fill('약을 안 먹었을 때만 · 약 시각 {late_min}분 뒤')
                      : '안 받음 · 많이 아플 때는 아래에서'}
                </small>
              </span>
              <span className={level !== 'off' ? 'switch on' : 'switch'} aria-hidden />
            </button>
            {level !== 'off' && (
              <button
                className="choice with-icon"
                role="switch"
                aria-checked={level === 'every'}
                data-testid="GM8-every"
                onClick={() => pickLevel(level === 'every' ? 'missed' : 'every')}
              >
                <span className="grow">
                  약 시간마다 받기
                  <small>약 시간마다 · 먹었을 때도</small>
                </span>
                <span className={level === 'every' ? 'switch on' : 'switch'} aria-hidden />
              </button>
            )}
          </>
        )}
        {/* 아이폰은 받은 소식을 알람으로 울릴 수 없다(알람은 미리 걸어 둔 약 시각에만) */}
        {prefs.length > 0 && !isIosShell() && (
          <button className="choice with-icon" data-testid="GM8-style" onClick={() => setStyleOpen(true)}>
            <span className="grow">
              알림 방식
              <small>소리 알림 · 알람(화면 가득) 중 고름</small>
            </span>
            <strong>{STYLE_LABEL[style]} ›</strong>
          </button>
        )}
        {ALERT_KIND.map(([kind, title, sub]) => {
          const row = prefs.find((p) => p.kind === kind)
          if (!row) return null
          const on = Boolean(row.enabled)
          return (
            <button
              key={kind}
              className="choice with-icon"
              role="switch"
              aria-checked={on}
              onClick={() => set(row, { enabled: !on })}
            >
              <span className="grow">
                {title}
                <small>{fill(sub, { evening: setting('evening_hour') - 12 })}</small>
              </span>
              <span className={on ? 'switch on' : 'switch'} aria-hidden />
            </button>
          )
        })}
      </div>
      {styleOpen && (
        <Sheet title={`${name} 알림 방식`} onClose={() => setStyleOpen(false)}>
          <Choice on={style === 'push'} title="소리 알림" sub="알림 줄에 떠요" onClick={() => void pickStyle('push')} />
          <Choice
            on={style === 'alarm'}
            title="알람"
            sub="전체 화면 · 울림 · 앱을 새로 받으면 이렇게 울려요"
            onClick={() => void pickStyle('alarm')}
          />
          {fail && <FailNote text={fail} />}
        </Sheet>
      )}
    </>
  )
}

/** X7 내 기록 내보내기(FR-RPT-005): 이 폰 사본에서 만들어 폰 공유 창으로(앱이 서버로 보내지 않음) */
function ExportRecords(props: { person: string }) {
  const app = useApp()
  const [msg, setMsg] = useState('')
  async function run(kind: 'csv' | 'json') {
    setMsg('')
    const data = await collect(app.store, props.person)
    const day = todayIso().replace(/-/g, '')
    const text = kind === 'csv' ? toCsv(data) : toJson(data)
    const name = `dana_records_${day}.${kind}`
    // R-1220-10: 'text/…'로 보내면 카카오톡이 글 보내기로 받아 파일이 안 간다 → 표 파일 형식으로
    const mime = kind === 'csv' ? 'application/vnd.ms-excel' : 'application/json'
    try {
      const info = Capacitor.isNativePlatform() ? await DanaCore.appInfo() : null
      if (info?.share) await DanaCore.shareFile({ text, name, mime })
      else {
        const url = URL.createObjectURL(new Blob([text], { type: mime }))
        const a = document.createElement('a')
        a.href = url
        a.download = name
        a.click()
        URL.revokeObjectURL(url)
      }
      setMsg('파일을 만들었어요. 받는 곳은 직접 골라 주세요')
    } catch {
      setMsg('이 앱 판에서는 아직 내보낼 수 없어요. 앱을 새로 받으면 돼요')
    }
  }
  return (
    <>
      <div className="card">
        <p className="sub">
          약·아픈 곳·몸 기록을 파일로 만들어요. 표(CSV)는 엑셀에서, 전체(JSON)는 다른 앱으로 옮길 때 써요
        </p>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn grow" onClick={() => run('csv')}>
            표(CSV)
          </button>
          <button className="btn grow" onClick={() => run('json')}>
            전체(JSON)
          </button>
        </div>
        {msg && <p className="notice">{msg}</p>}
        <p className="sub">파일에는 건강 기록이 들어 있어요. 믿을 수 있는 곳에만 보내 주세요</p>
      </div>
    </>
  )
}

/** 전화번호 한 칸(숫자·-만, 폰 숫자 자판) */
function TelField(props: {
  label: string
  cap?: string
  value: string
  onChange: (v: string) => void
  disabled?: boolean
  changed?: boolean
}) {
  const input = (
    <input
      className={props.cap ? undefined : 'field'}
      disabled={props.disabled}
      type="tel"
      inputMode="tel"
      aria-label={props.label}
      placeholder={props.label}
      maxLength={20}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value.replace(/[^0-9-]/g, ''))}
    />
  )
  if (!props.cap) return input
  return (
    <label className={props.changed ? 'field in-label changed' : 'field in-label'}>
      <span className="cap">{props.cap}</span>
      <span className="row">
        {input}
        {PEN}
      </span>
    </label>
  )
}

/** 켜고 끄는 한 줄(role=switch) */
function Switch(props: { on: boolean; title: string; sub: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      className="choice with-icon"
      role="switch"
      aria-checked={props.on}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span className="grow">
        {props.title}
        <small>{props.sub}</small>
      </span>
      <span className={props.on ? 'switch on' : 'switch'} aria-hidden />
    </button>
  )
}

/** X7L 환자 줄 얼굴(B4 v4.69): 그 사람이 올린 사진, 없으면 원래 아이콘 */
function CaredFace(props: { person: string }) {
  const photo = usePhoto(props.person)
  return photo ? <PersonFace person={props.person} size="row" /> : <Badge d={ICONS.child} small />
}
