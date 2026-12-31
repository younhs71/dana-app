// capture.mjs의 `import { chromium } from 'playwright'`만 아이폰 시뮬레이터 조종기(driver.mjs)로 바꿔 끼운다 — capture.mjs는 고치지 않는다
import { registerHooks } from 'node:module'

registerHooks({
  resolve: (name, ctx, next) =>
    name === 'playwright'
      ? { url: new URL('./driver.mjs', import.meta.url).href, shortCircuit: true }
      : next(name, ctx),
})
