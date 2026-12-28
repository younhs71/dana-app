// 화면 캡처용 시험 데이터(가명만, 와이어프레임 v4.2 흐름 ①과 같은 장면). 서버 · 실제 데이터가 아니다.
// 시각: 2026-12-07(월) 12:10 서울 = 03:10Z
const EV = 'dose:5521a0f3-0000-4000-8000-000000000001'
export const DEVICE = '9f3c0000-0000-4000-8000-000000000002'
export const EVENT = EV

export const status = {
  now: '2026-12-07T03:10:00Z',
  server: { ok: true, errors_24h: 2 },
  er14_24h: 0,
  tick: { at: '2026-12-07T03:00:00Z', result: 'ok', error: null, no_record: 1, sc03: 0, sc13: 0 },
  drugs: { result: 'partial', failed: 1, first: { source_word: 'e약은요(easy)', stopped_at: 31, last: 48 } },
  push: { failed: 0, total: 41 },
  sync_lag: { count: 1, upgrade_wait: 0, first: { household: 'H-7Q2', device: 'D-9F', role_word: '환자 폰' } },
  consistency: {
    count: 1,
    first: {
      event_id: EV,
      household: 'H-7Q2',
      device_id: DEVICE,
      device: 'D-9F',
      closed_at: '2026-12-07T00:02:00Z',
      pulled_at: '2026-12-06T23:31:00Z',
    },
  },
  tickets: {
    open: 1,
    first: { ref_no: 'R-1207-03', kind: 'bug', category_word: '기록(record)', photos: 3, urgent: true },
  },
  cost: {
    state: 'ok',
    read_at: '2026-12-07T03:00:00Z',
    actual: 6.4,
    forecast: 9.8,
    currency: 'USD',
    asof: '2026-12-06',
    credit: { amount: 87, on: '2026-12-01' },
  },
  drug_runs: [
    {
      id: 'r1',
      started_at: '2026-12-06T16:00:00Z',
      source: 'easy',
      source_word: 'e약은요(easy)',
      range_from: 1,
      range_to: 30,
      rows: 2920,
      result: 'partial',
      error: 'HTTP 503',
      error_word: '서버가 잠시 멈춤(HTTP 503)',
      last: 48,
      stopped_at: 31,
      run_by: 'schedule',
      can_rerun: true,
    },
    {
      id: 'r2',
      started_at: '2026-12-06T14:00:00Z',
      source: 'item',
      source_word: '허가 목록(item)',
      range_from: 1,
      range_to: 427,
      rows: 42695,
      result: 'ok',
      error: null,
      last: 427,
      stopped_at: null,
      run_by: 'schedule',
      can_rerun: false,
    },
    {
      id: 'r3',
      started_at: '2026-12-06T14:00:00Z',
      source: 'pill',
      source_word: '낱알식별(pill)',
      range_from: 1,
      range_to: 251,
      rows: 25030,
      result: 'ok',
      error: null,
      last: 251,
      stopped_at: null,
      run_by: 'schedule',
      can_rerun: false,
    },
  ],
}

