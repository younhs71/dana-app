// 아이폰 모임 시험(묶음 I3). body.mjs가 가족 연결 시험 뒤에 이어 부른다. 시험 서버에만 쓴다.
// 가입(Google · 카카오)은 시뮬레이터에서 할 수 없어, 시험 서버 DB에 '가입함'과 '모임 열림'을 바로 적고 시작한다.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { other } from './family.mjs'

const SERVER_DB = process.env.SERVER_DB ?? join(process.env.RUNNER_TEMP ?? '/tmp', 'dana.db')
const SEED = `
import json, sqlite3, sys, uuid
db, people = sys.argv[1], json.loads(sys.argv[2])
c = sqlite3.connect(db, timeout=20)
def add(table, **v):
    now = '2026-01-01 00:00:00.000000'
    for _, name, _, need, default, _ in c.execute(f'pragma table_info({table})').fetchall():
        if name not in v and need and default is None:
            v[name] = now if name.endswith('_at') else ''
    c.execute(f"insert or replace into {table} ({','.join(v)}) values ({','.join('?' * len(v))})", list(v.values()))
for key in ('cm_open', 'cm_all_open'):
    add('admin_setting', key=key, value='1')
for p in people:
    account, p = uuid.uuid4().hex, p.replace('-', '')
    add('account', id=account, status='active')
    add('account_identity', id=uuid.uuid4().hex, account_id=account, provider='google', subject_hash=account)
    add('account_person', id=uuid.uuid4().hex, account_id=account, person_id=p)
    c.execute('update person set birth_year = 1988 where id = ?', (p,))
c.commit()
`
const BEAR = { kind: 'animal', animal: 'bear', mood: 'smile', ground: 'peach' }
const CM = '/v1/community'

