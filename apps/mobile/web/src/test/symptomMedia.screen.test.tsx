// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiRequest } from '../api/client'
import type { DanaMediaPlugin } from '../bridge/media'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { clock, memoryPhone, photoConsent, photoTextOk, sendPhotos, setSymptomMedia } from '../data/symptomMedia'
import { DayRecords, SymptomRecord } from '../screens/Body'
import { DeviceVideos } from '../screens/SymptomMedia'
import { makeCtx, renderWith, type Ctx } from './render'

/** FR-SYE-006 아픈 곳 사진(서버, 가족도 봄) · 동영상(찍은 폰에만) */
const JPEG = 'QUJD'
const phone = () =>
  memoryPhone((source) =>
    source === 'video' ? { kind: 'video', ms: 32_000, bytes: 9 * 1024 * 1024 } : { kind: 'photo', jpeg: JPEG },
  )

function server() {
  const photos: { id: string; record_id: string }[] = []
  const calls: string[] = []
  const state = { code: '' }
  const api = vi.fn(async (req: ApiRequest) => {
    calls.push(req.method)
    if (req.method === 'POST') {
      if (state.code) return { status: 403, data: { code: state.code } }
      const b = req.body as { id: string; record_id: string }
      photos.push({ id: b.id, record_id: b.record_id })
      return { status: 201, data: {} }
    }
    if (req.method === 'DELETE') {
      photos.splice(0, 1)
      return { status: 204, data: null }
    }
    return { status: 200, data: req.path.includes('?') ? { items: [...photos] } : { data: JPEG } }
  })
  return { api: api as unknown as Parameters<typeof setSymptomMedia>[0], photos, calls, state }
}

async function solo(version = 'dana-1.2-2026-12-25', granted = true) {
  const ctx = makeCtx()
  const me = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '하늘이',
    birth_year: 1980,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  await consent(ctx, me, version, granted)
  await ctx.store.write('symptom_place', { id: newId(), person_id: me, name: '시험곳', sort_order: 99 })
  return { ctx, me }
}
const consent = (ctx: Ctx, me: string, text_version: string, granted = true) =>
  ctx.store.write('consent', {
    id: newId(),
    person_id: me,
    given_by: me,
    kind: 'sensitive',
    granted,
    text_version,
    at: new Date(Date.now() + 1000).toISOString(),
  })
const press = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const tap = (id: string) => screen.findByTestId(id).then(press)

async function openS1(ctx: Ctx, me: string) {
  const onBack = vi.fn()
  const r = renderWith(<SymptomRecord onBack={onBack} onImportant={vi.fn()} editList={vi.fn()} />, ctx, me)
  await press(await screen.findByRole('button', { name: '시험곳' }))
  await press(document.querySelectorAll<HTMLElement>('.level5 button')[2])
  return { onBack, ...r }
}
const save = () => press(screen.getByRole('button', { name: '기록하기' }))

/** 오늘 기록 하나와 거기 붙은 영상 · 사진 */
async function recorded(p: DanaMediaPlugin, ctx: Ctx, me: string, what: { photo?: boolean; video?: boolean }) {
  const id = newId()
  const at = new Date().toISOString()
  await ctx.store.write('symptom_record', {
    id,
    person_id: me,
    place_name: '시험곳',
    severity: 3,
    started_at: at,
    created_at: at,
    local_date: todayIso(),
    entered_by: me,
    entered_via: 'self',
  })
  if (what.video) {
    await p.capture({ source: 'video', seconds: 60 })
    await p.videoKeep({ recordId: id })
  }
  if (what.photo) await p.photoKeep({ id: newId(), recordId: id, personId: me, jpeg: JPEG })
  return id
}

