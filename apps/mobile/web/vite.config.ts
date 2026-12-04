import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' : 앱 안(로컬 파일)과 서버에서 받은 묶음 폴더 어디서나 열리게
export default defineConfig({ plugins: [react()], base: './' })
