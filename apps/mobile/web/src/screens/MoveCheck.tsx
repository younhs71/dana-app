import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { daySpoken } from '../app/time'
import { useApp } from '../app/context'
import { DanaCore, type NextAlarm } from '../bridge/core'
import { appFeatures } from '../data/localPrefs'
import { countMoves, countSince } from '../data/moveCounts'
import { setMoving } from '../data/moving'
import { failMessage, NeedNetwork, ServerError } from '../data/people'
import { markMovePending, TransferError, type MoveCounts } from '../data/transfers'
import { Ask } from '../ui/intro'
import { Next, Screen, Sheet, TestScope } from '../ui/kit'

/** 서버가 '개수가 다르다'고 마치기를 거절함 */
const MISMATCH = 'DEV0009'

type Got = { counts: MoveCounts; same: boolean; from_old: boolean }
type Alarm = { notify: boolean; exact: boolean; next: NextAlarm | null }

/**
 * O03v 약 알림 확인(명세 v4.106 '옮기기의 순서', FR-PLT-025): 두 단계 옮기기의 새 폰은 어느 길로 와도 여기를 거친다.
 * 받은 개수를 서버와 견주고, 알림 허락과 다음 약 알림을 폰에서 읽어 보인다. [옮기기 마치기]를 눌러야 이전 폰이 풀린다.
 * - 보호자: 개수는 챙기는 환자의 것, 약 알림 대신 '가족 알림'의 허락을 본다.
 * - 순서: 이 폰에 알람 걸기 → 걸렸는지 확인 → 서버에 마침. 답이 끊기면 걸어 둔 채로 다시 누르게 한다.
 */
export function MoveCheck() {
  const app = useApp()
  const { store, transfers, person, bump } = app
  const { moves } = transfers
  const guardian = app.guardianPhone
  const [got, setGot] = useState<Got | null>(null)
  const [alarm, setAlarm] = useState<Alarm | null>(null)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(false)

  const readAlarm = useCallback(async (): Promise<Alarm> => {
    const st = await store.alarmStatus()
    const next = (await appFeatures())?.twoStep ? await DanaCore.nextAlarm().catch(() => null) : null
    const now = { notify: st.notifications, exact: st.exactAlarm, next }
    setAlarm(now)
    return now
  }, [store])

  /** 받기 → 세기 → 서버와 견주기. full: 개수가 달랐으면 처음부터 다시 받는다 */
  const turn = useRef(0)
  const load = useCallback(
    async (full = false) => {
      const mine = ++turn.current
      setErr('')
      try {
        if (!(await store.sync(full))) throw new NeedNetwork('받지 못함')
        markMovePending(false)
        bump()
        if (!person) return
        const since = countSince()
        const counts = await countMoves(store, person, since)
        const answer = await moves.check({ ...counts, since, person_id: person })
        await readAlarm()
        if (mine === turn.current) setGot({ counts, ...answer })
      } catch (e) {
        if (mine === turn.current) setErr(failMessage(e, '기록을 가져오지 못했어요. 다시 눌러 주세요'))
      }
    },
    [store, moves, person, bump, readAlarm],
  )
  // 보호자면 환자 줄을 받은 다음에야 누구의 개수인지 안다 → 보는 사람이 바뀌면 다시 센다
  useEffect(() => void load(), [load])
  // 폰 설정에서 돌아오면 켜졌는지 다시 읽는다
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && void readAlarm().catch(() => undefined)
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [readAlarm])

  const turnOn = async (kind: 'notifications' | 'exactAlarm') => {
    await store.requestPermission(kind).catch(() => undefined)
    await readAlarm()
  }
  const off = (a: Alarm) => !a.notify || (!guardian && !a.exact)

  const sending = useRef(false)
  async function finish(anyway = false) {
    if (sending.current) return
    sending.current = true
    setErr('')
    setAsk(false)
    try {
      const native = Boolean((await appFeatures())?.twoStep)
      const now = await readAlarm()
      if (off(now) && !anyway) return setAsk(true)
      const armed = native ? await DanaCore.moveArm({ step: 'arm' }) : null
      if (armed?.at && !armed.scheduled && !anyway) {
        await DanaCore.moveArm({ step: 'off' })
        return setAsk(true)
      }
      await moves
        .alarm({ notify: now.notify, exact: now.exact, next: armed?.at ? armed.scheduled : null })
        .catch(() => undefined) // 관리자 웹이 보는 덤. 마치기를 막지 않는다
      try {
        await moves.finish()
      } catch (e) {
        // 서버가 거절했을 때만 거둔다. 답이 끊긴 것은 마쳤을 수도 있어 걸어 둔 채로 둔다
        if (native && e instanceof TransferError) await DanaCore.moveArm({ step: 'off' }).catch(() => undefined)
        throw e
      }
      if (native) await DanaCore.moveArm({ step: 'done' }).catch(() => undefined)
      setMoving(false) // 여기서 쓰던 첫 화면(환자 H1 · 보호자 G4 · 아이 K4)으로 넘어간다
      void store.sync().catch(() => false)
    } catch (e) {
      if (e instanceof TransferError && e.code === MISMATCH) setGot((g) => g && { ...g, same: false })
      else if (e instanceof NeedNetwork || e instanceof ServerError) setErr(failMessage(e))
      else setErr('옮기기를 마치지 못했어요. 다시 눌러 주세요')
    } finally {
      sending.current = false
    }
  }

  const ready = got?.same && alarm
  return (
    <TestScope id="O03v">
      <Screen
        className="intro"
        title=""
        footer={
          ready ? (
            <Next label="옮기기 마치기" onClick={() => finish()} />
          ) : got || err ? (
            <Next label="다시 가져오기" testid="again" onClick={() => load(Boolean(got))} />
          ) : undefined
        }
      >
        <Ask
          q={
            ready
              ? '기록을 모두 가져왔어요'
              : got && !got.same
                ? '기록을 아직 다 가져오지 못했어요'
                : '기록을 가져오고 있어요'
          }
        />
        {got && <GotCard {...got} guardian={guardian} />}
        {ready && (
          <>
            <p className="move-sec">{guardian ? '가족 알림 확인' : '약 알림 확인'}</p>
            <div className="group released-rows" data-testid="O03v-alarm">
              <AlarmRow id="notify" title="알림 허락" on={alarm.notify} onTurn={() => turnOn('notifications')} />
              {!guardian && (
                <AlarmRow
                  id="exact"
                  title="정확한 시각에 울리기"
                  on={alarm.exact}
                  onTurn={() => turnOn('exactAlarm')}
                />
              )}
              {!guardian && alarm.next?.at && (
                <AlarmRow
                  id="next-alarm"
                  title="다음 약 알림"
                  on={!off(alarm)}
                  word={off(alarm) ? '알림을 켜면 예약돼요' : daySpoken(alarm.next.at)}
                />
              )}
            </div>
          </>
        )}
        {err && (
          <p className="notice" role="alert" data-testid="O03v-error">
            {err}
          </p>
        )}
        {ask && (
          <Sheet
            title={`${guardian ? '가족 알림이 오지' : '약 알림이 울리지'} 않아요. 그래도 마칠까요?`}
            onClose={() => setAsk(false)}
          >
            <Next
              label="알림 켜기"
              testid="turn-on"
              onClick={async () => {
                setAsk(false)
                if (alarm && !alarm.notify) await turnOn('notifications')
                else await turnOn('exactAlarm')
              }}
            />
            <button className="btn l" data-testid="O03v-anyway" onClick={() => void finish(true)}>
              그래도 마치기
            </button>
          </Sheet>
        )}
      </Screen>
    </TestScope>
  )
}

