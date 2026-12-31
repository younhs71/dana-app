import { registerPlugin } from '@capacitor/core'

/**
 * 폰 기능 플러그인(브리지 2판). 안드로이드: com/yoonmaru/dana/bridge/DanaCorePlugin.kt
 * 메서드를 더하거나 바꾸면 BRIDGE_LEVEL(양쪽)을 올린다 → CI가 APK를 만든다.
 */
/** 폰 DB 한 줄(서버 JSON 형식: 시각은 UTC ISO, 참거짓은 boolean) */
export type Row = Record<string, unknown> & { id: string }

/** 그날 회차(계산값) + 기록 상태 */
export interface Dose {
  id: string
  scheduleId: string
  bundleId: string
  slot: 'before_breakfast' | 'morning' | 'lunch' | 'dinner' | 'bedtime' | null
  plannedAt: string
  quiet: boolean
  status: 'taken' | 'not_taken' | 'postponed' | 'no_record' | null
  movedAt: string | null
  /** 화면에서만: 같은 시각이라 한 회차로 보이는 회차들(자기 포함, data/twins.ts) */
  twins?: Dose[]
}

export type LocalKey =
  | 'capture_block'
  | 'ring'
  | 'pre_min'
  | 'again_min'
  | 'family_phones'
  | 'seen_news'
  | 'seen_help'
  | 'seen_club'
  | 'elder'
  /** 아이폰만: 약 알람 소리(basic · bell · soft) */
  | 'ring_sound'

