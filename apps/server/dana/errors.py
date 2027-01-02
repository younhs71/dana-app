"""오류 코드와 응답 형식 (개발표준 3.6).

- 코드: [영역 3자][일련번호 4자리]. 영역 COM(공통) · DEV(기기) · APP(앱 판·화면 묶음)
  · IDN(회원 · Google · 카카오 계정, 0057 · 0060) · PHO(프로필 사진, 0061) · CMU(같은 병 모임, 0069).
  새 영역은 표준에 먼저 적는다.
- 응답: {"code": "DEV0001", "message": "사람이 읽는 한국어"}. 화면은 code로 분기하고 message는 개발·운영 확인용이다
  (사용자에게 보이는 문구는 화면 묶음이 정한다).
- 한 번 쓴 코드는 뜻을 바꾸지 않는다. 안 쓰게 되면 비워 둔다.
"""

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class DanaError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra: object) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra
        # 모임: 되돌린 뒤 세어 둘 신호(community/signals.py). 답에는 나가지 않는다
        self.cm_signal: str | None = None


# 공통
DB_UNAVAILABLE = (503, "COM0001", "DB 연결 안 됨")
FORBIDDEN = (403, "COM0002", "권한 없음")
NOT_FOUND = (404, "COM0003", "없는 주소")
INVALID_REQUEST = (422, "COM0004", "요청 형식이 맞지 않음")
SERVER_ERROR = (500, "COM0005", "서버 오류")
BODY_TOO_LARGE = (413, "COM0006", "보낸 내용이 너무 큼")
BODY_SLOW = (408, "COM0007", "보내는 데 너무 오래 걸림")
BODY_BUSY = (503, "COM0008", "큰 요청이 몰림. 잠시 뒤에 다시")
# 기기
NO_TOKEN = (401, "DEV0001", "기기 토큰이 없습니다")
UNKNOWN_DEVICE = (401, "DEV0002", "등록되지 않은 기기입니다")
# F-03: 해제된 기기(운영자 해제 · 새 폰으로 옮김 · 모두 지우기). 앱은 폰 사본을 지우고 O00r
REVOKED_DEVICE = (401, "DEV0003", "해제된 기기입니다")
TRANSFER_NOT_FOUND = (410, "DEV0004", "옮기기 번호가 없거나 지났습니다({transfer_hours}시간 · 한 번)")
TRANSFER_LOCKED = (429, "DEV0005", "옮기기 번호를 너무 많이 틀렸습니다. {code_minutes}분 뒤에 다시")
# 정의 v4.2 2.1 M2(가족 도움): 이어 줄 가족에게 폰이 없음(가상 환자) — 환자 폰 잇기 초대를 쓴다
DEVICE_TOO_MANY = (429, "DEV0007", "한 곳에서 새 폰을 너무 많이 등록했습니다. 잠시 뒤에 다시")
TRANSFER_NO_PHONE = (409, "DEV0006", "이 가족은 연결된 폰이 없습니다(폰 연결 초대를 쓰세요)")
# 두 단계 옮기기(WDR-2): 마치기 전의 새 폰은 받기만 된다 / 개수가 달라 마칠 수 없다
MOVING = (409, "DEV0008", "새 폰으로 옮기는 중입니다(마치기 전에는 받기만 됩니다)")
MOVE_MISMATCH = (409, "DEV0009", "받은 개수가 서버와 달라 마칠 수 없습니다(다시 가져오기)")
# 앱 판 · 화면 묶음
UPDATE_REQUIRED = (426, "APP0001", "앱을 업데이트해 주세요")
BUNDLE_NOT_FOUND = (404, "APP0002", "없는 화면 묶음")
BUNDLE_TOO_LARGE = (413, "APP0003", "화면 묶음이 10MB를 넘음")
BUNDLE_SHA_MISMATCH = (400, "APP0004", "sha256 불일치")
BUNDLE_BAD_VERSION = (400, "APP0005", "판 번호가 잘못됨")
BUNDLE_EXISTS = (409, "APP0006", "이미 있는 판")
BAD_WEB_MODE = (400, "APP0007", "web_mode는 AUTO 또는 BUILTIN")
# 안드로이드 자체 배포(자체배포 설계서 v4.1 7장, 데이터 사전 v4.13)
APK_NOT_FOUND = (404, "APP0008", "없는 APK 판(공개 판이 아님)")
APK_TOO_LARGE = (413, "APP0009", "APK가 150MB를 넘음")
APK_EXISTS = (409, "APP0010", "이미 있는 APK 판")
APK_CERT_MISMATCH = (409, "APP0011", "서명 지문이 다나 키와 다름")
# 가족(사람·챙김·초대)
NO_PERSON = (409, "FAM0001", "이 폰에 아직 사람이 없습니다")
PERSON_ALREADY = (409, "FAM0002", "이 폰에는 이미 사람이 있습니다")
INVITE_NOT_FOUND = (404, "FAM0003", "없거나 이미 쓴 초대입니다")
INVITE_EXPIRED = (410, "FAM0004", "초대 기한이 지났습니다")
INVITE_LOCKED = (429, "FAM0005", "초대 코드를 너무 많이 틀렸습니다. {code_minutes}분 뒤에 다시")
NEED_NAME = (422, "FAM0006", "보호자로 처음 들어오면 부르는 이름이 필요합니다")
LAST_MANAGER = (409, "FAM0007", "같이 기록하는 가족이 한 명은 남아야 합니다")
SOLE_MANAGER = (409, "FAM0008", "혼자 챙기는 사람이 있어 지울 수 없습니다(먼저 지우거나 넘기기)")
NOT_LINKED = (404, "FAM0009", "연결된 가족이 아닙니다")
NEED_SHARE_CONSENT = (409, "FAM0010", "가족과 기록을 나누는 동의(④)가 필요합니다")
# 설계 v4.1 0장 R-02(환자-보호자 쌍): 한 폰 = 한 역할. 이어진 보호자 폰 · 환자 폰은 다른 초대로 잇지 않는다
ROLE_FIXED = (409, "FAM0011", "이 폰은 이미 역할이 정해져 있습니다")
# 설계 v4.1 P-7d: 가족 연결(초대 만들기 · 받기)은 자기 기록을 관리하는 사람만 Google 계정 필요
# (스위치 family_requires_account, IDN-4에서 씀 · 두 폰 시험 통과 전에는 꺼 둠)
NEED_ACCOUNT = (409, "FAM0012", "가족과 연결하려면 계정 연결이 필요합니다")
# Google 주소로 초대(묶음 IDN-4, 설계 v4.1 4.4). 보낸 쪽에 상대의 가입 여부 · 이름은 알려 주지 않는다
INVITE_DAILY = (429, "FAM0013", "오늘 보낼 수 있는 Google 주소 초대를 모두 보냈습니다")
INVITE_SELF = (422, "FAM0014", "내 Google 주소로는 초대할 수 없습니다")
INVITE_ADDRESS = (422, "FAM0015", "Google 주소 형식이 아닙니다")
# 카톡 링크 초대(명세 v4.54): 보낸 쪽 확인 단계를 모르는 옛 화면의 수락. 연결하지 않고 초대도 쓰지 않는다
INVITE_OLD_APP = (409, "FAM0016", "앱 화면이 옛 판입니다(앱을 껐다 켠 뒤 다시)")
# 앱/프로필 초기화(명세 v4.82): 확인 화면을 본 뒤 같이 지워질 사람이 바뀌었으면 지우지 않고 다시 보여 준다
RESET_CHANGED = (409, "FAM0017", "같이 지워질 가족이 바뀌었습니다(확인 화면을 다시 보여 주세요)")
# 아이 폰은 안드로이드에서만(API-IOS-07, 희성님 12/31 카드 '옮기기 전에 멈추기'). 쓰던 폰 · 초대 · 번호는 그대로 둔다
KID_ON_IPHONE = (409, "FAM0018", "아이 폰은 안드로이드에서 쓸 수 있습니다")
# 명세 v4.152(희성님 1/1 14:48): 환자 본인 폰이 연결돼 있으면 가족 초대는 환자만 한다
PATIENT_INVITES = (409, "FAM0019", "가족 초대는 환자 본인 폰에서 합니다")
# 환자 방 가족 메모(명세 v4.160)
MEMO_NO_CONSENT = (403, "FAM0020", "환자가 동의를 거둬 가족 메모를 쓸 수 없습니다")
MEMO_GONE = (404, "FAM0021", "지웠거나 볼 수 없는 가족 메모 · 댓글")
# Google · 카카오 가입 · 쓰던 기록 불러오기(묶음 IDN-1, 설계 v4.1 5.2 · 데이터 사전 v4.23)
IDN_TOKEN_BAD = (401, "IDN0001", "계정 확인에 실패했습니다(토큰 검증 실패)")
IDN_TAKEN = (409, "IDN0002", "이 계정은 이미 다른 기록에 연결돼 있습니다")
IDN_PERSON_HAS = (409, "IDN0003", "이 기록은 이미 다른 계정에 연결돼 있습니다")
IDN_NO_RECORD = (404, "IDN0004", "불러올 기록이 없거나 확인 시간이 지났습니다")
IDN_OFF = (503, "IDN0005", "계정 연결 준비 전입니다")
IDN_FAMILY_LINKED = (409, "IDN0006", "가족과 연결된 동안에는 계정 연결을 끊을 수 없습니다")
IDN_CHILD_PHONE = (403, "IDN0007", "아이 폰은 계정을 연결하지 않습니다(보호자가 승인)")
IDN_REAUTH = (409, "IDN0008", "다른 폰의 기록을 이어 쓰려면 계정을 다시 확인해야 합니다")
# 프로필 사진(B4 v4.69 X7c · 0061)
PHOTO_BAD = (422, "PHO0001", "사진 형식이 맞지 않습니다(JPEG만)")
PHOTO_TOO_LARGE = (413, "PHO0002", "사진이 너무 큽니다(40KB까지)")
PHOTO_NO_CONSENT = (409, "PHO0003", "건강 정보에 동의해야 사진을 올릴 수 있어요")
# 도움·문의(FR-COM-004~008)
ADMIN_NO_LOGIN = (401, "ADM0001", "관리자 로그인이 필요합니다")
ADMIN_NOT_LISTED = (403, "ADM0002", "관리자 명단에 없거나 꺼진 계정입니다")
ADMIN_NEED_REASON = (422, "ADM0003", "조치 이유를 적어 주세요")
ADMIN_ALREADY_RERUN = (409, "ADM0004", "같은 구간을 오늘 이미 다시 돌렸어요(중복 방지 키)")
ADMIN_TARGET_NOT_FOUND = (404, "ADM0005", "없는 대상입니다(사건 · 기기 · 사람)")
# A2 대화 스튜디오(ADM0021~, 같이 도는 A3(ADM0011~0014)와 겹치지 않게 21부터)
ADMIN_NOT_TEST_HOUSEHOLD = (409, "ADM0021", "시험 가구에서만 실제로 돌릴 수 있어요")
ADMIN_NO_OPEN_DOSE = (409, "ADM0022", "오늘 아직 답하지 않은 약 회차가 없어요")
ADMIN_STUDIO_BUSY = (409, "ADM0023", "방금 같은 시험을 보냈어요. 1분 뒤 다시 눌러 주세요")
# A3 수동 옮기기(D-A4). 번호는 A2와 겹치지 않게 0011부터
ADMIN_TICKET_MISMATCH = (422, "ADM0011", "문의번호와 가구 · 권한이 맞지 않아요(가족 연결 문의 · 관리 권한 보호자만)")
ADMIN_STEP_WAIT = (409, "ADM0012", "관리자가 한 명이라 1단계 뒤 10분이 지나야 2단계를 할 수 있어요")
ADMIN_STEP_OTHER = (409, "ADM0013", "2단계는 1단계와 다른 관리자가 해야 해요")
ADMIN_STEP_STATE = (409, "ADM0014", "이미 끝났거나 취소된 옮기기예요")
# A5 약 · OCR · 배포(ADM0031~)
ADMIN_FIX_STATE = (409, "ADM0031", "지금 교정표 상태에서는 할 수 없어요(초안 · 시험 · 전체 판을 확인해 주세요)")
ADMIN_FIX_GATE = (409, "ADM0032", "같은 시험 자료로 낸 전후 비교가 없거나 조건을 넘지 못해 발행할 수 없어요")
ADMIN_FIX_BAD_ITEM = (422, "ADM0033", "약 사전에 없는 품목이거나 항목이 잘못됐어요")
ADMIN_EVAL_BAD = (422, "ADM0034", "채점 결과(summary.json)에 사전 맞추기 숫자가 없어요(parse --dict로 돌려 주세요)")
ADMIN_POLICY_BAD = (422, "ADM0035", "정책 값이 잘못됐어요(최소 앱 판 1 이상 · 비상 스위치 AUTO/BUILTIN)")
ADMIN_BUNDLE_LAST = (409, "ADM0036", "남은 화면 묶음이 이것뿐이라 거둘 수 없어요")

