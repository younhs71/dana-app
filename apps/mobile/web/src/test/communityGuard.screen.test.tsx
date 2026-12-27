// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { noteSwitches } from '../app/switches'
import { setCommunityApi } from '../data/community/api'
import { REASONS } from '../data/community/guard'
import { setConditionApi } from '../data/conditionList'
import { all, at, click, flush, has, id, row, start, tap, type } from './community.kit'

/** 신고 · 내보내기 추천 · 멈춘 사람(COM-5, 명세 v4.109 CM9p · CM10 · CM11 · CM11b) */
const room = (how = '') => start({ how: `joined,${how}`, from: [{ at: 'room', id: 'f-0' }] })
const said = (text: string) => [...document.querySelectorAll('.cm-said')].find((e) => e.textContent?.includes(text))!
const hold = (text: string) => click(said(text).querySelector('.cm-hidden')!)
const sent = (api: { calls: { method: string; path: string; body?: unknown }[] }, end: string) =>
  api.calls.filter((c) => c.method === 'POST' && c.path.endsWith(end)).map((c) => c.body)

afterEach(() => {
  setCommunityApi(null)
  setConditionApi(null)
  noteSwitches({})
})

describe('신고하기', () => {
  it('UT-CM9p-01: 까닭 여덟 가지에서 하나를 골라야 보낸다. 한 번에 접는 까닭이면 말이 바로 접힌다', async () => {
    const { api } = await room()
    await hold('저희는 약')
    await tap('CM9-action-report')
    expect(at()).toBe('CM4')
    expect(REASONS.map((r) => all(`CM9p-chip-${r.id}`).length)).toEqual(Array(8).fill(1))
    expect(has('3명')).toBe(true)
    await tap('CM9p-next')
    expect(has('까닭을 골라 주세요')).toBe(true)
    expect(sent(api, '/reports')).toEqual([])
    await tap('CM9p-chip-sell')
    await tap('CM9p-next')
    await flush()
    expect(sent(api, '/reports')).toEqual([{ kind: 'message', id: 'm-4', reason: 'sell' }])
    expect(has('운영팀이 살펴보고 있는 말이에요')).toBe(true)
    expect(has('저희는 약 먹는 때를 저녁으로 바꿨더니 편했어요')).toBe(false)
  })
  it('UT-CM9p-02: 같은 것을 또 신고하면 이미 전했다고 그 자리에서 알린다', async () => {
    await room()
    for (const words of ['신고했어요. 운영팀이 살펴볼게요', '이미 전했어요']) {
      await tap('CM4-room-menu')
      await tap('CM4d-action-report')
      await tap('CM9p-chip-etc')
      await tap('CM9p-next')
      await flush()
      expect(has(words)).toBe(true)
    }
  })
  it('경험 나눔의 글과 댓글도 신고한다. 내 댓글에는 신고가 없다', async () => {
    const { api } = await room()
    await tap('CM4-tab-posts')
    await flush()
    await tap('CM6-chip-visit')
    await flush()
    await tap('CM6-post')
    await flush()
    const others = all('CM7-comment').filter((c) => c.querySelector('[data-testid="CM7-comment-report"]'))
    expect(others.length).toBeGreaterThan(0)
    await click(others[0].querySelector('[data-testid="CM7-comment-report"]')!)
    await tap('CM9p-chip-abuse')
    await tap('CM9p-next')
    await flush()
    expect(has('신고했어요. 운영팀이 살펴볼게요')).toBe(true)
    await tap('CM7-menu')
    await tap('CM7m-action-report')
    await tap('CM9p-chip-privacy')
    await tap('CM9p-next')
    await flush()
    expect(sent(api, '/reports')).toMatchObject([{ kind: 'comment' }, { kind: 'post', reason: 'privacy' }])
    expect(at()).toBe('CM6') // 접힌 글에 머물지 않는다
  })
})

