// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deferReconsent, setNoticesApi } from '../data/notices'
import { ConsentAgain, NewsRoom, NoticeList, NoticeView } from '../screens/News'
import { renderWith } from './render'

/** 시나리오 연결 2차(공지 X17 · X17a · 다나 소식 C12 · 다시 동의 X14c의 화면 이동): 예시 글은 견본(?demo) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null
const back = async () => {
  await act(async () => {
    fireEvent.click(screen.getByLabelText('뒤로'))
  })
}
beforeEach(() => window.history.pushState({}, '', '/?demo'))
afterEach(() => {
  setNoticesApi(null)
  window.history.pushState({}, '', '/')
})

describe('공지 · 다나 소식의 화면 이동', () => {
  it('UT-X17-V02: 공지 줄 → X17a 공지 보기(open 호출)', async () => {
    const open = vi.fn()
    renderWith(<NoticeList onBack={vi.fn()} open={open} />)
    await settle()
    fireEvent.click(byId('X17-demo-maint')!)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'demo-maint' }))
  })
  it('UT-X17-V03: 공지 목록의 ‹ → 앞 화면(X1)', async () => {
    const onBack = vi.fn()
    renderWith(<NoticeList onBack={onBack} open={vi.fn()} />)
    await settle()
    await back()
    expect(onBack).toHaveBeenCalled()
  })
  it('UT-X17a-V02: 공지 보기의 ‹ → 앞 화면(X17)', async () => {
    const onBack = vi.fn()
    renderWith(<NoticeView id="demo-maint" onBack={onBack} news={vi.fn()} />)
    await settle()
    await back()
    expect(onBack).toHaveBeenCalled()
  })
  it('UT-X17a-V03: 다나 소식 방 보기 → C12', async () => {
    const news = vi.fn()
    renderWith(<NoticeView id="demo-maint" onBack={vi.fn()} news={news} />)
    await settle()
    fireEvent.click(byId('X17a-news')!)
    expect(news).toHaveBeenCalled()
  })
  it('UT-C12-V02: 자세히 보기 → X17a 공지 보기(notice 호출)', async () => {
    const notice = vi.fn()
    renderWith(<NewsRoom onBack={vi.fn()} notice={notice} list={vi.fn()} go={vi.fn()} />)
    await settle()
    const more = Array.from(document.querySelectorAll('[data-testid^="C12-go-"]')).find((b) =>
      /자세히 보기/.test(b.textContent ?? ''),
    )
    expect(more).toBeTruthy()
    fireEvent.click(more as HTMLElement)
    expect(notice).toHaveBeenCalled()
  })
  it('UT-C12-V04: 지난 공지 모두 → X17', async () => {
    const list = vi.fn()
    renderWith(<NewsRoom onBack={vi.fn()} notice={vi.fn()} list={list} go={vi.fn()} />)
    await settle()
    fireEvent.click(byId('C12-list')!)
    expect(list).toHaveBeenCalled()
  })
  it('UT-C12-V05: 다나 소식 방의 ‹ → 대화 목록(C7)', async () => {
    const onBack = vi.fn()
    renderWith(<NewsRoom onBack={onBack} notice={vi.fn()} list={vi.fn()} go={vi.fn()} />)
    await settle()
    await back()
    expect(onBack).toHaveBeenCalled()
  })
})

describe('X14c 바뀐 약관 다시 동의의 화면 이동', () => {
  const doc = { kind: 'privacy', title: '처리방침', version: '9.9', changes: '가 — 나', url: '' } as never
  it('UT-X14c-V02: 체크 뒤 동의하고 계속 → 하던 화면(onAgree)', async () => {
    const onAgree = vi.fn()
    renderWith(<ConsentAgain doc={doc} onAgree={onAgree} onLater={vi.fn()} full={vi.fn()} />)
    expect((byId('X14c-agree') as HTMLButtonElement).disabled).toBe(true)
    await act(async () => {
      fireEvent.click(byId('X14c-check')!)
    })
    fireEvent.click(byId('X14c-agree')!)
    expect(onAgree).toHaveBeenCalled()
  })
  it('UT-X14c-V03: 나중에 할게요 → 7일 동안 한 번만 미룸(두 번째는 버튼 없음)', async () => {
    const onLater = vi.fn()
    const r = renderWith(<ConsentAgain doc={doc} onAgree={vi.fn()} onLater={onLater} full={vi.fn()} />)
    fireEvent.click(byId('X14c-later')!)
    expect(onLater).toHaveBeenCalled()
    deferReconsent('9.9', Date.now())
    r.unmount()
    renderWith(<ConsentAgain doc={doc} onAgree={vi.fn()} onLater={onLater} full={vi.fn()} />)
    expect(byId('X14c-later')).toBeNull()
  })
  it('UT-X14c-V04: 전체 보기 → X14b(full 호출)', async () => {
    const full = vi.fn()
    renderWith(<ConsentAgain doc={doc} onAgree={vi.fn()} onLater={vi.fn()} full={full} />)
    fireEvent.click(byId('X14c-full')!)
    expect(full).toHaveBeenCalledWith('privacy')
  })
})
