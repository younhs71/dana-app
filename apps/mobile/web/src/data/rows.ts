import type { Row } from '../bridge/core'

/**
 * 폰 DB(SQLite)는 참/거짓을 1/0으로 둔다. 조건에 true를 넘기면 기기에 따라 맞지 않을 수 있어
 * '보이기' 같은 참/거짓 거르기는 화면에서 한다(실기기에서 아픈 곳이 안 보이던 문제).
 */
export const truthy = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true'

/** 보이기가 꺼지지 않은 줄(값이 없으면 보이는 것으로) */
export const shown = (r: Row) =>
  (r.deleted_at === null || r.deleted_at === undefined) &&
  (r.visible === null || r.visible === undefined || truthy(r.visible))
