/** 문의 · 오류 신고에 붙이는 사진과 문서: 폰에서 줄이고, 받을 수 있는 것인지 미리 본다(명세 v4.122) */
import { setting } from './settings'
import type { Photo } from './support'

const MB = 1024 * 1024
const PHOTO = ['image/jpeg', 'image/png', 'image/webp']
/** 받는 문서. 종류는 이름 끝으로 정하고, 내용은 서버가 한 번 더 본다 */
const DOC: Record<string, string> = {
  pdf: 'application/pdf',
  hwp: 'application/x-hwp',
  hwpx: 'application/hwp+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  csv: 'text/csv',
}

export const isPhoto = (mime: string) => PHOTO.includes(mime)
export const bytesOf = (base64: string) => Math.floor((base64.length * 3) / 4)

/** '1.2MB' · '340KB' */
export function sizeText(bytes: number): string {
  return bytes >= MB / 10 ? `${(bytes / MB).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`
}

const read = (file: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1] ?? '')
    r.onerror = () => no(r.error)
    r.readAsDataURL(file)
  })

/** 사진을 작게(긴 쪽 1280). 줄이지 못했고 너무 크거나 사진이 아니면 null */
export async function shrink(file: File): Promise<Photo | null> {
  try {
    const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(file) : null
    if (bitmap) {
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
      const c = document.createElement('canvas')
      c.width = Math.round(bitmap.width * scale)
      c.height = Math.round(bitmap.height * scale)
      c.getContext('2d')?.drawImage(bitmap, 0, 0, c.width, c.height)
      const url = c.toDataURL('image/jpeg', 0.72)
      if (url.startsWith('data:image/jpeg')) return { mime: 'image/jpeg', data: url.split(',')[1] }
    }
  } catch {
    /* 줄이지 못하면 그대로(크면 뺌) */
  }
  if (file.size > setting('support_photo_mb') * MB || !isPhoto(file.type)) return null
  return { mime: file.type, data: await read(file) }
}

async function take(file: File): Promise<Photo | string> {
  if (file.type.startsWith('image/')) return (await shrink(file)) ?? '이 사진은 붙일 수 없어요'
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  if (!(ext in DOC)) return 'PDF · 한글 · 워드 · 엑셀 · 글 파일만 붙일 수 있어요'
  if (!file.size) return '빈 파일은 붙일 수 없어요'
  if (file.size > setting('support_doc_mb') * MB) return `문서는 ${setting('support_doc_mb')}MB까지 붙일 수 있어요`
  return { mime: DOC[ext], data: await read(file), name: file.name }
}

/** 고른 것을 더한다. 못 붙인 것이 있으면 까닭 한 줄 */
export async function attach(have: Photo[], files: File[]): Promise<{ list: Photo[]; note: string }> {
  const list = [...have]
  let note = ''
  for (const f of files) {
    if (list.length >= setting('support_file_max')) {
      note = `한 번에 ${setting('support_file_max')}개까지 붙일 수 있어요`
      break
    }
    const got = await take(f).catch(() => '이 파일은 읽을 수 없어요')
    if (typeof got === 'string') {
      note = got
      continue
    }
    const total = [...list, got].reduce((n, x) => n + bytesOf(x.data), 0)
    if (total > setting('support_files_mb') * MB) {
      note = `모두 합쳐 ${setting('support_files_mb')}MB까지 보낼 수 있어요`
      continue
    }
    list.push(got)
  }
  return { list, note }
}