const step = (at, title, sub, state = 'ok', side = 'server', note) => ({
  at,
  title,
  sub,
  state,
  side,
  ...(note ? { note } : {}),
})
export const event = {
  event_id: EV,
  alias: 'dose:O-5521',
  alias_word: '약 물음(dose) O-5521',
  kind_word: '약 물음(dose)',
  household: 'H-7Q2',
  date: '12/7',
  slot_word: '아침',
  person: 'P-41A',
  scenario: 'S7 → SC10',
  scenario_word: '약 기록 없음 알림(S7) → 가족이 대신 적어서 닫힘(SC10)',
  counts: { ok: 6, break: 1, unknown: 1 },
  steps: [
    step('2026-12-06T23:30:00Z', '회차 예정 생성', '서버 · 복용 기록(dose_occurrence) · 예정 08:30'),
    step(
      '2026-12-06T23:30:00Z',
      '환자 폰 잠금 화면 알람(K2L)',
      '폰 · 알람 울림 보고 없음 (파일럿 전에는 수집 안 함)',
      'unknown',
      'phone',
    ),
    step(
      '2026-12-07T00:00:00Z',
      '정기 점검(tick): 기록 없음 → 보호자 알림(S7) · 예정보다 늦게 알림 0분',
      '서버 · 작업 실행(job_run) 3381a0b2',
      'ok',
      'server',
      '20분마다 점검해서 최대 20분 늦을 수 있음',
    ),
    step(
      '2026-12-07T00:00:01Z',
      '푸시(FCM) 접수 → 보호자 폰 D-3K',
      '서버 · 푸시 기록(push_log) 접수됨(ok) (접수까지만 보임)',
    ),
    step(
      '2026-12-07T00:02:00Z',
      '보호자 대신 적기 저장 (먹였어요)',
      '서버 · 보호자(guardian) 쪽에서 적음 · 순번(seq) 1207',
    ),
    step(
      '2026-12-07T00:02:00Z',
      '환자 쪽 열린 물음 조용히 닫음 + 대신 적음 한 줄(SC10)',
      '서버 · 기록 저장 뒤 바로(after_write) · 물음 조용히 닫힘(closed_silent) · 순번(seq) 1208',
    ),
    step(
      null,
      '환자 폰(D-9F)이 순번 1208까지 받아 감',
      '서버 · 12:10 현재 받아 간 순번(last_pull_seq) 1199에서 멈춤',
      'break',
    ),
    step('2026-12-07T00:22:00Z', '푸시(FCM) 재신호 → D-9F', '서버 · 푸시 기록(push_log) 접수됨(ok) (접수까지만 보임)'),
  ],
  judgement: '서버 처리(①~⑥)는 정상이에요. ⑦ 환자 폰(D-9F)이 순번 1208까지 받아 감에서 끊겼어요.',
  causes: [
    '푸시(FCM)는 접수됐지만 폰이 깨지 않음: 배터리 제한. 이 사람에게 배터리 안내(SC12) 카드가 12/3에 나갔어요',
    '폰 인터넷 끊김 (확인할 데이터 없음)',
    '설계 빈틈: 예약 알람이 울리기 전에 서버를 확인하지 않음',
  ],
  device_id: DEVICE,
  device: 'D-9F',
}

// 감사 줄: 저장된 코드(action · target)와 서버가 붙인 한글을 같이
const ACTION = {
  improve_register: '개선 등록(improve_register)',
  scenario_reset: '배터리 안내 다시 허용(scenario_reset)',
  resync: '동기화 신호 다시 보내기(resync)',
  event_view: '사건 열람(event_view)',
}
const row = (at, action, target, reason, result = 'ok') => ({
  at,
  who: '운영자 A',
  role_word: '기술운영',
  action,
  action_word: ACTION[action],
  target,
  target_word: target.replace('dose:', '약 물음(dose) '),
  reason,
  reason_word: reason,
  result,
})
export const device = {
  device_id: DEVICE,
  device: 'D-9F',
  role_word: '환자 폰',
  person_id: '41a00000-0000-4000-8000-000000000003',
  person: 'P-41A',
  household: 'H-7Q2',
  revoked: false,
  has_push: true,
  last_pull_seq: 1244,
  last_pull_at: '2026-12-07T03:15:00Z',
  audit: [
    row('2026-12-07T03:16:00Z', 'improve_register', 'dose:O-5521', '예약 알람 전 확인 없음'),
    row('2026-12-07T03:15:00Z', 'scenario_reset', 'P-41A', '폰이 깨지 않음'),
    row('2026-12-07T03:14:00Z', 'resync', 'D-9F', '닫힌 물음 미반영'),
    row('2026-12-07T03:10:00Z', 'event_view', 'dose:O-5521', '상태판 정합성 점검'),
  ],
}

