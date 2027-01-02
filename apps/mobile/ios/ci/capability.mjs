// 애플 앱 ID에 '초대 링크로 앱 열기'(Associated Domains) 권한을 켠다. 이미 켜져 있으면 그대로 둔다(CI-IOS-02).
// Xcode는 팀 키로 앱 ID의 권한을 고치지 못해(1/2 첫 올리기에서 멈춤) App Store Connect API로 먼저 켠다.
import { createPrivateKey, sign } from 'node:crypto'

const APP = 'com.yoonmaru.dana'
const WANT = 'ASSOCIATED_DOMAINS'
const API = process.env.ASC_API ?? 'https://api.appstoreconnect.apple.com'
const { KEY, KEY_ID, ISSUER } = process.env
for (const [name, value] of Object.entries({ KEY, KEY_ID, ISSUER })) if (!value) throw new Error(`비밀값이 비어 있어요: ${name}`)

const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const body = `${part({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' })}.${part({ iss: ISSUER, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`
const key = createPrivateKey(KEY.trim() + '\n')
const token = `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`

async function call(path, data) {
  const r = await fetch(API + path, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: data && JSON.stringify({ data }),
  })
  const got = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`애플이 거절했어요(${r.status}): ${(got.errors ?? []).map((e) => `${e.title} · ${e.detail}`).join(' / ')}`)
  return got.data
}

// 이름으로 찾으면 com.yoonmaru.dana.alarmtest도 함께 온다
const app = (await call(`/v1/bundleIds?filter[identifier]=${APP}&limit=200`)).find((b) => b.attributes.identifier === APP)
if (!app) throw new Error(`앱 ID ${APP}가 없어요`)
const on = async () => (await call(`/v1/bundleIds/${app.id}/bundleIdCapabilities`)).map((c) => c.attributes.capabilityType)
const before = await on()
if (before.includes(WANT)) console.log('이미 켜져 있어요')
else {
  await call('/v1/bundleIdCapabilities', {
    type: 'bundleIdCapabilities',
    attributes: { capabilityType: WANT },
    relationships: { bundleId: { data: { type: 'bundleIds', id: app.id } } },
  })
  if (!(await on()).includes(WANT)) throw new Error('켰는데 목록에 없어요')
  console.log('켰어요')
}
