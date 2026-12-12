// 화면 코드 표준(개발표준 5장). CI가 `npm run lint`로 돌린다.
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // 서버 호출은 api/client.ts 한곳에서만(경로 검사·토큰·판 머리글을 빠뜨리지 않게)
      'no-restricted-globals': ['error', { name: 'fetch', message: 'api/client.ts의 createApi를 쓰세요' }],
      // 건강정보가 개발자 도구에 남지 않게. 필요하면 lib/log의 함수를 쓴다
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    // 개발·CI용 스크립트(앱에 들어가지 않음)
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }, // page.evaluate 안은 브라우저
  },
  {
    files: ['src/api/client.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
)
