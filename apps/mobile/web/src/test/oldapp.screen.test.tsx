// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { localGet } from '../data/localPrefs'
import { RingSettings } from '../screens/Ring'
import { Display } from '../screens/Display'
import { EmergencyPhones, FamilyCallButton } from '../screens/Phones'
import { getLook, setLook } from '../ui/look'
import { makeCtx, renderWith } from './render'
import { AppInfo, LegalView, Recommend, UpdateRequired } from '../screens/AppInfo'
import { browserAuth, createApi } from '../api/client'
import { DOWNLOAD_URL, resetUpdateRequired, shareLink, useUpdateRequired } from '../data/update'

/** 구앱 설정 반영(Q-45): X5a · X6 · X7a · 가족 부르기 — 가짜 번호만 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => screen.getByTestId(id)

async function me() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const id = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = id
  return { ctx, id }
}

beforeEach(() => localStorage.clear())

describe('X5a 울리는 방식 · 간격', () => {
  it('고르면 이 폰에 저장, 미리 알림 끄기는 device_setting', async () => {
    const { ctx, id } = await me()
    renderWith(<RingSettings onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(byId('X5a-ring-sv').getAttribute('aria-checked')).toBe('true')
    expect(byId('X5a-pre-off').getAttribute('aria-checked')).toBe('true')
    // Q-1(12/19): 다시 묻기 기본 15분
    expect(byId('X5a-again-15').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(byId('X5a-ring-v'))
    fireEvent.click(byId('X5a-again-60'))
    await settle()
    expect(await localGet('ring')).toBe('v')
    expect(await localGet('again_min')).toBe('60')
    fireEvent.click(byId('X5a-pre-15'))
    await settle()
    expect(await localGet('pre_min')).toBe('15')
    expect((await ctx.store.select('device_setting'))[0]?.pre_alarm).toBe(true)
    expect(byId('X5a-pre-15').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(byId('X5a-pre-off'))
    await settle()
    expect((await ctx.store.select('device_setting'))[0]?.pre_alarm).toBe(false)
  })
})

describe('X6 보는 방식 · 화면 캡처 · 되돌리기', () => {
  it('UT-X6-20 UT-X6-22 캡처 막기 스위치는 이 폰에 저장, 되돌리기는 화면만', async () => {
    const { ctx, id } = await me()
    setLook({ pal: 'forest', large: true, lock: true, view: 'all' })
    renderWith(<Display onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(byId('X6-capture').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(byId('X6-capture'))
    await settle()
    expect(await localGet('capture_block')).toBe('1')
    fireEvent.click(byId('X6-chip-view-step'))
    expect(getLook().view).toBe('step')
    fireEvent.click(byId('X6-reset'))
    fireEvent.click(byId('X6-reset-yes'))
    await settle()
    expect(getLook().pal).toBe('apricot')
    expect(getLook().large).toBe(false)
    expect(getLook().lock).toBe(true)
    expect(getLook().view).toBe('step')
    expect(await localGet('capture_block')).toBe('1')
  })
})

describe('X7a 가족 번호 3명(이 폰에만)', () => {
  it('UT-X7a-01 예전 번호는 첫 가족으로 옮기고 서버 칸을 비움, 3명이면 더하기 숨김', async () => {
    const { ctx, id } = await me()
    await ctx.store.write('person', { id, guardian_phone: '01000000001' })
    renderWith(<EmergencyPhones onBack={vi.fn()} />, ctx, id, id)
    await settle()
    await settle()
    expect(byId('X7a-family-0').textContent).toContain('010-0000-0001')
    expect((await ctx.store.select('person', { id }))[0].guardian_phone).toBeNull()
    for (const [n, t] of [
      ['아빠', '01000000002'],
      ['이모', '01000000003'],
    ]) {
      fireEvent.click(byId('X7a-add'))
      fireEvent.change(byId('X7a-name'), { target: { value: n } })
      fireEvent.change(byId('X7a-tel'), { target: { value: t } })
      fireEvent.click(byId('X7a-save'))
      await settle()
    }
    expect(byId('X7a-family-2').textContent).toContain('이모')
    expect(screen.queryByTestId('X7a-add')).toBeNull()
    expect(String(await localGet('family_phones'))).toContain('01000000003')
  })

  it('가족 부르기: 1명이면 바로 전화, 2명이면 고르는 시트', async () => {
    const { ctx, id } = await me()
    localStorage.setItem('dana.local.family_phones', JSON.stringify({ [id]: [{ name: '아빠', tel: '01000000002' }] }))
    const first = renderWith(<FamilyCallButton person={id} testId="call" />, ctx, id, id)
    await settle()
    expect(byId('call').getAttribute('href')).toBe('tel:01000000002')
    first.unmount()
    localStorage.setItem(
      'dana.local.family_phones',
      JSON.stringify({
        [id]: [
          { name: '아빠', tel: '01000000002' },
          { name: '이모', tel: '01000000003' },
        ],
      }),
    )
    renderWith(<FamilyCallButton person={id} testId="call" />, ctx, id, id)
    await settle()
    expect(byId('call').getAttribute('href')).toBeNull()
    fireEvent.click(byId('call'))
    expect(byId('call-family-1').getAttribute('href')).toBe('tel:01000000003')
  })
})

describe('X14 · X14b · X15 · X14a', () => {
  it('앱 정보: 세 판 · 업데이트 확인 · 문서 · 라이선스', async () => {
    const { ctx, id } = await me()
    const doc = vi.fn()
    renderWith(<AppInfo onBack={vi.fn()} doc={doc} />, ctx, id, id)
    await settle()
    expect(byId('X14-versions').textContent).toContain('화면 판')
    fireEvent.click(byId('X14-check'))
    await settle()
    expect(byId('X14-latest').textContent).toContain('최신이에요')
    fireEvent.click(byId('X14-licenses'))
    expect(doc).toHaveBeenCalledWith('licenses')
  })

  it('라이선스 목록 · 처리방침(서버 없음 안내)', async () => {
    const { ctx, id } = await me()
    const a = renderWith(<LegalView kind="licenses" onBack={vi.fn()} />, ctx, id, id)
    expect(screen.getByText(/react-dom/)).toBeTruthy()
    expect(screen.getByText(/SQLCipher/)).toBeTruthy()
    a.unmount()
    renderWith(<LegalView kind="privacy" onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(byId('X14b-body').textContent).toContain('서버에 둔 문서')
  })

  it('앱 추천: 정해진 글(이름 · 병 없음)', async () => {
    const { ctx, id } = await me()
    renderWith(<Recommend onBack={vi.fn()} />, ctx, id, id)
    await settle()
    const t = byId('X15-preview').textContent ?? ''
    expect(t).toContain('다나')
    expect(t).not.toContain('엄마')
    expect(byId('X15-share')).toBeTruthy()
  })

  it('UT-X15-V02 앱 추천 · X14a: 받는 곳 링크는 /download?k=g(일반초대 구분자, 명세 v4.21) · 글에 초대 · 연결 없음', async () => {
    expect(shareLink(undefined)).toBe(`${DOWNLOAD_URL}?k=g`)
    expect(shareLink('https://dana.yoonmaru.com/')).toBe(`${DOWNLOAD_URL}?k=g`)
    expect(shareLink('https://play.google.com/store/apps/details?id=com.yoonmaru.dana')).toContain('play.google')
    expect(DOWNLOAD_URL).toBe('https://dana.yoonmaru.com/download')
    const { ctx, id } = await me()
    renderWith(<Recommend onBack={vi.fn()} />, ctx, id, id)
    await settle()
    const t = byId('X15-preview').textContent ?? ''
    expect(t).toContain(`${DOWNLOAD_URL}?k=g`)
    expect(t).not.toMatch(/초대|연결|\/i\//)
  })

  it('서버 426이면 업데이트 필요 표시 → X14a(뒤로 없음)', async () => {
    const call = createApi('http://x', browserAuth(1), async () => new Response('{}', { status: 426 }))
    await expect(call({ method: 'GET', path: '/v1/sync/pull' })).rejects.toThrow()
    function Probe() {
      return <p data-testid="need">{String(useUpdateRequired())}</p>
    }
    const { ctx, id } = await me()
    renderWith(<Probe />, ctx, id, id)
    expect(byId('need').textContent).toBe('true')
    resetUpdateRequired()
    const open = vi.fn()
    renderWith(<UpdateRequired open={open} />, ctx, id, id)
    expect(byId('X14a-update')).toBeTruthy()
    expect(screen.queryByLabelText('뒤로')).toBeNull()
    fireEvent.click(byId('X14a-update'))
    await settle()
    expect(open).toHaveBeenCalledWith(DOWNLOAD_URL)
    expect(screen.getByText('다나 받는 곳을 열게요')).toBeTruthy()
  })
})
