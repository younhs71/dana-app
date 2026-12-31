/**
 * 진료 한 장 → PDF(희성님 12/27: 글이 아니라 파일로 저장 · 공유). 화면에 그린 한 장을 그대로 그림으로 옮겨
 * A4 쪽에 나눠 담는다. 새 라이브러리 없이: DOM → SVG foreignObject → 캔버스 → JPEG → 작은 PDF
 */
export interface PdfPage {
  jpeg: Uint8Array
  w: number
  h: number
}

const A4 = { w: 595, h: 842, margin: 24 }

const bytes = (s: string) => new TextEncoder().encode(s)

/** JPEG 쪽들을 A4 PDF 하나로(쪽마다 그림 하나, 너비에 맞춤) */
export function buildPdf(pages: PdfPage[]): Uint8Array {
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const put = (x: Uint8Array | string) => {
    const b = typeof x === 'string' ? bytes(x) : x
    parts.push(b)
    size += b.length
  }
  const obj = (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = size
    put(`${n} 0 obj\n${body}\n`)
    if (stream) {
      put('stream\n')
      put(stream)
      put('\nendstream\n')
    }
    put('endobj\n')
  }
  put('%PDF-1.4\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  const first = (i: number) => 3 + i * 3
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first(i)} 0 R`).join(' ')}] >>`)
  pages.forEach((p, i) => {
    const n = first(i)
    const w = A4.w - A4.margin * 2
    const h = (w * p.h) / p.w
    const draw = bytes(`q ${w} 0 0 ${h.toFixed(2)} ${A4.margin} ${(A4.h - A4.margin - h).toFixed(2)} cm /P Do Q`)
    obj(
      n,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
    )
    obj(n + 1, `<< /Length ${draw.length} >>`, draw)
    obj(
      n + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`,
      p.jpeg,
    )
  })
  const xref = size
  const count = 3 + pages.length * 3
  put(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let n = 1; n < count; n++) put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/**
 * 쪽 나누기: 글 · 그림이 잘리지 않는 곳(safe)에서만 자른다. 큰 덩어리 끝(best)이 쪽의 60%를 넘게 채우면 거기,
 * 아니면 가장 아래 safe. 자를 곳이 없이 한 쪽보다 길면 그 자리에서 자름. total = 마지막 내용의 아래 끝
 */
export function cutPages(safe: number[], total: number, pageH: number, best: number[] = []): [number, number][] {
  const out: [number, number][] = []
  let from = 0
  while (from < total - 1) {
    const limit = from + pageH
    const last = (list: number[], min: number) => Math.max(...list.filter((b) => b > min && b <= limit), from)
    let to = limit >= total ? total : last(best, from + pageH * 0.6)
    if (to <= from) to = last(safe, from)
    if (to <= from) to = Math.min(limit, total)
    out.push([from, to])
    from = to
  }
  return out
}

/** 그림의 한 가로줄: 0 = 글 · 그림이 있음, 1 = 빈 줄(카드 안), 2 = 카드 사이 바탕 */
export type Row = 0 | 1 | 2

/** 그림 점(RGBA)에서 줄마다 무엇인지. 카드 테두리(양옆 20px)는 글로 치지 않는다 */
export function rowsOf(px: Uint8ClampedArray, w: number, h: number): Row[] {
  const lum = (i: number) => (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10
  return Array.from({ length: h }, (_, y): Row => {
    let bg = true
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (x >= 20 && x < w - 20 && lum(i) < 215) return 0
      // 바탕색 = 그림 왼쪽 위 점
      bg &&= Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) < 4
    }
    return bg ? 2 : 1
  })
}

/**
 * 자를 수 있는 곳: 빈 줄이 이어진 곳의 가운데(safe), 카드 사이 바탕의 가운데(best).
 * 소제목처럼 낮은 덩어리(30px 미만) 바로 아래는 뺀다(제목만 앞쪽에 남음). total = 마지막 내용의 아래 끝
 */
export function breaksOf(rows: Row[]): { safe: number[]; best: number[]; total: number } {
  const runs = (test: (r: Row) => boolean) => {
    const out: [number, number][] = []
    for (let y = 0; y < rows.length; y++) {
      if (!test(rows[y])) continue
      const from = y
      while (y + 1 < rows.length && test(rows[y + 1])) y++
      out.push([from, y + 1])
    }
    return out
  }
  const mid = ([a, b]: [number, number]) => Math.floor((a + b) / 2)
  const best: number[] = []
  const heading: [number, number][] = []
  let block = 0
  for (const run of runs((r) => r === 2).filter(([a, b]) => b - a >= 4)) {
    if (run[0] > block && run[0] - block < 30) heading.push(run)
    else best.push(mid(run))
    block = run[1]
  }
  const safe = runs((r) => r !== 0)
    .filter(([a, b]) => b - a >= 4)
    .map(mid)
    .filter((y) => !heading.some(([a, b]) => y >= a - 4 && y < b + 4))
  let last = rows.length - 1
  while (last > 0 && rows[last] === 2) last--
  return { safe, best, total: Math.min(rows.length, last + 9) }
}

export function toBase64(data: Uint8Array): string {
  let s = ''
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(s)
}

const dataUrl = async (url: string) => {
  // 서버가 아니라 앱 안의 파일(글꼴 · 그림)을 읽는다
  // eslint-disable-next-line no-restricted-globals
  const blob = await (await fetch(url)).blob()
  return new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => no(r.error)
    r.readAsDataURL(blob)
  })
}

/** 화면의 모든 CSS. SVG 그림 안에서는 밖의 파일을 못 읽어 글꼴을 data URL로 넣는다 */
async function pageCss(): Promise<string> {
  const rules: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      let text = rule.cssText
      if (text.startsWith('@font-face')) {
        for (const m of [...text.matchAll(/url\("?([^")]+)"?\)/g)]) {
          if (m[1].startsWith('data:')) continue
          text = text.replace(m[0], `url("${await dataUrl(new URL(m[1], sheet.href ?? document.baseURI).href)}")`)
        }
      }
      rules.push(text)
    }
  }
  return rules.join('\n')
}

const load = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => no(new Error('한 장을 그림으로 옮기지 못함'))
    img.src = src
  })

/** el: 화면 밖에 그려 둔 한 장. 돌려줌: PDF 파일 내용 */
export async function elementPdf(el: HTMLElement, scale = 2): Promise<Uint8Array> {
  const w = el.offsetWidth
  // 그림 안 배치가 화면보다 길어질 수 있어(폰 WebView) 넉넉히 잡는다. 남는 바탕은 total에서 잘린다(D-1226-56)
  const h = Math.ceil(el.offsetHeight * 1.5)
  const clone = el.cloneNode(true) as HTMLElement
  for (const img of Array.from(clone.querySelectorAll('img'))) img.src = await dataUrl(img.src)
  clone.classList.add('pdf-paper')
  // SVG 그림 안에는 body가 없어 body 글자 규칙(크기 · 줄 높이)이 빠진다. 지금 계산된 값을 그대로 물려준다
  const cs = getComputedStyle(el)
  for (const k of [
    'font-family',
    'font-size',
    'line-height',
    'letter-spacing',
    'word-break',
    'color',
    '-webkit-text-size-adjust',
  ])
    clone.style.setProperty(k, cs.getPropertyValue(k))
  const xhtml = new XMLSerializer().serializeToString(clone)
  const css = (await pageCss()).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">` +
    `<foreignObject width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${xhtml}</div></foreignObject></svg>`
  const img = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
  // 그림 안 글꼴이 늦게 붙는 WebView가 있어 한 번 숨 고르기
  await img.decode().catch(() => undefined)
  await new Promise((ok) => setTimeout(ok, 100))
  const pageH = Math.floor((w * (A4.h - A4.margin * 2)) / (A4.w - A4.margin * 2))
  // 자를 곳은 옮긴 그림에서 찾는다(그림 안 배치는 화면과 조금 다를 수 있음)
  const all = document.createElement('canvas')
  all.width = w
  all.height = h
  const ag = all.getContext('2d')!
  const paper = cs.backgroundColor || 'white'
  ag.fillStyle = paper
  ag.fillRect(0, 0, w, h)
  ag.drawImage(img, 0, 0, w, h)
  const { safe, best, total } = breaksOf(rowsOf(ag.getImageData(0, 0, w, h).data, w, h))
  const pages = cutPages(safe, total, pageH, best).map(([from, to]) => {
    const canvas = document.createElement('canvas')
    canvas.width = w * scale
    canvas.height = Math.ceil((to - from) * scale)
    const g = canvas.getContext('2d')!
    g.fillStyle = paper
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(img, 0, from * scale, w * scale, (to - from) * scale, 0, 0, canvas.width, canvas.height)
    const b64 = canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
    return { jpeg: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), w: canvas.width, h: canvas.height }
  })
  return buildPdf(pages)
}

/** 폰 공유 창으로 PDF 보내기(아이폰: 파일에 저장도 여기서 고른다). 고르지 않고 닫은 것은 실패가 아니다 */
export async function sharePdf(data: Uint8Array, name: string): Promise<void> {
  const file = new File([data as BlobPart], name, { type: 'application/pdf' })
  await navigator.share({ files: [file] }).catch((e: unknown) => {
    if ((e as Error).name !== 'AbortError') throw e
  })
}