# A6 감사 · 공지 · 설정 · 배너(ADM0061~, 같이 도는 A5와 겹치지 않게 61부터)
ADMIN_BAD_LINK = (422, "ADM0061", "링크는 정해진 앱 화면(MN1 · X3 · X14c)이나 있는 공지만 고를 수 있어요")
ADMIN_CONFIRM_IMPORTANT = (409, "ADM0062", "중요 공지는 가족 폰에 알림이 가요. 확인한 뒤 다시 눌러 주세요")
ADMIN_BAD_PERIOD = (422, "ADM0063", "게시 기간이 맞지 않아요(끝 날이 시작 날보다 앞)")
ADMIN_BAD_CREDIT = (422, "ADM0064", "크레딧 잔액은 0 이상 숫자, 기준일은 오늘이나 그 앞이어야 해요")

# ⑪ 코드 · 설정값 등록 · 수정 · 숨기기(ADM0081~, 12/20)
ADMIN_CONFIRM_CORE = (409, "ADM0081", "앱이 쓰는 코드 · 서버 설정값이에요. 바뀌는 내용을 확인한 뒤 다시 눌러 주세요")
ADMIN_CODE_NOT_FOUND = (404, "ADM0082", "없는 코드 그룹 · 값 · 설정이에요")
ADMIN_CODE_BAD = (422, "ADM0083", "코드 값은 영문으로 시작하고 영문 · 숫자 · _ 40자까지, 한글 이름은 꼭 적어 주세요")
ADMIN_CODE_EXISTS = (409, "ADM0084", "이미 있는 코드 값이에요")
ADMIN_CODE_LOCKED = (409, "ADM0085", "앱이 쓰는 값은 숨길 수 없어요(개발 회차에서 빼야 해요)")
ADMIN_SETTING_RANGE = (422, "ADM0086", "설정값이 정해진 범위를 벗어났어요")