describe('내보내기 추천', () => {
  it('UT-CM10-01: 사람 소개에서 까닭을 골라 추천한다. 안 되면 그 까닭 한 줄', async () => {
    const { api } = await room()
    await click(said('첫 입원 때').querySelector('.cm-face')!)
    await flush()
    expect(has('5명이 추천하면 글쓰기가 멈춰요')).toBe(true)
    await tap('CM4c-action-vote')
    expect(document.body.textContent).toContain('도토리 님을내보내자고 추천할까요?')
    await tap('CM10-chip-abuse')
    api.fail = { status: 400, data: { code: 'CMU0017', why: 'days', days: 7 } }
    await tap('CM10-next')
    await flush()
    expect(has('들어온 지 7일이 지나면 추천할 수 있어요')).toBe(true)
    await tap('CM10-next')
    await flush()
    expect(sent(api, '/votes').at(-1)).toEqual({ person: 'p1', reason: 'abuse' })
    expect(has('추천했어요. 운영팀이 대화를 보고 정해요')).toBe(true)
  })
  it('멈춘 사람은 신고는 되고 추천은 못 한다', async () => {
    await room('muted')
    await hold('저희는 약')
    expect(all('CM9-action-report')).toHaveLength(1)
    expect(all('CM9-action-vote')).toHaveLength(0)
  })
})

describe('글쓰기가 멈춘 사람', () => {
  it('UT-CM11-01: 목록에서 누르면 까닭이 보이고, 내 이야기는 한 번만 보낸다. 읽기는 된다', async () => {
    const { api } = await start({ how: 'joined,muted' })
    expect(row('C7n-group', '글쓰기가 멈췄어요')).toBeTruthy()
    await click(row('C7n-group', '글쓰기가 멈췄어요'))
    await flush()
    expect(at()).toBe('CM11')
    expect(document.body.textContent).toContain('알려진 까닭: 광고 · 판매')
    await tap('CM11-next')
    expect(has('무슨 일이 있었는지 적어 주세요')).toBe(true)
    expect(sent(api, '/case/story')).toEqual([])
    await type('CM11-story', '오해가 있었어요')
    await tap('CM11-next')
    await flush()
    expect(sent(api, '/case/story')).toEqual([{ text: '오해가 있었어요' }])
    expect(has('내 이야기를 보냈어요')).toBe(true)
    expect(all('CM11-next')).toHaveLength(0)
    await tap('CM11-action-read')
    await flush()
    expect(at()).toBe('CM4')
    expect(all('CM4-composer-text')).toHaveLength(0)
  })
  it('UT-CM11b-01: 내보내진 사람은 까닭과 돌아올 날을 보고, 다시 봐 달라고 하거나 경험 나눔을 읽는다', async () => {
    await start({ how: 'joined,removed', from: [{ at: 'held', id: 'f-0' }] })
    expect(at()).toBe('CM11b')
    expect(document.body.textContent).toContain('까닭: 욕설 · 괴롭힘')
    expect(document.body.textContent).toContain('1월 25일부터 다시 들어올 수 있어요')
    await tap('CM11b-review')
    expect(at()).toBe('CM8q')
    expect(id('CM8q-chip-cm_review').getAttribute('aria-pressed')).toBe('true')
    await tap('CM8q-back')
    await tap('CM11b-action-posts')
    await flush()
    expect(at()).toBe('CM6')
  })
  it('다시 들어올 수 없는 사람에게는 날짜도 경험 나눔도 없다', async () => {
    await start({ how: 'joined,banned', from: [{ at: 'held', id: 'f-0' }] })
    expect(has('다시 들어올 수 없어요')).toBe(true)
    expect(all('CM11b-action-posts')).toHaveLength(0)
  })
})

it('운영팀이 닫은 모임은 읽기만 한다', async () => {
  await room('closed')
  expect(id('CM4-closed').textContent).toContain('운영팀이 이 모임을 닫았어요')
})
