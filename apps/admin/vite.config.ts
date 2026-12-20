import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

// 글꼴 CSS(@fontsource)의 옛 woff 대체 파일은 빼고 woff2만 싣는다(지금 브라우저는 모두 woff2 — 이미지 크기 절반)
const woff2Only = (): Plugin => ({
  name: 'dana-woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!/@fontsource[\\/].*\.css$/.test(id)) return null
    return code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, '')
  },
})

// 구조 그래프(온톨로지): docs/ontology의 생성 결과를 /graph/structure.html로 그대로 싣는다(복사본을 커밋하지 않음 — 원본 하나)
const GRAPH_SRC = fileURLToPath(new URL('../../docs/ontology/다나_데이터_약흐름_그래프_v4.0.html', import.meta.url))
const graphFile = (): Plugin => ({
  name: 'dana-structure-graph',
  configureServer(server) {
    server.middlewares.use('/graph/structure.html', (_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(readFileSync(GRAPH_SRC))
    })
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'graph/structure.html', source: readFileSync(GRAPH_SRC) })
  },
})

// 관리자 화면(D-A1 '나'): 같은 서버 컨테이너가 dana-admin 이름의 / 에서 내려준다. 개발 중에는 /admin/api를 로컬 서버로 넘긴다
export default defineConfig({
  plugins: [woff2Only(), graphFile(), react()],
  base: '/',
  server: { proxy: { '/admin/api': 'http://localhost:8000' } },
})
