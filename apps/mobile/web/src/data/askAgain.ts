import type { Row } from '../bridge/core'
import { newId, type Store } from './store'

/** '먹었는지 한 번 더 묻기'(X5, 이 폰 설정). 줄이 없거나 비면 켜짐. 폰 DB는 0/1 */
export const askAgainOn = (ds: Row | undefined) => ds?.ask_again !== false && ds?.ask_again !== 0

/** 바뀔 때만 쓴다 */
export async function setAskAgain(store: Pick<Store, 'select' | 'write'>, on: boolean): Promise<void> {
  const ds = (await store.select('device_setting', {}))[0]
  if (askAgainOn(ds) === on) return
  await store.write('device_setting', { id: ds?.id ?? newId(), ask_again: on })
}