export interface DanaCorePlugin {
  /** 네이티브 판·화면 판·브리지 판 */
  /** tts: 이 APK에 speak가 있음(덧붙인 기능은 브리지 판 대신 이 표시로 확인) */
  /** wipe: 사람이 지워지면 동기화가 폰 사본을 비움(1.5, 새 APK부터) */
  appInfo(): Promise<{
    native: number
    web: number
    bridge: number
    tts?: boolean
    wipe?: boolean
    fullscreen?: boolean
    lock?: boolean
    share?: boolean
    /** 구앱 설정 반영(Q-45) — 새 APK부터. 없으면 화면은 그 줄을 숨기거나 기본값으로 */
    secure?: boolean
    local?: boolean
    ring?: boolean
    shareText?: boolean
    /** pdfFile()이 있는 APK */
    pdf?: boolean
    update?: boolean
    /** D-107: updateState()가 있는 APK */
    updateState?: boolean
    /** 화면 캡처 막기 처음 값(빌드 설정: 가족용 · 파일럿 false, 정식 true) */
    captureBlockDefault?: boolean
    /** 앱 추천 링크(빌드 설정) */
    storeUrl?: string
    /** 개발 빌드인지(시험 채널 같은 개발용 줄을 보일지) */
    debug?: boolean
    /** B2: scanQr()가 있는 APK(없으면 'QR 찍기' 버튼을 숨기고 번호로) */
    scanQr?: boolean
    /** B3: readImage()가 있는 APK(없으면 MN1c는 폰 카메라 앱 · 사진첩은 한 장씩 readPhoto) */
    readImage?: boolean
    /** B3: lockAlarm()이 있는 APK(잠금 화면 위 약 알림 → N2 전체화면 알람) */
    lockAlarm?: boolean
    /** IDN-2(5판): 웹 클라이언트 ID가 든 APK라 Google 계정 고르기(accountSignIn)를 쓸 수 있음 */
    account?: boolean
    /** 카카오 앱 키가 든 APK라 kakaoSignIn · kakaoUnlink를 쓸 수 있음(shareText의 to도 이 APK부터) */
    kakao?: boolean
    /** 아이폰: Apple 로그인(appleSignIn)을 쓸 수 있음(애플 등록 뒤) */
    apple?: boolean
    /** IDN-2(5판): 토큰을 잃어도 사본 · 안 보낸 기록을 지우지 않음(syncNow().lost) */
    lostGuard?: boolean
    /** 카카오계정 창에서 비밀번호를 다시 묻는 kakaoReauth가 있는 APK */
    kakaoReauth?: boolean
    /** 풀린 까닭 released() · releasedSeen()이 있는 APK */
    released?: boolean
    /** WDR-2: 두 단계 옮기기(마칠 때까지 받기만 하고 알람을 걸지 않음) · nextAlarm · moveArm · syncNow().moving이 있는 APK */
    twoStep?: boolean
  }>
  /** FR-PLT-004 화면 캡처 막기(appInfo().secure일 때만): 이 폰에 저장하고 바로 적용 */
  setSecure(options: { on: boolean }): Promise<{ on: boolean }>
  /** 이 폰에만 두는 설정(appInfo().local일 때만, 서버로 보내지 않음): capture_block · ring · pre_min · again_min · family_phones */
  localGet(options: { key: LocalKey }): Promise<{ value: string | null }>
  /**
   * 알람 설정(ring · pre_min · again_min · elder)을 쓰면 폰이 앞으로의 알람을 다시 건다.
   * elder: 이 폰이 어르신 화면인지(1 · 0) — 알람이 단추와 다시 여쭤보기를 맞추는 데만 쓴다
   */
  localSet(options: { key: LocalKey; value: string }): Promise<{ ok: boolean }>
  /** FR-NTF-014 지금 울리는 방식 채널의 폰 설정 화면(appInfo().ring일 때만) */
  openChannelSettings(): Promise<void>
  /**
   * FR-PLT-009 글을 폰 공유 창으로(appInfo().shareText일 때만).
   * to: 'kakaotalk'이면 카카오톡이 바로 열린다. 카카오톡이 없거나 옛 APK면 공유 창 그대로
   */
  shareText(options: { text: string; to?: 'kakaotalk' }): Promise<void>
  /** FR-PLT-005 업데이트 확인(appInfo().update일 때만): 새 화면 묶음이 있으면 받아 둠 */
  checkUpdate(): Promise<{
    web: number
    pending: number
    latestWeb: number
    minNative: number
    native: number
    updateNative: boolean
    /** D-107: 서버가 426(또는 update_native)을 줌 — 화면은 X14a */
    updateRequired?: boolean
  }>
  /** D-107: 앱 켤 때 판 확인 · 동기화에서 426을 받은 적이 있는지 */
  updateState(): Promise<{ required: boolean }>
  /** 받아 둔 화면 묶음으로 다시 열기 */
  restart(): Promise<void>
  /** 앱 잠금 풀기(appInfo().lock일 때만): 지문, 안 되면 패턴·PIN. reason 'none'이면 폰에 화면 잠금이 없음 */
  unlock(): Promise<{ ok: boolean; reason?: string }>
  /** 글을 파일로 폰 공유 창에(appInfo().share일 때만) */
  shareFile(options: { text: string; name: string; mime: string }): Promise<void>
  /** 진료 한 장 PDF(appInfo().pdf일 때만): save = 폰 '다운로드'에, share = 파일로 공유 창에 */
  pdfFile(options: { data: string; name: string; action: 'save' | 'share' }): Promise<void>
  /** ♪ 여남이 목소리: 폰 안 음성 엔진으로 읽기(appInfo().tts일 때만) */
  speak(options: { text: string }): Promise<void>
  /** 기기 토큰(Keystore 보관). 없거나 refresh면 기기 등록 후 새로 받는다. 화면은 메모리에만 둔다 */
  getToken(options: { refresh: boolean; stale?: string | null }): Promise<{ token: string | null }>
  /** 새 화면 묶음이 제대로 떴다는 신호(안 오면 다음 실행 때 앞 화면으로 되돌림) */
  webReady(): Promise<void>

