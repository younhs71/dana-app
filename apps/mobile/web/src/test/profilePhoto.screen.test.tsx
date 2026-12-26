// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { memoryStore, newId } from '../data/store'
import * as photos from '../data/photos'
import { MyFace } from '../screens/MyFace'
import { Profile } from '../screens/Profile'
import { FamilyList } from '../screens/Settings'
import { makeCtx, renderWith } from './render'
import { selfCtx } from './scenarioKit'

/**
 * 프로필 사진(B4 v4.69 X7p · X7c · X7cs · X7L, 명세 v4.63). 페르소나: 환자 혼자 · 환자+보호자 · 보호자(아이 방) · 동의 거둠.
 * 실제 사진 대신 짧은 base64 글자를 쓴다(줄이기 shrinkPhoto는 캔버스가 있는 폰 · 브라우저에서만 돈다).
 */
const noop = () => undefined
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}

afterEach(() => {
  cleanup()
  photos.setPhotosApi(null)
  photos.resetPhotos()
  vi.restoreAllMocks()
})

async function withMom(ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], me: string) {
  const mom = newId()
  await ctx.store.write('person', { id: mom, display_name: '서연', relation: 'parent', phone_kind: 'own' })
  await ctx.store.write('care_link', {
    id: newId(),
    person_id: me,
    guardian_id: mom,
    guardian_name: '엄마',
    permission: 'manage',
  })
  return mom
}

describe('UT-PHO 프로필 사진', () => {
  it('UT-PHO-01 환자 혼자: X7cs는 사진 칸만(캐릭터 없음), 사진이 있으면 X7p 머리 카드에 사진', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    renderWith(<MyFace onBack={noop} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X7cs-photo')).toBeTruthy()
    expect(screen.queryByTestId('X7c-bear')).toBeNull()
    expect(screen.queryByTestId('X7cs-drop')).toBeNull()
    cleanup()
    await photos.uploadPhoto(me, 'QUJD')
    renderWith(
      <Profile onBack={noop} info={noop} face={noop} phones={noop} connections={noop} thisPhone={noop} reset={noop} />,
      ctx,
      me,
      me,
    )
    await settle()
    const img = screen.getByTestId('X7p-head').querySelector('img.pf-photo')
    expect(img?.getAttribute('src')).toBe('data:image/jpeg;base64,QUJD')
    expect(screen.getByTestId('X7p-face').textContent).toContain('가족 폰에도 보여요 · 내 사진')
  })

  it('UT-PHO-02 빼기 → 이걸로 할게요: 사진을 지운다(서버 DELETE)', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    await photos.uploadPhoto(me, 'QUJD')
    const call = vi.fn(async () => ({ status: 204, data: null }))
    photos.setPhotosApi(call as never)
    renderWith(<MyFace onBack={noop} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X7cs-photo-img')).toBeTruthy()
    await click(screen.getByTestId('X7cs-drop'))
    await click(screen.getByTestId('X7cs-save'))
    await settle()
    expect(call).toHaveBeenCalledWith({ method: 'DELETE', path: '/v1/me/photo' })
    expect(photos.photoOf(me)).toBeNull()
  })

  it('UT-PHO-03 환자+보호자: 환자 폰 연결 관리에 엄마 사진, 사진 없는 가족은 첫 글자', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    const mom = await withMom(ctx, me)
    renderWith(<FamilyList onBack={noop} invite={noop} />, ctx, me, me)
    await settle()
    expect(screen.getByTestId('X7L-family').querySelector('img')).toBeNull()
    expect(screen.getByTestId('X7L-family').textContent).toContain('엄')
    await act(async () => {
      await photos.uploadPhoto(mom, 'TU9N')
    })
    expect(screen.getByTestId('X7L-family').querySelector('img')?.getAttribute('src')).toContain('TU9N')
  })

  it('UT-PHO-04 보호자(아이 방): 대신 적은 줄 얼굴 = 엄마 사진, 캐릭터를 고르면 사진은 빠짐', async () => {
    const ctx = makeCtx()
    ctx.store = memoryStore(() => ctx.me.id ?? 'local')
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '민지', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
      guardian_name: '엄마',
    })
    await photos.uploadPhoto(mom, 'TU9N')
    renderWith(<MyFace onBack={noop} />, ctx, mom, kid)
    await settle()
    // 사진이 있으면 사진 칸이 골라진 테두리, 캐릭터는 골라지지 않음
    expect(screen.getByTestId('X7c-photo').className).toContain('on')
    expect(screen.getByTestId('X7c-bear').getAttribute('aria-checked')).toBe('false')
    await click(screen.getByTestId('X7c-rabbit'))
    expect(screen.getByTestId('X7c-photo').className).not.toContain('on')
    await click(screen.getByTestId('X7c-save'))
    await settle()
    expect(photos.photoOf(mom)).toBeNull()
    const links = await ctx.store.select('care_link', { guardian_id: mom })
    expect(links.find((l) => l.person_id === kid)?.face).toBe('rabbit')
  })

  it('UT-PHO-05 동의 거둠(혼자만 볼게요): 사진 찍기 · 사진첩이 꺼지고 한 줄 안내', async () => {
    const { ctx, me } = await selfCtx(1990, '민지')
    for (const kind of ['share', 'sensitive', 'overseas'])
      await ctx.store.write('consent', {
        id: newId(),
        person_id: me,
        given_by: me,
        kind,
        granted: false,
        method: 'screen_check',
        text_version: 'dana-1.3-2026-12-26',
        at: '2026-12-26T00:00:00Z',
      })
    renderWith(<MyFace onBack={noop} />, ctx, me, me)
    await settle()
    expect((screen.getByTestId('X7cs-camera') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('X7cs-gallery') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('X7cs-photo').textContent).toContain('가족과 같이 보기를 켜야 올릴 수 있어요')
  })

  it('UT-PHO-06 서버가 동의 거둠으로 거절하면 사진을 두지 않고 안내', async () => {
    photos.setPhotosApi((async () => ({ status: 409, data: { code: 'PHO0003' } })) as never)
    await expect(photos.uploadPhoto('p1', 'QUJD')).rejects.toMatchObject({ code: 'consent' })
    expect(photos.photoOf('p1')).toBeNull()
  })

  it('UT-PHO-07 가족 사진 맞추기: 바뀐 사람만 받고, 서버에서 빠진 사람은 지움', async () => {
    const calls: string[] = []
    let list = [{ person_id: 'mom', updated_at: 't1' }]
    photos.setPhotosApi((async (req: { path: string }) => {
      calls.push(req.path)
      if (req.path === '/v1/photos') return { status: 200, data: { photos: list } }
      return { status: 200, data: { jpeg: 'TU9N', updated_at: 't1' } }
    }) as never)
    await photos.syncPhotos(true)
    expect(photos.photoOf('mom')).toContain('TU9N')
    await photos.syncPhotos(true)
    expect(calls.filter((c) => c === '/v1/photos/mom')).toHaveLength(1)
    list = []
    await photos.syncPhotos(true)
    expect(photos.photoOf('mom')).toBeNull()
  })
})
