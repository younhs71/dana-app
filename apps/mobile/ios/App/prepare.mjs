// 화면 묶음(web/dist)과 Capacitor 설정을 아이폰 앱 자리에 넣는다. cap sync 대신 이것만 쓴다:
// 프로젝트를 xcodegen으로 만들어, cap이 고치려는 파일(pbxproj · CapApp-SPM)이 없다.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const here = new URL('.', import.meta.url)
const web = new URL('../../web/', here)
const read = (path, base) => readFileSync(new URL(path, base), 'utf8')

const core = JSON.parse(read('package.json', web)).dependencies['@capacitor/core']
if (!read('project.yml', here).includes(`exactVersion: ${core} `)) {
  throw new Error(`project.yml의 Capacitor 판이 화면(@capacitor/core ${core})과 달라요`)
}
if (!existsSync(new URL('dist/index.html', web))) throw new Error('web에서 vite build를 먼저 해 주세요')

const to = new URL('App/public', here)
rmSync(to, { recursive: true, force: true })
cpSync(new URL('dist', web), to, { recursive: true })

// 앱이 직접 올리는 DanaCore 말고, npm으로 더한 플러그인의 iOS 클래스 이름
const packageClassList = ['KeyboardPlugin']
const config = JSON.parse(read('capacitor.config.json', web))
writeFileSync(new URL('App/capacitor.config.json', here), JSON.stringify({ ...config, packageClassList }, null, 2))
