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

/** 쪽 나누기: 덩어리(카드 · 머리글)의 아래 끝에서 자른다. 한 덩어리가 한 쪽보다 길면 그 자리에서 자름 */
export function cutPages(bottoms: number[], total: number, pageH: number): [number, number][] {
  const out: [number, number][] = []
  let from = 0
  while (from < total - 1) {
    const limit = from + pageH
    let to = limit >= total ? total : Math.max(...bottoms.filter((b) => b > from && b <= limit), from)
    if (to <= from) to = Math.min(limit, total)
    out.push([from, to])
    from = to
  }
  return out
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
  const h = el.offsetHeight
  const top = el.getBoundingClientRect().top
  const blocks = Array.from(el.querySelectorAll(':scope > *, :scope > .x9 > *'))
  const bottoms = blocks.map((c) => Math.ceil(c.getBoundingClientRect().bottom - top))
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
  const pages = cutPages(bottoms, h, pageH).map(([from, to]) => {
    const canvas = document.createElement('canvas')
    canvas.width = w * scale
    canvas.height = Math.ceil((to - from) * scale)
    const g = canvas.getContext('2d')!
    g.fillStyle = getComputedStyle(document.body).backgroundColor || 'white'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(img, 0, from * scale, w * scale, (to - from) * scale, 0, 0, canvas.width, canvas.height)
    const b64 = canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
    return { jpeg: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), w: canvas.width, h: canvas.height }
  })
  return buildPdf(pages)
}
