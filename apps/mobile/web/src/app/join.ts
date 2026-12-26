import { AccountError, noteAccount, providerOf } from '../data/account'
import { SHARE_CONSENT_KINDS } from '../data/consentState'
import type { App } from './context'

/**
 * 회원 가입(Google · 카카오): 이 폰의 사람(me)에 계정을 잇고 동의 줄을 남긴다. 다시 불러도 같은 계정이면 성공(서버 멱등).
 * 인트로는 계정을 고른 뒤 사람을 만들기까지 시간이 걸려 토큰이 지날 수 있다 → 그때만 한 번 더 확인한다.
 * health: ① · ② 동의를 함께 받았을 때(가입 없이 쓰던 환자가 나중에 가입) — 그래야 기록이 서버에 남는다.
 */
export async function join(app: App, me: string, token: string, health = false): Promise<void> {
  const provider = providerOf(token)
  try {
    await app.account.link(token)
  } catch (e) {
    if (!(e instanceof AccountError) || e.code !== 'IDN0001') throw e
    const quiet = provider === 'google' ? await app.account.silent() : null
    const again = quiet ?? (await app.account.signIn(provider)).token
    if (!again) throw e
    await app.account.link(again)
  }
  noteAccount(me, true, provider)
  await app.people.consent(me, me, ['account', ...(health ? SHARE_CONSENT_KINDS : [])], true)
}
