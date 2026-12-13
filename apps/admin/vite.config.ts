import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 관리자 화면(D-A1 '나'): 같은 서버 컨테이너가 dana-admin 이름의 / 에서 내려준다. 개발 중에는 /admin/api를 로컬 서버로 넘긴다
export default defineConfig({
  plugins: [react()],
  base: '/',
  server: { proxy: { '/admin/api': 'http://localhost:8000' } },
})