# 모임(ADM0091~, COM-1)
ADMIN_CM_LEGAL = (409, "ADM0091", "모임 스위치는 법률 검토 확인 칸에 표시해야 켤 수 있어요")
ADMIN_CM_EXISTS = (409, "ADM0092", "이미 있는 이름이에요")
ADMIN_CM_BAD = (422, "ADM0093", "모임 목록 값이 맞지 않아요")
ADMIN_CM_NEED_CONFIRM = (409, "ADM0094", "바뀌는 내용을 확인한 뒤 다시 눌러 주세요")

# 자체 배포 APK 판(ADM0071~)
ADMIN_APK_STATE = (409, "ADM0071", "지금 APK 판 상태에서는 할 수 없어요(대기 · 중지 → 공개, 공개 → 중지)")

SUPPORT_OFF = (404, "SUP0001", "도움·문의가 꺼져 있습니다(원격 스위치)")
SUPPORT_NOT_FOUND = (404, "SUP0002", "없는 문의입니다")
SUPPORT_PHOTO = (413, "SUP0003", "사진은 {photo_max}장까지, 한 장 {photo_mb}MB 이하(jpeg · png · webp)")
SUPPORT_FILE = (413, "SUP0005", "한 번에 {file_max}개까지, 문서 {doc_mb}MB · 합계 {files_mb}MB 이하")
SUPPORT_FILE_KIND = (422, "SUP0006", "받을 수 없는 파일이에요(pdf · hwp · hwpx · docx · xlsx · txt · csv)")
SUPPORT_BODY = (422, "SUP0004", "글은 {body_max}자까지 쓸 수 있어요")
# 같은 병 모임(COM-1, 명세 '오류 글'). 앞머리 COM은 공통이 쓰고 있어 CMU
CM_CLOSED = (404, "CMU0001", "모임이 닫혀 있음")
CM_NOT_JOINED = (403, "CMU0002", "가입하지 않음")
CM_NOT_ADULT = (403, "CMU0003", "어른이 아니거나 태어난 해가 없음")
CM_TOO_NEW = (403, "CMU0004", "가입한 지 며칠이 안 됨")
CM_WRONG_ROLE = (403, "CMU0005", "역할에 맞지 않는 모임")
CM_NOT_MEMBER = (403, "CMU0006", "회원이 아님")
CM_MUTED = (403, "CMU0007", "글쓰기가 멈춤")
CM_REMOVED = (403, "CMU0008", "내보내졌거나 다시 못 들어옴")
CM_NAME_TAKEN = (409, "CMU0009", "이미 쓰는 이름")
CM_NAME_BAD = (422, "CMU0010", "쓸 수 없는 이름")
CM_NAME_WAIT = (409, "CMU0011", "이름을 바꾼 지 얼마 안 됨")
CM_BAD_TEXT = (422, "CMU0012", "보낼 수 없는 말")
CM_TOO_FAST = (429, "CMU0013", "너무 빨리 · 많이 보냄")
CM_NEW_LIMIT = (403, "CMU0014", "새로 온 사람은 아직 글을 못 씀")
CM_EDIT_LATE = (409, "CMU0015", "고칠 수 있는 시간이 지남")
CM_ALREADY = (409, "CMU0016", "이미 신고 · 추천함")
CM_VOTE_NO = (403, "CMU0017", "추천할 수 없음(기간 · 하루 한도 · 막힘)")
CM_GONE = (404, "CMU0018", "지워졌거나 볼 수 없는 말 · 글")
CM_ROOM_PAUSED = (409, "CMU0019", "대화방 잠깐 멈춤")
CM_REQUEST_ALREADY = (409, "CMU0020", "이미 보낸 요청 · 내 이야기")
CM_CONSENT_NEEDED = (422, "CMU0021", "동의하지 않았거나 옛 문구")
CM_ROOM_WAIT = (403, "CMU0022", "대화방 자리를 기다리는 중")
CM_NOT_LINKED = (403, "CMU0023", "보호자와 이어져 있지 않음(또래 모임)")
# 동기화
SYNC_TOO_MANY = (413, "SYN0001", "한 번에 보낼 수 있는 줄은 500개까지")


