// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DanaMediaPlugin } from '../bridge/media'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { clock, memoryPhone, setSymptomMedia, syncMediaNote, writeMediaNote } from '../data/symptomMedia'
import { ChatRoom } from '../screens/ChatRoom'
import { DayRecords, SymptomRecord } from '../screens/Body'
import { DeviceAlbum } from '../screens/SymptomMedia'
import { makeCtx, renderWith, type Ctx } from './render'

/** FR-SYE-006 아픈 곳 사진 · 동영상(서버에 올리지 않고 찍은 폰에만) */
const JPEG = 'QUJD'
const phone = () =>
  memoryPhone((source) =>
    source === 'video' ? { kind: 'video', ms: 32_000, bytes: 9 * 1024 * 1024 } : { kind: 'photo', jpeg: JPEG },
  )

async function solo() {
  const ctx = makeCtx()
  const me = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '하늘이',
    birth_year: 1980,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  await ctx.store.write('symptom_place', { id: newId(), person_id: me, name: '시험곳', sort_order: 99 })
  return { ctx, me }
}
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
  if (what.photo) await p.photoKeep({ id: newId(), recordId: id, jpeg: JPEG })
  return id
}

describe('FR-SYE-006 아픈 곳 사진 · 동영상', () => {
  afterEach(() => {
    vi.useRealTimers()
    setSymptomMedia(null)
  })

  it('UT-S1m-01E: 옛 앱(플러그인 없음)이면 안내만, 기록은 그대로 된다', async () => {
    setSymptomMedia(null)
    const { ctx, me } = await solo()
    const { onBack } = await openS1(ctx, me)
    await tap('S1-photo')
    expect(screen.getByTestId('S1-photo-hint').textContent).toContain('앱을 업데이트하면')
    await save()
    expect(onBack).toHaveBeenCalled()
  })

  it('UT-S1m-02N: 사진 · 동영상을 골라 기록하면 둘 다 이 폰의 앨범에만 간다', async () => {
    const p = phone()
    const fetched = vi.spyOn(globalThis, 'fetch')
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    const { onBack } = await openS1(ctx, me)
    await tap('S1-photo')
    await tap('S1m-photo')
    await tap('S1m-video')
    expect(screen.getByTestId('S1-picked').textContent).toContain('동영상 0:32')
    await press(screen.getByRole('button', { name: '다 골랐어요' }))
    await save()
    expect(onBack).toHaveBeenCalled()
    const rec = (await ctx.store.select('symptom_record', { person_id: me }))[0]
    expect((await p.photos()).items).toMatchObject([{ recordId: rec.id, here: true }])
    expect((await p.videos()).items[0]).toMatchObject({ recordId: rec.id, here: true })
    // 서버로 가는 기록 줄에는 사진 · 동영상이 있다는 사실도 없다
    expect(JSON.stringify(rec)).not.toMatch(/photo|video|media/)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('UT-S1m-03E: 사진은 3장까지 · 고른 것 빼기 · 기록하지 않고 나가면 고르던 영상을 지운다', async () => {
    const p = phone()
    const drop = vi.spyOn(p, 'videoDraftDrop')
    setSymptomMedia(p)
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

  it('UT-S1m-04E: 영상을 저장하지 못하면 기록하지 않고 알린다', async () => {
    const p = phone()
    vi.spyOn(p, 'videoKeep').mockRejectedValue(new Error('공간 없음'))
    setSymptomMedia(p)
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

  it('UT-S1m-05E: 기록을 적지 못하면 방금 앨범에 넣은 것도 되돌린다', async () => {
    const p = phone()
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    await openS1(ctx, me)
    await tap('S1-photo')
    await tap('S1m-photo')
    await press(screen.getByRole('button', { name: '다 골랐어요' }))
    const write = ctx.store.write.bind(ctx.store)
    vi.spyOn(ctx.store, 'write').mockImplementation(async (table, ...rest) => {
      if (table === 'symptom_record') throw new Error('폰 DB')
      return write(table, ...rest)
    })
    const quiet = (e: PromiseRejectionEvent | Error) => ('preventDefault' in e ? e.preventDefault() : undefined)
    process.on('unhandledRejection', quiet)
    await save()
    await waitFor(async () => expect((await p.photos()).items).toEqual([]))
    process.off('unhandledRejection', quiet)
  })

  it('UT-S1m-06N: 다른 폰(보호자)에는 사진 · 동영상 줄이 없다', async () => {
    setSymptomMedia(phone())
    const { ctx, me } = await solo()
    await recorded(phone(), ctx, me, { photo: true, video: true }) // 찍은 폰은 따로
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await screen.findByText(/시험곳/)
    expect(screen.queryByTestId('media-photos')).toBeNull()
    expect(screen.queryByTestId('media-video')).toBeNull()
  })

  it('UT-S1p-01N: 사진 줄: 보기 · 보내기, 사진만 지우면 기록은 남는다', async () => {
    const p = phone()
    const share = vi.spyOn(p, 'photosShare')
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    const id = await recorded(p, ctx, me, { photo: true })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('media-photos')).textContent).toBe('사진 1장 · 이 폰에만')
    await tap('media-photos')
    expect(((await screen.findByAltText('아픈 곳 사진 1')) as HTMLImageElement).src).toContain(JPEG)
    await tap('S1p-share')
    expect(share).toHaveBeenCalledWith({ recordId: id })
    await press(screen.getByRole('button', { name: '사진 1 지우기' }))
    await tap('media-sure')
    await waitFor(() => expect(screen.queryByTestId('media-photos')).toBeNull())
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
  })

  it('UT-S1p-03N: 사진이 두 장이면 한 장씩: ‹ › · 밀기로 넘기고, 보이는 사진만 지운다', async () => {
    const p = phone()
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    const id = await recorded(p, ctx, me, { photo: true })
    await p.photoKeep({ id: 'second', recordId: id, jpeg: JPEG })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    await tap('media-photos')
    expect(screen.getByTestId('S1p-count').textContent).toBe('1 / 2')
    expect(screen.getAllByRole('img', { name: /아픈 곳 사진/ })).toHaveLength(1)
    await press(screen.getByRole('button', { name: '다음 사진' }))
    expect(screen.getByTestId('S1p-count').textContent).toBe('2 / 2')
    const figure = screen.getByTestId('S1p-photo')
    fireEvent.pointerDown(figure, { clientX: 100 })
    fireEvent.pointerUp(figure, { clientX: 200 })
    expect(screen.getByTestId('S1p-count').textContent).toBe('1 / 2')
    fireEvent.pointerDown(figure, { clientX: 200 })
    fireEvent.pointerUp(figure, { clientX: 100 })
    await press(screen.getByRole('button', { name: '사진 2 지우기' }))
    await tap('media-sure')
    await waitFor(() => expect(screen.queryByTestId('S1p-count')).toBeNull())
    expect((await p.photos()).items.map((x) => x.id)).not.toContain('second')
    expect(screen.getByRole('button', { name: '사진 1 지우기' })).toBeTruthy()
  })

  it("UT-S1p-02E: 갤러리에서 사진을 지웠으면 '이 폰에 사진이 없어요'", async () => {
    const p = phone()
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    await recorded(p, ctx, me, { photo: true })
    ;(await p.photos()).items[0].here = false
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('media-photos')).textContent).toBe('이 폰에 사진이 없어요')
    await tap('media-photos')
    await tap('S1p-clear')
    await waitFor(() => expect(screen.queryByTestId('media-photos')).toBeNull())
  })

  it('UT-S1v-01N: 동영상 줄: 보기 · 보내기, 영상만 지우면 기록은 남는다', async () => {
    const p = phone()
    const share = vi.spyOn(p, 'videoShare')
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    const id = await recorded(p, ctx, me, { video: true })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('media-video')).textContent).toBe('동영상 0:32 · 이 폰에만')
    await tap('media-video')
    await tap('S1v-share')
    expect(share).toHaveBeenCalledWith({ recordId: id })
    await tap('S1v-delete')
    await tap('media-sure')
    await waitFor(() => expect(screen.queryByTestId('media-video')).toBeNull())
    expect(await ctx.store.select('symptom_record', { person_id: me })).toHaveLength(1)
  })

  it('UT-S1v-02N: 길게 누르면 바로 영상만 지우기 물음', async () => {
    const p = phone()
    setSymptomMedia(p)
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

  it("UT-S1v-03E: 갤러리에서 지웠으면 오류 없이 '이 폰에 영상이 없어요'", async () => {
    const p = phone()
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    await recorded(p, ctx, me, { video: true })
    ;(await p.videos()).items[0].here = false
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me)
    expect((await screen.findByTestId('media-video')).textContent).toBe('이 폰에 영상이 없어요')
    await tap('media-video')
    await tap('S1v-clear')
    await waitFor(() => expect(screen.queryByTestId('media-video')).toBeNull())
  })

  it('UT-X7dv-01N: X7d 사진 · 영상 삭제: 설명 두 줄 · 한꺼번에 지우기', async () => {
    const p = phone()
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    await recorded(p, ctx, me, { photo: true, video: true })
    renderWith(<DeviceAlbum />, ctx, me)
    expect((await screen.findByTestId('X7d-album')).textContent).toContain(
      '다나 앱에서 저장된 사진 · 영상을 모두 삭제합니다사진 · 영상 위치 : 갤러리 > 다나지우면 못 되살려요. 기록은 남아요',
    )
    await tap('X7d-album')
    await tap('media-sure')
    await waitFor(() => expect(screen.getByTestId('X7d-album').textContent).toContain('아직 없어요'))
  })

  it('시간 표시', () => {
    expect(clock(60_400)).toBe('1:00')
  })

  it('UT-S1p-04N·UT-S1f-01N: 가족 폰에는 「○○ 폰에 있어요」 줄, 찍은 폰에는 보내기 버튼, 지우면 말도 없어진다', async () => {
    const p = phone()
    const share = vi.spyOn(p, 'photosShare')
    setSymptomMedia(p)
    const { ctx, me } = await solo()
    const id = await recorded(p, ctx, me, { photo: true })
    await writeMediaNote(ctx.store, { person: me, me, recordId: id })
    const note = async () => (await ctx.store.select('chat_message', { subject_key: `media:${id}` }))[0]
    expect((await note()).body).toBe('사진 1장')

    const mine = renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
    await screen.findByText(/아픈 곳 기록 · 시험곳/)
    await tap('media-photos-send')
    expect(share).toHaveBeenCalledWith({ recordId: id })
    expect(screen.queryByTestId('media-family')).toBeNull()
    expect(screen.queryByText('사진 1장')).toBeNull()
    mine.unmount()

    setSymptomMedia(phone()) // 가족 폰: 파일이 없다
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, 'guardian', me)
    expect((await screen.findByTestId('media-family')).textContent).toBe('사진 1장 · 하늘이 폰에 있어요')
    expect(screen.queryByTestId('media-photos-send')).toBeNull()
    await tap('media-family')
    expect(screen.getByText(/폰에만 있어요/)).toBeTruthy()

    setSymptomMedia(p)
    await p.photoDelete({ id: (await p.photos()).items[0].id })
    await syncMediaNote(ctx.store, id)
    expect(await note()).toBeUndefined()
  })
})
