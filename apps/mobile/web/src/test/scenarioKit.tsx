import { memoryPeople } from '../data/people'
import { makeCtx, type Ctx } from './render'

/** 시나리오 시험 도우미: 사람 한 명(본인)을 만들어 둔 메모리 저장소 */
export async function selfCtx(birthYear = 1985, name = '하늘이'): Promise<{ ctx: Ctx; me: string }> {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: name, birth_year: birthYear, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me }
}

export const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms))