export async function club({ page, core, check, until, at, words, shot, tap, relaunch }) {
  const phone = await other(async () => (await core('getToken')).out.token)
  const me = (await phone.get('/v1/me')).person_id
  const friend = await other()
  const friendId = (await friend.post('/v1/me/person', { display_name: '도토리', birth_year: 1988 })).person_id
  execFileSync('python3', ['-c', SEED, SERVER_DB, JSON.stringify([me, friendId])], { stdio: 'inherit' })

  // 상대(안드로이드)가 먼저 들어와 말을 하나 남긴다
  const all = (await friend.get(`${CM}/groups`)).groups.find((g) => g.kind === 'all').id
  const G = `${CM}/groups/${all}`
  const { consent } = await friend.get(`${G}/entry`)
  await friend.put(`${CM}/profile`, { nickname: '도토리', avatar: BEAR, intro: '반가워요' })
  await friend.post(`${G}/join`, { consent_version: consent.text })
  await friend.post(`${G}/messages`, { id: randomUUID(), text: '첫 진료 때 뭘 챙기셨어요?' })
  const room = async () => (await friend.get(`${G}/room`)).messages.map((m) => m.text)

  // 들어가기: 약속 → 소개 → 미리 보기 → 대화방
  await relaunch()
  await until(async () => ['H1', 'C7', 'C1'].includes(await at()))
  await tap('tab-C7')
  const row = page.getByText('다나 모두의 방').first()
  check('대화 목록에 모임이 보임', await until(async () => (await words()).includes('다나 모두의 방'), 20_000))
  await row.click({ timeout: 8000 })
  await until(async () => (await at()) === 'CMG1')
  await tap('CMG1-agree')
  await tap('CMG1-next')
  await page.getByTestId('CM3-name').first().fill('햇살')
  await tap('CM3-next')
  await until(async () => (await at()) === 'CM3p')
  await tap('CM3p-next')
  check('모임에 들어가 상대의 말이 보임', await until(async () => (await words()).includes('첫 진료 때')), await at())

  const say = async (text) => {
    await page.getByTestId('CMG2-composer-text').first().fill(text)
    await tap('CMG2-composer-send')
  }
  await say('적어 둔 기록을 보여 드렸어요')
  check('아이폰에서 쓴 말이 상대에게 감', await until(async () => (await room()).includes('적어 둔 기록을 보여 드렸어요')))
  await shot('club-room')

  // 뒤로(왼쪽 끝 밀기와 같은 길): 찾기 → 대화방, 열린 판 → 닫힘
  const back = async () => {
    await page.waitForTimeout(400)
    await page.evaluate(() => void window.__danaBack())
    await page.waitForTimeout(400)
  }
  await tap('CMG2-room-search')
  await until(async () => (await at()) === 'CM4s')
  await back()
  const fromSearch = await at()
  await tap('CMG2-composer-plus')
  await back()
  check('뒤로 가면 찾기 화면과 판만 닫힘', fromSearch === 'CMG2' && (await at()) === 'CMG2', fromSearch)

  // 신고 · 가리기(심사 규칙 1.2)
  await page
    .locator('.cm-said', { hasText: '첫 진료 때' })
    .getByRole('button', { name: '이 말에 할 수 있는 것' })
    .first()
    .evaluate((e) => e.click())
  await tap('CM9-action-report')
  await tap('CM9p-chip-sell')
  await page.getByRole('button', { name: '신고하기', exact: true }).last().click({ timeout: 8000 })
  check('신고하면 운영팀이 본다고 알림', await until(async () => (await words()).includes('신고했어요')))
  // 신고한 말은 바로 접히므로, 가리기는 다음 말에서
  await friend.post(`${G}/messages`, { id: randomUUID(), text: '저는 물을 챙겨요' })
  await until(async () => (await words()).includes('저는 물을'), 20_000)
  await page
    .locator('.cm-said', { hasText: '저는 물을' })
    .getByRole('button', { name: '이 말에 할 수 있는 것' })
    .first()
    .evaluate((e) => e.click())
  await tap('CM9-action-hide')
  check('가리면 그 사람의 말이 안 보임', await until(async () => !(await words()).includes('저는 물을')))

  // 글 하나
  await page.waitForTimeout(400)
  await tap('CMG2-tab-posts')
  await tap('CM6-next')
  for (const [id, text] of [
    ['title', '진료 전에 적어 둔 것'],
    ['situation', '첫 진료를 앞두고 있었어요'],
    ['tried', '아픈 때를 적어 갔어요'],
    ['outcome', '설명이 쉬웠어요'],
  ])
    await page.getByTestId(`CM12w-${id}`).first().fill(text)
  await tap('CM12w-chip-topic-visit')
  await tap('CM12w-next')
  const posts = async () => JSON.stringify(await friend.get(`${G}/posts`))
  check('아이폰에서 쓴 글이 상대에게 보임', await until(async () => (await posts()).includes('진료 전에 적어 둔 것')))

  // 탈퇴: '모임에 쓴 말과 글도 지우기'(API-IOS-06)를 켜고 지운다
  await relaunch()
  await until(async () => ['H1', 'C7', 'C1'].includes(await at()))
  await page.getByRole('button', { name: '더보기', exact: true }).first().click({ timeout: 8000 })
  await page.getByRole('button', { name: '프로필' }).first().click({ timeout: 8000 })
  await page.getByRole('button', { name: '앱/프로필 초기화' }).first().click({ timeout: 8000 })
  await until(async () => (await words()).includes('모임 이름 그대로 남아요'))
  const before = (await words()).includes('모임 이름 그대로 남아요')
  await shot('club-leave-off')
  await tap('X7e-words')
  check('지우기를 켜면 남는다는 줄이 사라짐', before && !(await words()).includes('모임 이름 그대로 남아요'))
  await shot('club-leave')
  await tap('X7e-next')
  await tap('X7e-sure')
  await tap('reset-now')
  check('탈퇴하면 처음 화면으로', await until(async () => (await at()) === 'O00e', 20_000), await at())
  check(
    '모임에 쓴 말과 글도 사라짐',
    !(await room()).includes('적어 둔 기록을 보여 드렸어요') && !(await posts()).includes('진료 전에 적어 둔 것'),
  )
}