export const history = {
  now: '2026-12-07T03:10:00Z',
  events: [
    {
      event_id: EV,
      alias: 'dose:O-5521',
      alias_word: '약 물음(dose) O-5521',
      household: 'H-7Q2',
      first_at: '2026-12-07T00:00:00Z',
      last_at: '2026-12-07T00:22:00Z',
      steps: 6,
      broken: true,
    },
    {
      event_id: 'dose:b2',
      alias: 'dose:O-B2C4',
      alias_word: '약 물음(dose) O-B2C4',
      household: 'H-K3M',
      first_at: '2026-12-06T10:00:00Z',
      last_at: '2026-12-06T10:05:00Z',
      steps: 3,
      broken: false,
    },
  ],
  jobs: [
    {
      id: 'j1',
      job: 'tick',
      job_word: '정기 점검(tick)',
      source: null,
      source_word: null,
      started_at: '2026-12-07T03:00:00Z',
      result: 'ok',
      error: null,
      error_word: null,
      run_by: 'schedule',
      summary: { no_record: 1, sc03: 0, sc13: 0 },
    },
    {
      id: 'j2',
      job: 'drugs',
      job_word: '약 배치(drugs)',
      source: 'easy',
      source_word: 'e약은요(easy)',
      started_at: '2026-12-06T16:00:00Z',
      result: 'partial',
      error: 'HTTP 503',
      error_word: '서버가 잠시 멈춤(HTTP 503)',
      run_by: 'schedule',
      summary: {},
    },
  ],
  push_failures: [
    {
      at: '2026-12-06T22:10:00Z',
      device: 'D-B2',
      kind: 'sync',
      kind_word: '동기화 신호(sync)',
      reason: 'HTTP 404 UNREGISTERED',
      reason_word: '앱이 지워졌거나 푸시 주소가 바뀜(HTTP 404 UNREGISTERED)',
      event: null,
    },
  ],
  errors: [
    {
      hour: '2026-12-07T01:00:00Z',
      code: '500',
      code_word: '서버 안 오류(500)',
      route: '/v1/sync',
      route_word: '동기화(/v1/sync)',
      count: 2,
    },
  ],
}

