import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' : 앱 안(로컬 파일)과 서버에서 받은 묶음 폴더 어디서나 열리게
// 색 아이콘은 JS에 글자로 넣지 않고 파일로 둔다(화면 묶음 JS 크기 예산)
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { assetsInlineLimit: (file) => (file.includes('/assets/icons/') ? false : undefined) },
})