def fail(err: tuple[int, str, str], *, db: object | None = None, **extra: object) -> DanaError:
    """오류 만들기. 문구 속 {자리표시자}는 설정값으로 채운다(db를 주면 지금 값, 없으면 기본값 — 아키텍처 P-6)"""
    from . import knobs

    status, code, message = err
    return DanaError(status, code, knobs.fill(db, message) if "{" in message else message, **extra)  # type: ignore[arg-type]


def body(code: str, message: str, **extra: object) -> dict:
    return {"code": code, "message": message, **extra}


# 처리기는 Starlette 형식(Exception을 받음)에 맞추고 안에서 형을 좁힌다
async def dana_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, DanaError)  # noqa: S101
    request.state.dana_code = exc.code  # A6 ⑫: 바깥 미들웨어가 코드별 시간 건수로 센다(내용 · 주소 값은 안 남김)
    return JSONResponse(body(exc.code, exc.message, **exc.extra), status_code=exc.status)


async def http_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)  # noqa: S101
    status, code, message = NOT_FOUND if exc.status_code == 404 else (exc.status_code, "COM0000", str(exc.detail))
    return JSONResponse(body(code, message), status_code=status)


async def validation_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    status, code, message = INVALID_REQUEST
    # 입력 값 자체는 돌려주지 않는다(건강정보가 섞일 수 있음). 어느 칸인지만
    fields = [".".join(str(p) for p in e.get("loc", ())) for e in exc.errors()]
    return JSONResponse(body(code, message, fields=fields), status_code=status)
