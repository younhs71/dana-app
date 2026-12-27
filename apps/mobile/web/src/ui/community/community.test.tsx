// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANIMALS, Avatar, CLOTHS, DEFAULT_AVATAR, GROUNDS, HAIRS, MOODS, readAvatar, SKINS } from './Avatar'
import { ActionRow, CheckRow, GroupRow, GroupTabs, NoticeCard, PostCard, RoomHead, type CmPerson } from './parts'
import { Bubble, Composer, ReactionPicker } from './talk'

const css = readFileSync(join(process.cwd(), 'src/ui/community.css'), 'utf8')
const dori: CmPerson = { nickname: '도토리', role: 'family', avatar: DEFAULT_AVATAR }
const noop = () => undefined

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('UT-CM3c-01 캐릭터 그림', () => {
  it('고를 수 있는 모든 색이 토큰으로 있다', () => {
    for (const name of [...ANIMALS, ...SKINS, ...CLOTHS, ...GROUNDS]) expect(css, name).toContain(`--av-${name}:`)
  })
  it('고른 값마다 그림이 다르고, 저장했다 읽어도 같다', () => {
    const all = [
      ...ANIMALS.map((animal) => ({ kind: 'animal', animal, mood: 'smile', ground: 'sky' })),
      ...HAIRS.map((hair) => ({ kind: 'person', hair, skin: 's1', mood: 'smile', cloth: 'blue', ground: 'sky' })),
      ...MOODS.slice(1).map((mood) => ({ kind: 'animal', animal: 'bear', mood, ground: 'sky' })),
    ]
    const drawn = all.map((raw) => {
      const value = readAvatar(JSON.parse(JSON.stringify(raw)))
      expect(value).toEqual(raw)
      const { container, unmount } = render(<Avatar value={value} />)
      const html = container.innerHTML
      unmount()
      return html
    })
    expect(new Set(drawn).size).toBe(all.length)
  })
  it('모르는 값은 기본 그림으로 그린다', () => {
    for (const raw of [null, 'x', {}, { kind: 'animal', animal: 'dragon', mood: 1 }])
      expect(readAvatar(raw)).toEqual(DEFAULT_AVATAR)
    expect(readAvatar({ kind: 'person', hair: 'curly' })).toMatchObject({ hair: 'short', skin: 's2', cloth: 'green' })
  })
  it('이름이 옆에 있으면 읽지 않고, 그림만 있으면 이름을 읽는다', () => {
    const { container } = render(<Avatar value={DEFAULT_AVATAR} />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    render(<Avatar value={DEFAULT_AVATAR} label="내 캐릭터" />)
    expect(screen.getByRole('img', { name: '내 캐릭터' })).toBeTruthy()
  })
})

describe('모임 부품 (UT-C7c-01 · UT-CM9-01)', () => {
  it('방 머리는 이름 · 인원과 찾기 · 저장함 · 방 서랍을 둔다', () => {
    const go = { onBack: vi.fn(), onSearch: vi.fn(), onSaved: vi.fn(), onMenu: vi.fn() }
    render(<RoomHead name="[큰 묶음 1] 환우 모임" total={18} now={4} {...go} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('[큰 묶음 1] 환우 모임')
    expect(screen.getByText('18명 · 지금 4명')).toBeTruthy()
    for (const name of ['뒤로', '찾기', '저장함', '방 서랍']) fireEvent.click(screen.getByRole('button', { name }))
    for (const f of Object.values(go)) expect(f).toHaveBeenCalledTimes(1)
  })
  it('세 탭은 지금 탭 하나만 표시한다', () => {
    const go = vi.fn()
    const { container } = render(<GroupTabs on="posts" go={go} />)
    expect([...container.querySelectorAll('[aria-current]')].map((e) => e.textContent)).toEqual(['경험 나눔'])
    fireEvent.click(screen.getByText('운영팀 안내'))
    expect(go).toHaveBeenCalledWith('notice')
  })
  it('모임 줄은 상태 하나만 보이고, 안 읽은 수가 먼저다', () => {
    const row = (p: Partial<Parameters<typeof GroupRow>[0]>) => {
      const { container, unmount } = render(<GroupRow name="모임" sub="" state="open" onClick={noop} {...p} />)
      const text = container.querySelector('button')!.lastElementChild!.textContent
      unmount()
      return text
    }
    expect(row({ state: 'join' })).toBe('들어가기 ›')
    expect(row({ state: 'joined' })).toBe('들어감')
    expect(row({ state: 'full' })).toBe('꽉 참')
    expect(row({ state: 'open' })).toBe('›')
    expect(row({ state: 'joined', unread: 12 })).toBe('12')
    expect(row({ state: 'joined', unread: 120 })).toBe('99+')
    expect(row({ state: 'joined', unread: 0 })).toBe('들어감')
  })
  it('조건이 된 줄에는 할 일 버튼이 없다', () => {
    const action = { label: '적기', onClick: vi.fn() }
    const { rerender } = render(<CheckRow ok={false} title="태어난 해" action={action} />)
    fireEvent.click(screen.getByText('적기'))
    expect(action.onClick).toHaveBeenCalledTimes(1)
    rerender(<CheckRow ok title="태어난 해" action={action} />)
    expect(screen.queryByText('적기')).toBeNull()
    expect(screen.getByRole('img', { name: '됐어요' })).toBeTruthy()
  })
  it('켜고 끄는 메뉴 줄은 스위치로 읽힌다', () => {
    render(<ActionRow name="alarm" title="알림" checked={false} onClick={noop} />)
    expect(screen.getByRole('switch', { name: '알림' }).getAttribute('aria-checked')).toBe('false')
  })
  it('글 카드는 종류 · 글쓴이 · 태그 · 표시를 보인다', () => {
    const post = {
      kind: 'ask' as const,
      title: '제목',
      author: '봄날',
      role: 'family' as const,
      tags: ['서류'],
      meta: '댓글 5',
    }
    render(<PostCard post={{ ...post, mark: 'solved' }} onClick={noop} />)
    for (const t of ['질문', '봄날 · 가족', '#서류', '댓글 5', '풀렸어요']) expect(screen.getByText(t)).toBeTruthy()
  })
  it('보낼 수 없는 말 안내는 바로 읽어 준다', () => {
    render(<NoticeCard alert>보낼 수 없어요</NoticeCard>)
    expect(screen.getByRole('alert').textContent).toBe('보낼 수 없어요')
  })
})

describe('대화 부품 (UT-CM9-01 · UT-CM9r-01)', () => {
  const bubble = (onHold: () => void) => {
    render(
      <Bubble from={dori} time="10:20" onHold={onHold}>
        첫 입원 때 뭘 챙기셨어요?
      </Bubble>,
    )
    return screen.getByText('첫 입원 때 뭘 챙기셨어요?')
  }
  it('길게 누르면 한 번만 부르고, 짧게 누르거나 밀면 부르지 않는다', () => {
    vi.useFakeTimers()
    const hold = vi.fn()
    const el = bubble(hold)
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10 })
    act(() => void vi.advanceTimersByTime(200))
    fireEvent.pointerUp(el)
    act(() => void vi.advanceTimersByTime(1000))
    fireEvent(el, new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
    fireEvent(el, new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 60 }))
    act(() => void vi.advanceTimersByTime(1000))
    expect(hold).not.toHaveBeenCalled()
    fireEvent.pointerDown(el)
    act(() => void vi.advanceTimersByTime(500))
    fireEvent.contextMenu(el)
    expect(hold).toHaveBeenCalledTimes(1)
  })
  it('길게 누르지 못하는 사람도 숨은 버튼으로 같은 일을 한다', () => {
    const hold = vi.fn()
    bubble(hold)
    fireEvent.click(screen.getByRole('button', { name: '이 말에 할 수 있는 것' }))
    expect(hold).toHaveBeenCalledTimes(1)
  })
  it('내 말에는 이름과 얼굴이 없고, 답글은 원래 말로 간다', () => {
    const quote = { nickname: '도토리', text: '첫 입원 때', onClick: vi.fn() }
    const { container } = render(
      <Bubble time="10:22" quote={quote} reactions={[{ id: 'heart', count: 3 }]}>
        서류를 나눠 갔어요
      </Bubble>,
    )
    expect(container.querySelector('.cm-face, .cm-name')).toBeNull()
    fireEvent.click(screen.getByText('도토리 · 첫 입원 때'))
    expect(quote.onClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '공감해요 3명' })).toBeTruthy()
  })
  it('공감은 한 가지만, 고른 것을 다시 누르면 거둔다', () => {
    const pick = vi.fn()
    render(<ReactionPicker value="heart" onPick={pick} />)
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
    fireEvent.click(screen.getByText('응원해요'))
    fireEvent.click(screen.getByText('공감해요'))
    expect(pick.mock.calls).toEqual([['star'], [null]])
  })
  it('빈 말이나 보내는 중에는 보내기가 꺼지고, 댓글 칸에는 ＋와 이모티콘이 없다', () => {
    const base = { onChange: noop, onSend: vi.fn() }
    const { rerender } = render(<Composer value="  " {...base} />)
    const send = () => screen.getByRole<HTMLButtonElement>('button', { name: '보내기' })
    expect(send().disabled).toBe(true)
    expect(screen.getAllByRole('button')).toHaveLength(1)
    rerender(<Composer value="네" busy {...base} />)
    expect(send().disabled).toBe(true)
    rerender(<Composer value="네" {...base} />)
    fireEvent.click(send())
    expect(base.onSend).toHaveBeenCalledTimes(1)
  })
})

describe('모임 화면 색', () => {
  it('노랑(확인할 값) 토큰을 쓰지 않는다', () => {
    expect(css).not.toMatch(/--(confirm|lemon)/)
  })
})
