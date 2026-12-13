import react from '@vitejs/plugin-react'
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

// 관리자 화면(D-A1 '나'): 같은 서버 컨테이너가 dana-admin 이름의 / 에서 내려준다. 개발 중에는 /admin/api를 로컬 서버로 넘긴다
export default defineConfig({
  plugins: [woff2Only(), react()],
  base: '/',
  server: { proxy: { '/admin/api': 'http://localhost:8000' } },
})
