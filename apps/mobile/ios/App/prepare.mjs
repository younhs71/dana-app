// 화면 묶음(web/dist)과 Capacitor 설정을 아이폰 앱 자리에 넣는다. cap sync 대신 이것만 쓴다:
// 프로젝트를 xcodegen으로 만들어, cap이 고치려는 파일(pbxproj · CapApp-SPM)이 없다.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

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

// 약 알람 소리 두 가지를 셈해서 만든다(남의 소리 파일을 쓰지 않게). 이름은 DanaKit의 RingSound와 같다.
// 아이폰은 30초까지만 받고, 되풀이해 주지 않는다는 말이 있어 28초를 채운다
const RATE = 22_050
const SECONDS = 28
/** notes: [시작 초, 높이 Hz]를 every초마다 되풀이. fade: 울림이 잦아드는 빠르기, shine: 종소리 배음 */
function wav(name, { notes, every, fade, shine }) {
  const n = RATE * SECONDS
  const mix = new Float64Array(n)
  for (let again = 0; again < SECONDS; again += every)
    for (const [from, hz] of notes)
      for (let i = Math.round((again + from) * RATE), t = 0; i < n && t < every; i++, t += 1 / RATE) {
        const bell = shine * Math.sin(2 * Math.PI * hz * 2.76 * t) * Math.exp(-6 * t)
        mix[i] += (Math.sin(2 * Math.PI * hz * t) + bell) * Math.min(1, t * 200) * Math.exp(-fade * t)
      }
  const top = mix.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
  const out = Buffer.alloc(44 + n * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + n * 2, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20) // PCM
  out.writeUInt16LE(1, 22) // 한 줄
  out.writeUInt32LE(RATE, 24)
  out.writeUInt32LE(RATE * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(n * 2, 40)
  mix.forEach((v, i) => out.writeInt16LE(Math.round((v / top) * 29_000), 44 + i * 2))
  writeFileSync(new URL(`App/Sounds/dana-${name}.wav`, here), out)
}
mkdirSync(new URL('App/Sounds/', here), { recursive: true })
wav('bell', { notes: [[0, 1046.5], [0.25, 1318.5], [0.5, 1568], [0.75, 2093]], every: 2.8, fade: 3, shine: 0.5 })
wav('soft', { notes: [[0, 523.3], [0.7, 659.3], [1.4, 784]], every: 4, fade: 1.4, shine: 0.1 })