// ── A3 가족 · 기기(F1-1 · N6): 와이어프레임 v4.2 ①-1 · ⑥-2 예시 그대로(가명) ──
export const HOUSEHOLD = 'H-7Q2'
const GUARD_DEV = '3a7d0000-0000-4000-8000-000000000001'
export const households = {
  q: '',
  items: [
    { household: 'H-7Q2', people_count: 2, device_count: 2, last_seen_at: '2026-12-07T03:05:00Z', lagging: true },
    { household: 'H-4MC', people_count: 3, device_count: 3, last_seen_at: '2026-12-07T02:58:00Z', lagging: false },
  ],
}
export const household = {
  household: 'H-7Q2',
  people_count: 2,
  device_count: 2,
  people: [
    {
      person: 'P-41A',
      role_word: '환자',
      relation: 'child',
      relation_word: '아이(child)',
      permission: '—',
      consent: '같이 보기 · 민감정보 · 국외 이전 (법정대리인, 문구 dana-1.0)',
      account: 'ha***@example.com',
    },
    {
      person: 'P-41B',
      role_word: '보호자',
      relation: 'parent',
      relation_word: '부모(parent)',
      permission: '대신 적기 켬(manage)',
      consent: '보호자 열람 ④',
      account: null,
    },
  ],
  devices: [
    {
      device_id: GUARD_DEV,
      device: 'D-3A',
      person: 'P-41B',
      role_word: '보호자 폰',
      app_version: 'n3.w41.b3',
      app_word: '앱 3판 · 화면 41판(n3.w41.b3)',
      last_seen_at: '2026-12-07T03:05:00Z',
      last_pull_seq: 1240,
      last_pull_at: '2026-12-07T03:05:00Z',
      queue: '미확인',
      moving_until: null,
      alarm: { push: true, notify: true, exact: true, next: null, at: '2026-12-07T03:05:00Z' },
      pushes: [{ at: '2026-12-07T00:00:00Z', ok: true }],
      revoked: false,
      revoked_at: null,
      revoke_reason: null,
      revoke_word: null,
      lagging: false,
    },
    {
      device_id: DEVICE,
      device: 'D-9F',
      person: 'P-41A',
      role_word: '환자 폰 (아이)',
      app_version: 'n3.w41.b3',
      app_word: '앱 3판 · 화면 41판(n3.w41.b3)',
      last_seen_at: '2026-12-06T23:31:00Z',
      last_pull_seq: 1199,
      last_pull_at: '2026-12-06T23:31:00Z',
      queue: '미확인',
      moving_until: null,
      alarm: { push: true, notify: false, exact: true, next: false, at: '2026-12-06T23:31:00Z' },
      pushes: [
        { at: '2026-12-07T00:02:00Z', ok: true },
        { at: '2026-12-07T00:22:00Z', ok: true },
      ],
      revoked: false,
      revoked_at: null,
      revoke_reason: null,
      revoke_word: null,
      lagging: true,
    },
  ],
  invites: [
    {
      created_at: '2026-12-02T11:10:00Z',
      role_word: '환자 폰(patient_phone)',
      method: '링크 (7일 · 1회) · 6자리 코드 (10분)',
      status: 'used',
      status_word: '사용됨(used)',
      used_at: '2026-12-02T11:14:00Z',
      used_device: 'D-9F',
    },
    {
      created_at: '2026-12-05T10:40:00Z',
      role_word: '보호자 폰(guardian_phone)',
      method: '링크 (7일 · 1회) · 6자리 코드 (10분)',
      status: 'expired',
      status_word: '만료(expired)',
      used_at: null,
      used_device: null,
    },
  ],
  banner: {
    device: 'D-9F',
    device_id: DEVICE,
    role_word: '환자 폰',
    pulled_at: '2026-12-06T23:31:00Z',
    closed_at: '2026-12-07T00:02:00Z',
    seq: 1208,
    event_id: EV,
  },
  audit: [row('2026-12-07T03:14:00Z', 'resync', 'D-9F', '닫힌 물음 미반영')],
}
const doneRow = {
  id: 't-1',
  at: '2026-12-03T12:10:00Z',
  method: 'code',
  method_word: '번호(O03a) · 24시간 · 1회',
  person: 'P-41A',
  from_device: 'D-1C 환자 폰',
  to_device: 'D-9F 환자 폰',
  status: 'used',
  result: '완료 · 예전 폰 로그아웃 → 앱 O00r',
  ref_ticket: null,
  step1: null,
  step2: null,
  step2_after: null,
  review_needed: false,
  reviewed: null,
}
const people = [
  { person_id: 'p-41a', person: 'P-41A', device: 'D-9F', role_word: '환자 폰', revoked: false },
  { person_id: 'p-41b', person: 'P-41B', device: 'D-3A', role_word: '보호자 폰', revoked: false },
]
export const transfers = { household: 'H-7Q2', items: [doneRow], people, admins: 1 }
// WDR-2: 모든 가구의 방법별 결과와 멈춘 옮기기(지어낸 수)
export const transferSummary = {
  days: 30,
  methods: [
    { method: 'qr', method_word: 'QR', done: 6, moving: 1, failed: 0 },
    { method: 'code', method_word: '번호', done: 4, moving: 0, failed: 1 },
    { method: 'family', method_word: '가족 도움', done: 2, moving: 0, failed: 1 },
    { method: 'account', method_word: '계정 로그인', done: 5, moving: 0, failed: 0 },
  ],
  stuck: [
    {
      ...doneRow,
      id: 't-3',
      at: '2026-12-06T09:10:00Z',
      method: 'code',
      method_word: '번호',
      status: 'failed',
      result: '받은 뒤 24시간 안에 마치지 않음 · 이전 폰은 그대로',
      household: 'H-7Q2',
    },
  ],
}
export const transfersPending = {
  household: 'H-7Q2',
  items: [
    {
      id: 't-2',
      at: '2026-12-07T02:20:00Z',
      method: 'manual',
      method_word: '수동(운영자) · 문의 Q-1207-02',
      person: 'P-41A',
      from_device: 'D-9F 환자 폰 (없음 · 분실)',
      to_device: null,
      status: 'pending',
      result: '2단계 승인 대기',
      ref_ticket: 'Q-1207-02',
      step1: { by: '운영자 A', at: '2026-12-07T02:20:00Z' },
      step2: null,
      step2_after: '2026-12-07T02:30:00Z',
      review_needed: false,
      reviewed: null,
    },
    doneRow,
  ],
  people,
  admins: 1,
}
export const ticketCheck = { household_ok: true, permission_ok: true, sender: 'P-41B' }

/** 모임 화면(COM-1 · COM-5)의 답: 주소 끝말로 고른다. 이름은 모두 자리 표시 */
export function communityAnswer(url, lists, ops) {
  const path = new URL(url).pathname.split('/community/')[1] ?? ''
  if (path.endsWith('/codes')) return lists.codes
  if (path === 'conditions') return lists.lists
  if (path === 'guard') return lists.guard
  if (path.endsWith('/messages')) return ops.words
  if (path.startsWith('cases/')) return ops.case
  return ops[path] ?? {}
}
