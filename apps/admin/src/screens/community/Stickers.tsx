import { useState } from 'react'
import {
  addSticker,
  getNames,
  getPacks,
  moveSticker,
  savePack,
  setSticker,
  tieName,
  type Names as AllNames,
  type Packs,
  type Sticker,
} from '../../api/communityOps'
import { SortTable } from '../../shell/SortTable'
import { Frame, Line } from './Frame'
import { Said } from './Said'
import { useAct, useLoad } from './shared'

type Act = ReturnType<typeof useAct<Packs>>['act']

/** 파일 → base64(앞머리 'data:…;base64,'를 뗀 것) */
const read = (f: File) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader()
    r.onload = () => done(String(r.result).split(',')[1] ?? '')
    r.onerror = () => fail(r.error)
    r.readAsDataURL(f)
  })

function Pack(props: {
  pack: Packs['packs'][number]
  first: boolean
  last: boolean
  kb: number
  act: Act
  busy: boolean
}) {
  const { pack, act, busy } = props
  const [name, setName] = useState(pack.name)
  const [word, setWord] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const small = (label: string, of: string, job: () => Promise<Packs>, off = false) => (
    <button
      type="button"
      className="a-link a-link-btn"
      aria-label={`${of} ${label}`}
      disabled={busy || off}
      onClick={() => act(job, '바꿨어요.')}
    >
      {label}
    </button>
  )
  const line = (s: Sticker, i: number) => (
    <Line
      key={s.id}
      title={
        <>
          {s.image && <img className="a-sticker" src={s.image} alt="" />} {s.name}
        </>
      }
      sub={[s.face ? '다나 밑그림' : null, s.published ? null : '숨김'].filter(Boolean).join(' · ')}
    >
      {small('위로', s.name, () => moveSticker(s.id, 'sticker', true), i === 0)}
      {small('아래로', s.name, () => moveSticker(s.id, 'sticker', false), i === pack.stickers.length - 1)}
      {small(s.published ? '숨기기' : '보이기', s.name, () => setSticker(s.id, s.name, !s.published))}
    </Line>
  )
  return (
    <section className="a-panel" aria-label={`${pack.name} 묶음`}>
      <div className="a-btns">
        <h2 className="a-h2 a-grow">
          {pack.name} · {pack.stickers.length}개{!pack.published && ' · 숨김'}
        </h2>
        {small('위로', pack.name, () => moveSticker(pack.id, 'pack', true), props.first)}
        {small('아래로', pack.name, () => moveSticker(pack.id, 'pack', false), props.last)}
        {small(pack.published ? '묶음 숨기기' : '묶음 보이기', pack.name, () =>
          savePack(pack.id, pack.name, !pack.published),
        )}
      </div>
      <ol className="a-line-list">{pack.stickers.map(line)}</ol>
      <details>
        <summary>이름 바꾸기 · 그림 더하기</summary>
        <label className="a-field">
          묶음 이름
          <input className="a-input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          type="button"
          className="a-btn-outline a-btn-pad"
          disabled={busy || !name.trim() || name === pack.name}
          onClick={() => act(() => savePack(pack.id, name, pack.published), '바꿨어요.')}
        >
          이름 바꾸기
        </button>
        <label className="a-field">
          그림 이름 (읽어 주는 말)
          <input className="a-input" maxLength={40} value={word} onChange={(e) => setWord(e.target.value)} />
        </label>
        <input
          type="file"
          accept="image/svg+xml,image/png"
          aria-label={`${pack.name}에 더할 그림`}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <span className="a-note">SVG나 PNG, {props.kb}KB까지. 저작권을 확인한 그림만 올려 주세요</span>
        <button
          type="button"
          className="a-btn-dark a-btn-pad"
          disabled={busy || !word.trim() || !file}
          onClick={async () => {
            const job = async () => addSticker(pack.id, { name: word, mime: file!.type, image: await read(file!) })
            if (await act(job, '더했어요. 폰이 다음에 받을 때 보여요.')) setWord('')
          }}
        >
          그림 더하기
        </button>
      </details>
    </section>
  )
}