describe('FR-SYE-006 아픈 곳 사진 · 동영상', () => {
  afterEach(() => {
    vi.useRealTimers()
    setSymptomMedia(null, null)
  })

  it('옛 앱(플러그인 없음)이면 안내만, 기록은 그대로 된다', async () => {
    setSymptomMedia(null, null)
    const { ctx, me } = await solo()
    const { onBack } = await openS1(ctx, me)
    await tap('S1-photo')
    expect(screen.getByTestId('S1-photo-hint').textContent).toContain('앱을 업데이트하면')
    await save()
    expect(onBack).toHaveBeenCalled()
  })

  it('사진 · 동영상을 골라 기록 → 사진만 서버로, 동영상은 폰에만', async () => {
    const p = phone()
    const s = server()
    setSymptomMedia(s.api, p)
    const { ctx, me } = await solo()
    const { onBack } = await openS1(ctx, me)
    await tap('S1-photo')
    await tap('S1m-photo')
    await tap('S1m-video')
    expect(screen.getByTestId('S1-picked').textContent).toContain('동영상 0:32')
    expect(screen.queryByTestId('S1m-consent')).toBeNull()
    await press(screen.getByRole('button', { name: '다 골랐어요' }))
    await save()
    expect(onBack).toHaveBeenCalled()
    const rec = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    await sendPhotos()
    expect(s.photos.map((x) => x.record_id)).toEqual([rec.id])
    expect((await p.photosPending()).items).toEqual([]) // 올린 뒤 폰에서 지움
    expect((await p.videos()).items[0]).toMatchObject({ recordId: rec.id, here: true })
    expect(s.calls.filter((m) => m === 'POST')).toHaveLength(1) // 동영상은 보내지 않는다
  })

  it('사진은 3장까지 · 고른 것 빼기 · 기록하지 않고 나가면 고르던 영상을 지운다', async () => {
    const p = phone()
    const drop = vi.spyOn(p, 'videoDraftDrop')
    setSymptomMedia(null, p)
    const { ctx, me } = await solo()
    const { unmount } = await openS1(ctx, me)
    await tap('S1-photo')
    for (let i = 0; i < 3; i++) await tap('S1m-photo')
    expect((screen.getByTestId('S1m-photo') as HTMLButtonElement).disabled).toBe(true)
    await press(screen.getByRole('button', { name: '사진 1 빼기' }))
    expect(screen.getAllByAltText(/고른 사진/)).toHaveLength(2)
    await tap('S1m-video')
    unmount()
    expect(drop).toHaveBeenCalled()
  })

  it('영상을 저장하지 못하면 기록하지 않고 알린다', async () => {
    const p = phone()
    vi.spyOn(p, 'videoKeep').mockRejectedValue(new Error('공간 없음'))
    setSymptomMedia(null, p)
    const { ctx, me } = await solo()
    const { onBack } = await openS1(ctx, me)
    await tap('S1-photo')
    await tap('S1m-video')
    await press(screen.getByRole('button', { name: '다 골랐어요' }))
    await save()
    expect(screen.getByTestId('S1-media-fail')).toBeTruthy()
    expect(onBack).not.toHaveBeenCalled()
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(0)
  })

  it('예전 동의 문구면 사진은 이 폰에만, 새 문구에 동의하면 서버로', async () => {
    const p = phone()
    const s = server()
    s.state.code = 'SYM0004'
    setSymptomMedia(s.api, p)
    const { ctx, me } = await solo('dana-1.1-2026-12-20')
    await recorded(p, ctx, me, { photo: true })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await waitFor(() => expect(screen.getByTestId('media-photos').textContent).toContain('이 폰에만 있어요'))
    await sendPhotos()
    expect((await p.photosPending()).items).toHaveLength(1)
    await tap('media-photos')
    s.state.code = ''
    await press(await screen.findByRole('button', { name: '사진 보관에 동의' }))
    const last = (await ctx.store.select('consent', { person_id: me }, 'at')).filter((c) => photoTextOk(c.text_version))
    expect(last).toHaveLength(1)
    await act(() => sendPhotos())
    expect(s.photos).toHaveLength(1)
  })

  it('보호자 · 다른 폰: 사진은 보이고 동영상 줄은 없다', async () => {
    const s = server()
    setSymptomMedia(s.api, null) // 옛 APK여도 보기는 된다
    const { ctx, me } = await solo()
    const id = await recorded(phone(), ctx, me, {})
    s.photos.push({ id: newId(), record_id: id })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await tap('media-photos')
    expect(((await screen.findByAltText('아픈 곳 사진 1')) as HTMLImageElement).src).toContain(JPEG)
    expect(screen.queryByTestId('media-video')).toBeNull()
    await press(screen.getByRole('button', { name: '사진 1 지우기' }))
    await tap('media-sure')
    expect(s.photos).toHaveLength(0)
    await waitFor(() => expect(screen.queryByTestId('media-photos')).toBeNull())
  })

  it('동영상 줄: 보기 · 보내기, 영상만 지우면 기록은 남는다', async () => {
    const p = phone()
    const share = vi.spyOn(p, 'videoShare')
    setSymptomMedia(null, p)
    const { ctx, me } = await solo()
    const id = await recorded(p, ctx, me, { video: true })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('media-video')).textContent).toBe('동영상 0:32 · 이 폰에만 있어요')
    await tap('media-video')
    await tap('S1v-share')
    expect(share).toHaveBeenCalledWith({ recordId: id })
    await tap('S1v-delete')
    await tap('media-sure')
    await waitFor(() => expect(screen.queryByTestId('media-video')).toBeNull())
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
  })

  it('길게 누르면 바로 영상만 지우기 물음', async () => {
    const p = phone()
    setSymptomMedia(null, p)
    const { ctx, me } = await solo()
    await recorded(p, ctx, me, { video: true })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    const line = await screen.findByTestId('media-video')
    vi.useFakeTimers()
    fireEvent.pointerDown(line)
    act(() => {
      vi.advanceTimersByTime(700)
    })
    fireEvent.pointerUp(line)
    fireEvent.click(line)
    expect(screen.getByRole('dialog', { name: '영상만 지울까요?' })).toBeTruthy()
  })

  it("갤러리에서 지웠으면 오류 없이 '이 폰에 영상이 없어요'", async () => {
    const p = phone()
    setSymptomMedia(null, p)
    const { ctx, me } = await solo()
    await recorded(p, ctx, me, { video: true })
    ;(await p.videos()).items[0].here = false
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('media-video')).textContent).toBe('이 폰에 영상이 없어요')
    await tap('media-video')
    await tap('S1v-clear')
    await waitFor(() => expect(screen.queryByTestId('media-video')).toBeNull())
  })

  it('X7d 다나 영상: 개수 · 용량 · 한꺼번에 지우기', async () => {
    const p = phone()
    setSymptomMedia(null, p)
    const { ctx, me } = await solo()
    await recorded(p, ctx, me, { video: true })
    renderWith(<DeviceVideos />, ctx, me)
    expect((await screen.findByTestId('X7d-videos')).textContent).toContain('1개 · 9MB')
    await tap('X7d-videos')
    await tap('media-sure')
    await waitFor(() => expect(screen.getByTestId('X7d-videos').textContent).toContain('아직 없어요'))
  })

  it('동의 상태 · 시간 표시', () => {
    const row = (granted: boolean, text_version: string, at: string) => ({
      id: at,
      kind: 'sensitive',
      granted,
      text_version,
      at,
    })
    expect(photoConsent([], 'x')).toBe('ok')
    expect(photoConsent([row(true, 'dana-1.1-2026-12-20', '1')], 'x')).toBe('old')
    expect(photoConsent([row(true, 'dana-1.1', '1'), row(true, 'dana-1.2-2026-12-25-e60', '2')], 'x')).toBe('ok')
    expect(photoConsent([row(true, 'dana-1.2', '1'), row(false, 'dana-1.2', '2')], 'x')).toBe('off')
    expect(clock(60_400)).toBe('1:00')
  })
})