/** 가져온 개수. 없는 항목은 줄을 뺀다 */
function GotCard(props: Got & { guardian: boolean }) {
  const c = props.counts
  const lines = [
    [c.meds && `약 ${c.meds}개`, c.doses && `복약 기록 ${c.doses}개`].filter(Boolean).join(' · '),
    c.symptoms ? `몸 상태 기록 ${c.symptoms}개` : '',
    c.visits ? `진료 일정 ${c.visits}개` : '',
    c.family ? `보호자 연결 ${c.family}명` : '',
  ].filter(Boolean)
  return (
    <>
      {lines.length > 0 && (
        <ul className="group move-got" data-testid="O03v-got">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      <p className="why" data-testid="O03v-same">
        {!props.same
          ? '서버에 저장된 개수와 달라요. 이전 폰은 그대로예요.'
          : props.from_old
            ? '이전 폰의 개수와 같아요.'
            : '서버에 저장된 개수와 같아요.'}
      </p>
    </>
  )
}

function AlarmRow(props: { id: string; title: string; on: boolean; word?: string; onTurn?: () => Promise<void> }) {
  const line: ReactNode = (
    <span className="title">
      {props.on && (
        <span className="move-ok" aria-hidden>
          ✓{' '}
        </span>
      )}
      {props.title}
      <small>{props.word ?? (props.on ? '켜져 있어요' : '꺼져 있어요')}</small>
    </span>
  )
  if (props.on || !props.onTurn)
    return (
      <div className="list-row" data-testid={`O03v-${props.id}`}>
        {line}
      </div>
    )
  return (
    <button className="list-row" data-testid={`O03v-${props.id}`} onClick={() => void props.onTurn!()}>
      {line}
      <span className="released-act">켜기</span>
    </button>
  )
}
