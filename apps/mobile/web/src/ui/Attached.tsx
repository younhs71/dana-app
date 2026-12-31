import { useState, type ReactNode } from 'react'
import { isPhoto, sizeText, bytesOf } from '../data/attach'
import type { Photo } from '../data/support'
import { useBack } from './back'
import { CIcon } from './colorIcons'

export const srcOf = (p: Photo) => `data:${p.mime};base64,${p.data}`

export function LineSvg(props: { d: string; className?: string }) {
  return (
    <svg className={props.className ?? 'media-icon'} viewBox="0 0 24 24" aria-hidden>
      <path d={props.d} />
    </svg>
  )
}

/** 사진 크게 보기: 누르거나 폰 뒤로 버튼으로 닫는다 */
export function PhotoView(props: { src: string; onClose: () => void }) {
  useBack(() => {
    props.onClose()
    return true
  }, 3)
  return (
    <div
      className="photo-view"
      role="dialog"
      aria-label="사진 크게 보기"
      data-testid="photo-view"
      onClick={props.onClose}
    >
      <img src={props.src} alt="붙인 사진" />
      <button aria-label="닫기" data-testid="photo-view-close" onClick={props.onClose}>
        ×
      </button>
    </div>
  )
}

export function DocChip(props: { name: string; size: number }) {
  return (
    <span className="doc-chip">
      <CIcon name="doc" className="cic-28" />
      <span>
        <b>{props.name}</b>
        <small>{sizeText(props.size)}</small>
      </span>
    </span>
  )
}

/** 보내기 전 붙인 것들(C13a · X12a · X13): 사진은 누르면 크게, ×로 하나씩 뺀다 */
export function Attached(props: { screen: string; list: Photo[]; onChange: (list: Photo[]) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const cut = (i: number, body: ReactNode, what: string) => (
    <span key={`${i}-${props.list[i].data.length}`} className="att">
      {body}
      <button
        className="att-x"
        aria-label={`${what} 빼기`}
        data-testid={`${props.screen}-drop-${i}`}
        onClick={() => props.onChange(props.list.filter((_, j) => j !== i))}
      >
        ×
      </button>
    </span>
  )
  return (
    <>
      <div className="att-list">
        {props.list.map((p, i) =>
          isPhoto(p.mime)
            ? cut(
                i,
                <button
                  className="att-photo"
                  aria-label={`붙인 사진 ${i + 1} 크게 보기`}
                  data-testid={`${props.screen}-photo-${i}`}
                  onClick={() => setOpen(srcOf(p))}
                >
                  <img src={srcOf(p)} alt="" />
                </button>,
                `붙인 사진 ${i + 1}`,
              )
            : cut(i, <DocChip name={p.name ?? '문서'} size={bytesOf(p.data)} />, p.name ?? '문서'),
        )}
      </div>
      {open && <PhotoView src={open} onClose={() => setOpen(null)} />}
    </>
  )
}
