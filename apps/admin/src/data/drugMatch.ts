// ②-2 약 찾기 시험(희성님 12/13 A5 제안 5): 폰의 drugDict.ts를 그대로 돌려 '맞추는 길'을 단계별로 보여 준다.
// 넣어 본 글은 이 화면 안에서만 쓰고 서버로 보내지 않는다.
import {
  CODE_NAME_MIN,
  DrugDict,
  core,
  editRatio,
  key,
  type DictFile,
  type DictRow,
  type Match,
} from '../../../mobile/web/src/data/drugDict'

export type StepState = 'miss' | 'stop' | 'skip' | 'none'
export type Step = { no: string; word: string; state: StepState; note: string }
export type Sibling = { seq: string; name: string; strength: string; canceled: boolean }
export type Trace = {
  steps: Step[]
  hit: Match | null
  siblings: Sibling[]
  /** 폰이 하는 일(MN31 그대로 · MN32 노란 카드 등) */
  phone: { check: boolean; word: string }
  fix: { misread: boolean; mustCheck: boolean }
}

const STRENGTH = /(\d+(?:\.\d+)?)\s*(밀리그램|밀리그람|마이크로그램|밀리리터|mg|mcg|ml|㎎|㎍|㎖|g)/i

export function strengthOf(name: string): string {
  const m = name.match(STRENGTH)
  return m
    ? `${m[1]} ${m[2]
        .replace(/밀리그램|밀리그람|㎎/i, 'mg')
        .replace(/마이크로그램|㎍/, 'mcg')
        .replace(/밀리리터|㎖/, 'ml')}`
    : '—'
}

export class Matcher {
  readonly dict: DrugDict
  private rows: DictRow[]
  private byCore = new Map<string, number[]>()

  constructor(readonly file: DictFile) {
    this.dict = new DrugDict(file)
    this.rows = file.items
    file.items.forEach((r, i) => {
      const c = core(key(r[2] || r[1]))
      const a = this.byCore.get(c)
      if (a) a.push(i)
      else this.byCore.set(c, [i])
    })
  }

  /** 함량을 뺀 이름이 같은 품목(허가 목록, 만료 · 취하 포함) */
  siblings(name: string): Sibling[] {
    return (this.byCore.get(core(key(name))) ?? []).slice(0, 12).map((i) => {
      const r = this.rows[i]
      return { seq: r[0], name: r[2], strength: strengthOf(r[2]), canceled: r[4] === 1 }
    })
  }

  trace(text: string, code?: string): Trace {
    const d = this.dict
    const misread = d.misread(text)
    const hit = misread ? null : d.match(text, code || undefined)
    const sibs = this.siblings(hit?.name ?? text)
    const liveSibs = new Set(sibs.filter((s) => !s.canceled).map((s) => s.name))
    const how = misread ? 'fix' : hit?.how
    const order: { no: string; word: string; hows: string[] }[] = [
      { no: '0', word: "교정표 '오인식 교정' · 읽은 글이 교정표에 있음", hows: ['fix'] },
      { no: '1', word: '보험 코드 · 처방전의 9자리 코드가 사전에 있음', hows: ['code'] },
      { no: '2', word: '이름 키(함량 포함)가 같은 품목', hows: ['exact'] },
      { no: '3', word: '함량 뺀 이름 · 함량 여럿이면 OCR 함량과 같은 것, 모르면 안 맞춤', hows: ['core'] },
      { no: '4·5', word: '잘린 이름 · 한 글자 오인식', hows: ['prefix', 'near'] },
    ]
    let stopped = false
    const ambiguous = !hit && !misread && liveSibs.size > 1
    const steps: Step[] = order.map((o) => {
      if (stopped) return { no: o.no, word: o.word, state: 'skip', note: '가지 않음' }
      if (o.no === '1' && !code) return { no: o.no, word: o.word, state: 'none', note: '코드 없음' }
      if (o.no === '3' && ambiguous) {
        stopped = true
        return { no: o.no, word: o.word, state: 'stop', note: `여기서 멈춤 · 함량 ${liveSibs.size}개라 사람이 고름` }
      }
      if (how && o.hows.includes(how)) {
        stopped = true
        const what = misread ?? hit!
        return { no: o.no, word: `${o.word} → ${what.itemSeq} ${what.name}`, state: 'stop', note: '여기서 멈춤' }
      }
      return { no: o.no, word: o.word, state: 'miss', note: '안 맞음' }
    })

    let check = true
    let word = "못 찾음 · '확인 필요'(MN32 노란 카드에서 이름을 고르거나 적음)"
    const must = !!hit && d.mustCheck(hit.itemSeq)
    const far = hit?.how === 'code' && editRatio(core(key(text)), core(key(hit.name))) < CODE_NAME_MIN
    if (misread) word = `이름은 그대로 · '확인 필요' + '혹시 ${misread.name}?' (교정표)`
    else if (ambiguous) word = `'확인 필요' · 함량 ${liveSibs.size}개 중 고르기(MN32, ER-16)`
    else if (hit && (hit.how === 'near' || far)) word = `이름은 그대로 · '확인 필요' + '혹시 ${hit.name}?'`
    else if (hit && must) word = `${hit.name}로 바꾸고 '확인 필요'(교정표 '늘 확인')`
    else if (hit && hit.canceled) word = `${hit.name} · 만료 · 취하 품목이라 '확인 필요'`
    else if (hit && liveSibs.size > 1)
      word = `${hit.name}로 바꾸고 '확인 필요' · 함량 ${liveSibs.size}개 중 고르기(MN32, ER-16)`
    else if (hit) {
      check = false
      word = `${hit.name} · 확인 없이 확정(MN31)`
    }
    return {
      steps,
      hit: misread ?? hit,
      siblings: sibs,
      phone: { check, word },
      fix: { misread: !!misread, mustCheck: must },
    }
  }
}