  // ── 2판 ──
  /** 폰 DB 읽기(표·열은 정해진 것만). where는 같음 조건, orderBy는 "열" 또는 "열 desc" */
  /** first(dbSelect · doses · doseAnswer): 약 알람 화면. 뒤 화면의 읽기를 기다리지 않는 다른 줄에서 한다(옛 APK는 무시) */
  dbSelect(options: {
    table: string
    where?: Record<string, unknown>
    orderBy?: string
    limit?: number
    first?: boolean
  }): Promise<{
    rows: Row[]
  }>
  /** 폰 DB 쓰기: 바로 저장하고 서버로 보낼 줄에 넣는다(화면은 서버를 기다리지 않는다) */
  dbWrite(options: { table: string; row: Partial<Row>; delete?: boolean }): Promise<{ id: string }>
  /** 보내기·받기 한 바퀴 */
  /** held: 동의 없음으로 보관한 줄 수(설계 v4.1 R-08, 새 APK만) */
  /** lost: 토큰을 잃어 받기를 멈춘 폰이면 잃은 사람 id · kept: 다른 사람이 되기 전 안 보낸 기록 보관 줄 수(IDN-2, 5판 APK만) */
  /** moving: 옮기는 중인 새 폰 · moveAsk: 이 이전 폰이 답할 물음(appInfo().twoStep인 APK만). full: 옮기는 중이면 처음부터 다시 받기 */
  syncNow(options?: { full?: boolean }): Promise<{
    ok: boolean
    held?: number
    me?: string | null
    lost?: string | null
    kept?: number
    moving?: boolean
    moveAsk?: string | null
  }>
  /** 그날 회차. date(YYYY-MM-DD) 없으면 오늘, personId 없으면 이 폰의 사람 */
  doses(options?: { date?: string; personId?: string; first?: boolean }): Promise<{ doses: Dose[] }>
  /** 복용 결과: 먹었어요 · 안 먹어요 · 조금 있다가(minutes) */
  doseAnswer(options: {
    occurrenceId: string
    answer: 'taken' | 'not_taken' | 'later'
    takenAt?: string
    minutes?: number
    /** 이 폰의 사람이 아니면 보호자가 대신 적기(entered_via=guardian) */
    personId?: string
    first?: boolean
  }): Promise<{ ok: boolean }>
  /** 알림·정확한 알람 권한 상태 */
  /** L3: 초대 링크(https://dana.yoonmaru.com/i/…)로 열렸으면 그 토큰. 한 번 읽으면 비움 */
  pendingLink(): Promise<{ token: string | null }>
  /** B3 N2: 잠금 화면 위 약 알림으로 열렸으면 그 회차 id(한 번만) */
  /** 회차 id, 다시 여쭤보기(E2rL)면 'recheck:{기록}:{차례}' */
  lockAlarm(): Promise<{ occurrenceId: string | null }>
  /** 잠금 화면 위 알람이 닫힘 → 잠겨 있으면 앱을 뒤로(옛 APK엔 없음) */
  leaveLock(): Promise<void>
  /**
   * L4: 약봉투 사진 → 글 줄(폰 안에서만 읽음).
   * 사진은 askNano·dropPhoto를 부를 때까지만 앱 안 캐시에 둔다
   */
  readPhoto(options: { source?: 'camera' | 'gallery' }): Promise<{
    cancelled: boolean
    lines: { text: string; x: number; y: number; h: number }[]
  }>
  /** B3 MN1c · 사진첩 여러 장: 화면이 찍은(고른) JPEG 한 장(data URL 또는 base64)을 폰 안에서 읽는다 */
  readImage(options: { jpeg: string }): Promise<{
    cancelled: boolean
    lines: { text: string; x: number; y: number; h: number }[]
  }>
  /** 약 이름을 못 찾은 사진만: 기기 안 Gemini Nano로 한 번 더 읽기(Nano 없는 폰은 unavailable). 끝나면 사진 지움 */
  askNano(): Promise<{ unavailable: boolean; text?: string | null }>
  /** 사진 읽기가 끝났으면 사진을 지운다 */
  dropPhoto(): Promise<void>
  /** B2 QR 찍기(appInfo().scanQr가 있는 APK만). 글만 돌려준다. errorCode: 스캐너 오류 번호(새 APK부터) */
  scanQr(): Promise<{ text?: string; cancelled?: boolean; error?: string; errorCode?: number }>
  // ── 5판(IDN-2) ──
  /**
   * Google 계정 고르기(appInfo().account일 때만): 폰의 Google 계정 중 하나를 고르는 창 → Google ID 토큰.
   * 화면은 idToken을 본문으로 /v1/identity/google · /v1/identity/restore/preview에 보낸다(저장하지 않음).
   * reason: not_ready(클라이언트 ID 없는 APK) · cancel(사용자가 닫음) · none(계정 없음) · error(서명 불일치 등)
   */
  accountSignIn(options?: { nonce?: string }): Promise<{ idToken: string | null; reason: AccountReason | null }>
  /** 전에 허락한 계정이 하나면 묻지 않고 토큰(스플래시 자동 알아채기). 없으면 reason none */
  accountSilent(options?: { nonce?: string }): Promise<{ idToken: string | null; reason: AccountReason | null }>
  /** 카카오 로그인(appInfo().kakao일 때만): 카카오톡, 없으면 카카오계정 화면 → 카카오 ID 토큰. 까닭은 accountSignIn과 같음 */
  kakaoSignIn(options?: { nonce?: string }): Promise<{ idToken: string | null; reason: AccountReason | null }>
  /** 카카오 쪽 연결 끊기(카카오톡 '연결된 서비스'에서 사라짐) */
  kakaoUnlink(): Promise<void>
  /** 카카오계정 창에서 비밀번호를 다시 확인(appInfo().kakaoReauth일 때만). 돌려주는 모양은 kakaoSignIn과 같다 */
  kakaoReauth(options?: { nonce?: string }): Promise<{ idToken: string | null; reason: AccountReason | null }>
  /** Apple 창에서 확인(appInfo().apple일 때만, 아이폰). code: 연결을 끊을 때 서버가 쓰는 확인 코드(5분, 한 번) */
  appleSignIn(options?: { nonce?: string }): Promise<{
    idToken: string | null
    reason: AccountReason | null
    code: string | null
  }>
  /** 이 폰이 풀린 까닭 · 때 · 새 폰(appInfo().released일 때만). 화면이 꺼진 사이에 비워진 폰도 안다 */
  released(): Promise<{ why: Record<string, unknown> | null }>
  /** 까닭 화면에서 [확인]을 누름 */
  releasedSeen(): Promise<unknown>
  /** 다음 약 알림의 때(없으면 null)와 이 폰에 실제로 걸렸는지(appInfo().twoStep일 때만) */
  nextAlarm(): Promise<NextAlarm>
  /** [옮기기 마치기]: arm 알람 걸기 · off 거두기 · done 서버가 마쳤다고 함(appInfo().twoStep일 때만) */
  moveArm(options: { step: 'arm' | 'off' | 'done' }): Promise<NextAlarm>
  /** 연결 끊기(X7g) 뒤 폰의 자동 선택 상태 지우기 */
  accountSignOut(): Promise<void>
  /** battery는 새 APK부터(옛 APK면 없음 → 화면은 그 항목을 숨긴다. 그래서 브리지 판은 올리지 않음) */
  alarmStatus(): Promise<{ notifications: boolean; exactAlarm: boolean; battery?: boolean; fullScreen?: boolean }>
  /**
   * 권한 요청(알림은 시스템 물음, 정확한 알람·배터리는 설정 화면).
   * settings: 두 번 거절해 알림 물음이 더는 안 뜨면 폰 설정의 다나 알림 화면을 연다(AT-WDR-O03vx-01, 옛 앱은 무시)
   */
  requestAlarmPermission(options: {
    kind: 'notifications' | 'exactAlarm' | 'battery' | 'fullScreen'
    settings?: boolean
  }): Promise<void>
  /** 아이폰만: 약 알람 소리 들어 보기(6초) */
  playRing(options: { sound: string }): Promise<void>
}

export type NextAlarm = { at: string | null; scheduled: boolean }

export type AccountReason = 'not_ready' | 'cancel' | 'none' | 'error'

export const DanaCore = registerPlugin<DanaCorePlugin>('DanaCore')
