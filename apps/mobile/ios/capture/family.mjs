// 아이폰 가족 연결 시험(묶음 I2). body.mjs가 가입 시험 뒤에 이어 부른다. 시험 서버에만 쓴다.
// 상대 폰(안드로이드 환자 · 엄마)은 화면 없이 서버에 직접 말하고, 아이폰 쪽은 진짜 앱이 한다.
import { randomUUID } from 'node:crypto'

const SERVER = process.env.SERVER ?? process.env.DESK_SERVER
// 부를 때마다 새로 잇는다: 시험 서버는 5초 쉰 연결을 끊어서, 그 연결을 다시 쓰면 가끔 'fetch failed'가 난다
const CLOSE = { Connection: 'close' }

/** 화면 없는 상대 폰. mine: 새 폰 대신 이 폰의 열쇠로(아이폰이 쓰는 서버 답을 볼 때) */
export async function other(mine) {
  const call = async (method, path, body, token) => {
    const r = await fetch(SERVER + path, {
      method,
      headers: {
        ...CLOSE,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body && JSON.stringify(body),
    })
    const text = await r.text()
    if (!r.ok) throw new Error(`${path} ${r.status} ${text}`)
    return text ? JSON.parse(text) : {}
  }
  const token = mine ? await mine() : (await call('POST', '/v1/devices')).token
  const post = (path, body = {}) => call('POST', path, body, token)
  return {
    post,
    put: (path, body) => call('PUT', path, body, token),
    get: (path) => call('GET', path, undefined, token),
    push: async (...list) => {
      const changes = list.map(([table, row]) => ({
        table,
        op: 'upsert',
        row: { id: randomUUID(), ...row },
        base_version: null,
      }))
      const { results } = await post('/v1/sync/push', { changes })
      const bad = results.find((r) => r.status !== 'ok')
      if (bad) throw new Error(`상대 폰 기록: ${JSON.stringify(bad)}`)
      return changes.map((c) => c.row.id)
    },
  }
}

const agree = (person_id, ...kinds) =>
  kinds.map((kind) => [
    'consent',
    {
      person_id,
      given_by: person_id,
      kind,
      granted: true,
      method: 'screen_check',
      text_version: 'v1',
      at: new Date().toISOString(),
    },
  ])

export async function family({ page, core, rows, check, until, at, words, shot, tap, relaunch, openLink }) {
  const year = new Date().getFullYear()
  const day = (n) => new Date(Date.now() + 9 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)

  // 앞의 시험에서 쓰던 사람을 서버에서 초기화한다 → 폰이 스스로 비우고 처음 화면으로
  const { token } = (await core('getToken')).out
  const reset = await fetch(`${SERVER}/v1/me/reset`, {
    method: 'POST',
    headers: {
      ...CLOSE,
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ confirm: true }),
  })
  if (!reset.ok) throw new Error(`초기화 ${reset.status}`)
  await core('syncNow')
  await relaunch()
  check(
    '초기화한 폰은 비워짐',
    await until(async () => !(await rows('medication')).length && (await at()) === 'O00e'),
    await at(),
  )
  await shot('family-reset')

  // 아이 폰 초대: 아이폰은 멈추고, 같은 초대는 살아 있다
  const mom = await other()
  await mom.post('/v1/me/person', {
    display_name: '엄마',
    birth_year: year - 40,
  })
  const kid = await mom.post('/v1/people', {
    display_name: '하늘이',
    birth_year: year - 10,
    relation: 'child',
    phone_kind: 'child',
  })
  const kidInvite = await mom.post('/v1/invites', {
    person_id: kid.person_id,
    role: 'patient_phone',
  })
  await relaunch(kidInvite.link_token)
  check('아이 폰 초대는 받기 전에 멈춤', await until(async () => (await at()) === 'OGi'), await at())
  await shot('family-kid')
  const android = await other()
  const joined = await android.post('/v1/invites/accept', {
    link_token: kidInvite.link_token,
  })
  check('같은 초대를 안드로이드에서 그대로 씀', joined.person_id === kid.person_id)
  await tap('OGi-ok')

  // 안드로이드 환자(약 하나, 20분 뒤)가 보호자를 부른다
  const patient = await other()
  const me = (
    await patient.post('/v1/me/person', {
      display_name: '하늘이',
      birth_year: year - 30,
    })
  ).person_id
  await patient.push(...agree(me, 'share', 'sensitive', 'overseas', 'share_guardian'))
  const [bundle, med, plan] = [randomUUID(), randomUUID(), randomUUID()]
  const time = new Date(Date.now() + 9 * 3600_000 + 20 * 60_000).toISOString().slice(11, 16)
  await patient.push(
    ['med_bundle', { id: bundle, person_id: me, kind: 'bundle', name: '동네 의원' }],
    [
      'medication',
      {
        id: med,
        person_id: me,
        bundle_id: bundle,
        name: 'B약',
        source: 'manual',
        prescribed_date: day(0),
        days_supply: 7,
      },
    ],
    [
      'dose_schedule',
      {
        id: plan,
        person_id: me,
        bundle_id: bundle,
        fixed_time: time,
        starts_date: day(0),
      },
    ],
    ['schedule_item', { person_id: me, schedule_id: plan, medication_id: med }],
  )
  const invite = await patient.post('/v1/invites', {
    person_id: me,
    role: 'guardian_phone',
    relation: '배우자',
  })
  await openLink(invite.link_token)
  check('켜진 앱에서 링크를 누르면 바로 초대', await until(async () => (await at()) === 'OGL'), await at())
  await shot('family-invite')
  await page.getByTestId('OGL-name').first().fill('서연')
  await page.locator('#join-agree').first().click({ timeout: 8000 })
  await tap('OGL-no-account')
  check('받으면 상대 확인을 기다림', await until(async () => (await at()) === 'OGAw'), await at())
  await patient.post(`/v1/invites/${invite.invite_id}/confirm`)
  check('상대가 확인하면 연결됨', await until(async () => (await at()) === 'OG8'), await at())
  await page.getByRole('button', { name: '알림 없이 계속' }).first().click({ timeout: 8000 })
  await tap('OG10-next')
  const doses = async () => (await core('doses', { personId: me })).out?.doses ?? []
  await until(async () => (await at()) === 'H1' && (await words()).includes('오늘 약 0/1'))
  check(
    '보호자 홈에 안드로이드 환자의 약',
    (await doses()).length === 1 && (await rows('medication'))[0]?.name === 'B약' && (await words()).includes('B약'),
  )
  await shot('family-home')

  // 대신 적기: 아이폰에서 누른 답이 환자 폰에 누가 적었는지와 함께 간다
  await page.getByRole('button', { name: '하늘이 방' }).first().click({ timeout: 8000 })
  await page.getByRole('button', { name: '일찍 먹었어요' }).first().click({ timeout: 8000 })
  await page.waitForTimeout(600)
  if ((await words()).includes('아직 시간 전이에요'))
    await page.getByRole('button', { name: '적을게요' }).first().click({ timeout: 8000 })
  await until(async () => (await doses())[0]?.status)
  await page.waitForTimeout(1000)
  await shot('family-room')
  await core('syncNow')
  const guardian = (await core('getToken')).out.token
  const who = await fetch(`${SERVER}/v1/me`, {
    headers: { ...CLOSE, Authorization: `Bearer ${guardian}` },
  }).then((r) => r.json())
  const seen = (await patient.get('/v1/sync/pull?since=0')).changes.filter((c) => c.table === 'dose_occurrence')
  check(
    '대신 적은 답이 환자 폰에 감',
    seen.length === 1 && seen[0].row.status === 'taken' && seen[0].row.entered_by === who.person_id,
    JSON.stringify(seen.map((c) => [c.row.status, c.row.entered_via])),
  )

  // 환자가 바꾼 것이 아이폰에 온다. 껐다 켜도 연결은 그대로
  await patient.push([
    'medication',
    {
      person_id: me,
      bundle_id: bundle,
      name: 'C약',
      source: 'manual',
      prescribed_date: day(0),
      days_supply: 3,
    },
  ])
  await relaunch()
  check(
    '껐다 켜면 환자가 더한 약까지 보임',
    await until(
      async () => (await rows('medication')).some((m) => m.name === 'C약') && ['H1', 'C7', 'C1'].includes(await at()),
    ),
    await at(),
  )
}
