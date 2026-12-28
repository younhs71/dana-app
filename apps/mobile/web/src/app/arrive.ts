import { markMovePending, type Taken } from '../data/transfers'
import { setMoving } from '../data/moving'
import type { App } from './context'
import { rememberMe } from './myself'

/** 옮긴 뒤 기록 받기를 기다리는 시간. 넘으면 도착 화면으로 가고 '받아 오는 중' 줄 */
const SYNC_WAIT_MS = 8000

/**
 * 이 폰이 서버의 다른 사람 자리로 이어진 직후(번호 옮기기 O03a · Google로 불러오기 O03r · AC2 예전 기록으로 가기):
 * 폰 허락 3종을 다시 묻고(거절해도 도착) → 기록 받기를 기다렸다가 → 이 폰의 사람을 바꾼다.
 */
export async function arrive(app: App, { person_id: personId, moving }: Taken): Promise<void> {
  // D-1226-05: 서버는 이미 이 폰을 그 사람으로 이었다. 받기 전에 앱이 꺼져도 다시 켤 때 첫 화면에 갇히지 않게 먼저 적는다
  rememberMe(personId)
  markMovePending(true)
  // WDR-2: 두 단계로 받은 폰은 도착 화면 대신 O03v부터(다시 켜도). 마칠 때까지 약 알람은 이전 폰에서만 울린다
  setMoving(Boolean(moving))
  // D-1226-47: 이미 켜진 허락은 건너뛴다(전체 화면 허락은 켜져 있어도 설정 화면이 열려 '잠깐만요…'에서 기다렸다)
  const st = await app.store.alarmStatus().catch(() => null)
  for (const kind of ['notifications', 'exactAlarm', 'fullScreen'] as const)
    if (st?.[kind] !== true) await app.store.requestPermission(kind).catch(() => undefined)
  await settle(app, personId, personId)
}

/** 서버가 이 폰의 사람 · 보는 환자를 정한 뒤: 받기를 기다렸다가(8초) 화면의 사람을 맞춘다. 늦으면 뒤에서 이어 받는다 */
export async function settle(app: App, me: string, person: string): Promise<void> {
  const got = await Promise.race([
    app.store
      .sync()
      .catch(() => false)
      .then(async (ok) => {
        // 받기가 됐어도 폰 DB 읽기가 뒤에 밀려 있으면 홈이 빈 채로 열린다 → 약을 한 번 읽을 수 있을 때까지 기다린다
        if (ok) await app.store.doses(undefined, person).catch(() => [])
        if (ok) markMovePending(false) // 8초를 넘겨 늦게 받았어도 '받아 오는 중' 줄을 거둔다
        app.bump()
        return ok
      }),
    new Promise<false>((r) => setTimeout(() => r(false), SYNC_WAIT_MS)),
  ])
  if (!got) markMovePending(true)
  app.setMe(me)
  app.setPerson(person)
  app.bump()
}
