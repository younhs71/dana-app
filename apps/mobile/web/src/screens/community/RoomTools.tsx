import { useState } from 'react'
import { oftenStickers } from '../../data/community/local'
import type { Tools } from '../../data/community/room'
import { CmIcon, type CmIconName } from '../../ui/community/icons'
import { EmoticonGrid } from '../../ui/community/talk'
import { Chips, TestScope } from '../../ui/kit'
import { stickerOf } from './Flow'
import { CIcon, type ColorIconName } from '../../ui/colorIcons'

export type Panel = 'plus' | 'starters' | 'stickers'
type Tile = { key: string; icon?: CmIconName; color?: ColorIconName; label: string; go?: () => void }

/** 입력창 아래에 열리는 칸(CM5 ＋ · CM5t 시작 문장 · CM5e 이모티콘) */
export function RoomTools(props: {
  panel: Panel
  tools: Tools | null
  stage: number
  open: (p: Panel) => void
  starter: (text: string) => void
  sticker: (id: string) => void
  lived: () => void
  /** 내가 쓴 말을 골라 글로 옮긴다 */
  write: () => void
  /** 부탁할 말을 길게 누르라고 알려 준다 */
  askWrite: () => void
}) {
  const { panel, tools } = props
  if (panel === 'plus') {
    const tiles: Tile[] = [
      { key: 'write', icon: 'up', label: '경험글로\n남기기', go: props.write },
      { key: 'ask', color: 'chat', label: '글로 남겨\n달라고 하기', go: props.askWrite },
      { key: 'starters', color: 'note', label: '시작 문장', go: () => props.open('starters') },
      ...(props.stage >= 2
        ? [{ key: 'lived', color: 'help', label: '먼저 겪은\n분께 묻기', go: props.lived } as Tile]
        : []),
      { key: 'photo', color: 'image', label: '사진' },
      { key: 'file', color: 'doc', label: '파일' },
      { key: 'vote', color: 'chart', label: '투표' },
    ]
    return (
      <TestScope id="CM5">
        <div className="cm-panel cm-tiles">
          {tiles.map((t) => (
            <button key={t.key} data-testid={`CM5-${t.key}`} disabled={!t.go} onClick={t.go}>
              <i>{t.color ? <CIcon name={t.color} className="cic-34" /> : <CmIcon name={t.icon!} size={24} />}</i>
              {t.label}
              {!t.go && <small>나중에</small>}
            </button>
          ))}
        </div>
      </TestScope>
    )
  }
  if (panel === 'starters')
    return (
      <TestScope id="CM5t">
        <div className="cm-panel cm-starters">
          <h2>시작 문장 · 누르면 입력창에 들어가요</h2>
          {tools?.starters.map((t) => (
            <button key={t} data-testid="CM5t-line" onClick={() => props.starter(t)}>
              {t}
            </button>
          ))}
        </div>
      </TestScope>
    )
  return <StickerPanel tools={tools} onPick={props.sticker} />
}

const OFTEN = 'often'
function StickerPanel(props: { tools: Tools | null; onPick: (id: string) => void }) {
  const { tools } = props
  const [often] = useState(oftenStickers)
  const [picked, setPick] = useState<string | null>(null)
  const on = picked ?? tools?.packs[0]?.id ?? OFTEN
  const ids = on === OFTEN ? often : (tools?.packs.find((p) => p.id === on)?.stickers.map((s) => s.id) ?? [])
  const items = ids.flatMap((id) => stickerOf(tools, id) ?? [])
  return (
    <TestScope id="CM5e">
      <div className="cm-panel">
        <Chips
          className="cm-chips cm-packs"
          options={[
            { value: OFTEN, label: '자주 쓰는' },
            ...(tools?.packs ?? []).map((p) => ({ value: p.id, label: p.name })),
          ]}
          value={on}
          onChange={setPick}
        />
        {items.length ? (
          <EmoticonGrid items={items} onPick={(e) => props.onPick(e.id)} />
        ) : (
          <p className="cm-empty">{on === OFTEN ? '보낸 이모티콘이 여기 모여요' : '이모티콘을 받고 있어요'}</p>
        )}
      </div>
    </TestScope>
  )
}