function Names({ go }: { go: (to: string) => void }) {
  const { data, set, failed } = useLoad(getNames)
  const { busy, msg, error, act } = useAct<AllNames>(set)
  const [to, setTo] = useState<Record<string, string>>({})
  return (
    <section className="a-panel" aria-label="찾는 말로 잇기">
      <h2 className="a-h2">찾는 말로 잇기</h2>
      <span className="a-note">
        목록에 없어 보내온 이름이에요. 있는 병에 이으면 다음부터 그 말로도 찾아지고, 기다리던 사람은 그 병의 요청으로
        옮겨져요. 누가 보냈는지는 안 보여요
      </span>
      {failed && (
        <p className="a-error" role="alert">
          이름을 받지 못했어요
        </p>
      )}
      <Said msg={msg} error={error} />
      <SortTable
        rows={data?.names}
        cols={[
          { label: '보내온 이름', by: (n) => n.name },
          { label: '넣어 달라고', by: (n) => n.count },
          { label: '모임 요청', by: (n) => n.asked },
          { label: '가까운 묶음', by: (n) => n.near },
          { label: '이을 병' },
          { label: '하기' },
        ]}
        empty="기다리는 이름이 없어요"
        emptyClass="a-empty"
      >
        {(n, _i, no) => (
          <tr key={n.key}>
            {no}
            <td>
              {n.name}
              {n.ripe && <span className="a-chip">기준 {data?.name_max}명 넘음</span>}
            </td>
            <td>{n.count}</td>
            <td>{n.asked}</td>
            <td>{n.near ?? '—'}</td>
            <td>
              <select
                className="a-select"
                aria-label={`${n.name} 이을 병`}
                value={to[n.key] ?? ''}
                onChange={(e) => setTo({ ...to, [n.key]: e.target.value })}
              >
                <option value="">고르기</option>
                {data?.conditions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </td>
            <td>
              <button
                type="button"
                className="a-link a-link-btn"
                aria-label={`${n.name} 잇기`}
                disabled={busy || !to[n.key]}
                onClick={() => act(() => tieName(n.key, to[n.key]), '이었어요. 이제 이 말로도 찾아져요.')}
              >
                잇기
              </button>{' '}
              <button
                type="button"
                className="a-link a-link-btn"
                aria-label={`${n.name} 닫기`}
                disabled={busy}
                onClick={() => act(() => tieName(n.key, null), '닫았어요.')}
              >
                닫기
              </button>
            </td>
          </tr>
        )}
      </SortTable>
      <span className="a-note">
        새 병으로 넣으려면{' '}
        <button type="button" className="a-link a-link-btn" onClick={() => go('/community')}>
          병 목록 ›
        </button>
      </span>
    </section>
  )
}

/** ADM-CMA7 이모티콘 · 찾는 말(관리자 와이어프레임 ⑯-7) */
export function Stickers({ go }: { go: (to: string) => void }) {
  const { data, set, failed } = useLoad(getPacks)
  const { busy, msg, error, act } = useAct<Packs>(set)
  const [name, setName] = useState('')
  return (
    <Frame path="/community/stickers" note="이모티콘 묶음과 보내온 병 이름" go={go} failed={failed}>
      <Names go={go} />
      <Said msg={msg} error={error} />
      {data?.packs.map((p, i) => (
        <Pack
          key={`${p.id}-${p.name}`}
          pack={p}
          first={i === 0}
          last={i === data.packs.length - 1}
          kb={data.image_kb}
          act={act}
          busy={busy}
        />
      ))}
      <section className="a-panel" aria-label="새 묶음">
        <div className="a-btns">
          <input
            className="a-input"
            aria-label="새 묶음 이름"
            placeholder="새 묶음 이름"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="button"
            className="a-btn-dark a-btn-pad"
            disabled={busy || !name.trim()}
            onClick={async () => {
              if (await act(() => savePack(null, name, false), '숨긴 채로 만들었어요. 그림을 넣고 보이게 해 주세요.'))
                setName('')
            }}
          >
            묶음 더하기
          </button>
        </div>
      </section>
    </Frame>
  )
}
