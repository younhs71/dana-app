"""설정은 환경 변수로만 받는다(비밀값을 코드·저장소에 두지 않는다).

Azure에서는 Bicep이 DANA_DB_HOST·DANA_DB_NAME·DANA_DB_USER·DANA_AZURE_CLIENT_ID를 넣고,
서버는 관리 ID 토큰으로 DB에 붙는다(비밀번호 없음). 로컬·시험은 DANA_DATABASE_URL 하나로 덮어쓴다.
"""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="DANA_", extra="ignore")

    database_url: str | None = None
    db_host: str | None = None
    db_name: str = "dana"
    db_user: str | None = None
    azure_client_id: str | None = None

    # 화면 묶음 보관 위치. 로컬 폴더(기본) 또는 Blob(DANA_BUNDLE_BLOB_ACCOUNT를 주면)
    bundle_dir: str = "./var/bundles"
    bundle_blob_account: str | None = None
    bundle_blob_container: str = "dana-web"

    # 자체 배포 APK 보관 위치(자체배포 설계서 v4.1 D-1 B안). Blob 계정은 화면 묶음과 같고 컨테이너만 다르다(비공개).
    # 로컬·시험은 폴더
    apk_dir: str = "./var/apk"
    apk_blob_container: str = "dana-apk"
    # 다운로드 페이지 '문의' 줄에 보일 연락 주소(mailto: 또는 https). 없으면 문의 글만 보인다. 배포 설정으로만 넣는다
    download_contact: str | None = None

    # CI가 화면 묶음을 등록할 때 쓰는 내부 주소의 공유 비밀. 없으면 내부 주소가 꺼진다
    internal_secret: str | None = None

    # 화면이 fetch로 바로 부르므로 허용할 출처(쉼표 구분). 앱 WebView(Capacitor 안드로이드)와 보호자 웹
    cors_origins: str = "https://localhost,https://dana.yoonmaru.com"
    # 아이폰 앱 WebView의 출처(API-IOS-01). iOS는 https를 앱 안 화면 주소로 쓸 수 없어 Capacitor가 정한 이름이다.
    # 배포 설정(DANA_CORS_ORIGINS)과 상관없이 늘 허용한다
    ios_origin: str = "capacitor://localhost"

    # 필드 암호화 KEK(보안설계서 5장). 운영: Key Vault 키 id(관리 ID로 감싸기·풀기). 로컬·시험: base64 32바이트
    keyvault_key_id: str | None = None
    local_kek: str | None = None

    # 푸시(FCM HTTP v1) 서비스 계정 JSON. 비밀값(Container Apps secret)으로만. 없으면 푸시를 보내지 않는다
    fcm_service_account: str | None = None

    # 공공데이터포털(식약처 약 목록 · 낱알식별 · e약은요) 일반 인증키. 비밀값으로만. 없으면 약 목록 배치를 건너뛴다
    data_go_kr_key: str | None = None
    # 약 목록 배치 한 번에 쓸 시간(초). 요청 제한(Container Apps 240초) 안에서 끝나게
    drug_sync_budget_s: float = 200.0

    # 앱 링크 확인용 서명 인증서 SHA-256(쉼표로 여럿). 공개값이지만 배포 설정으로만 넣는다
    android_cert_sha256: str | None = None
    # 아이폰 앱 링크 확인용 앱 번호 '<애플 팀 번호>.com.yoonmaru.dana'(API-IOS-05). 공개값. 애플 등록 뒤에 넣는다
    ios_app_id: str | None = None

    # 배포한 커밋(CI가 넣는다)
    build: str = "local"

    # 운영자 알림 메일(Gmail 앱 비밀번호 — CI 출시 메일과 같은 방식). 비밀값으로만, 없으면 보내지 않는다
    mail_user: str | None = None
    mail_app_password: str | None = None
    mail_to: str | None = None

    # 관리자 웹(P0, 계획서 v4.0 4장 · D-A1 '나' · D-A2 Cloudflare Access).
    # 이름 · 팀 · AUD · 명단 중 하나라도 비면 관리자 웹 자체가 꺼진다(404).
    # admin_host: 관리자 화면·/admin/api 를 내려줄 이름(예: dana-admin.yoonmaru.com).
    # 다른 이름(기본 주소 포함)으로는 404
    admin_host: str | None = None
    # Cloudflare Access 팀 도메인(<팀>.cloudflareaccess.com)과 Access 앱 AUD 태그. 서버가 JWT를 이 값으로 다시 검증한다
    cf_access_team: str | None = None
    cf_access_aud: str | None = None
    # 관리자 메일 명단(쉼표). 비밀값으로만(GitHub Secrets DANA_ADMIN_EMAILS → Container Apps 비밀). DB에는 해시만 남긴다
    admin_emails: str | None = None
    # 빌드한 관리자 화면(apps/admin/dist)을 둔 곳. CI가 이미지에 넣는다. 없으면 화면은 404, API만 돈다
    admin_static_dir: str = "./dana/admin_static"

    # A1 상태판 Azure 비용(희성님 12/13 카드 A): 비용을 읽을 범위(리소스 그룹 id, Bicep이 넣는다).
    # 서버 관리 ID에 그 범위의 Cost Management Reader만 준다. 없으면 비용 카드는 '연결 전'
    cost_scope: str | None = None
    # 학생 크레딧 잔액은 API로 읽히지 않아 손으로 넣는다: '금액@기준일'(예: 87@2026-12-01). 없으면 '수동 입력 전'
    cost_credit: str | None = None

    # Google 가입 · 쓰던 기록 불러오기(묶음 IDN, 설계 v4.1 5장 · 아키텍처 P-7).
    # google_client_ids: ID 토큰의 aud로 받을 OAuth 클라이언트 ID(쉼표로 여럿, 웹 클라이언트 먼저).
    # 비밀이 아니지만 배포 설정으로 넣는다.
    # identity_pepper: Google sub · 초대 주소를 HMAC할 서버 비밀 키(Key Vault · GitHub Secrets에만). 둘 중 하나라도 비면
    # 계정 주소가 '준비 전'(IDN0005)으로 답하고, 기기 열쇠로 쓰는 기존 길은 그대로다
    # kakao_app_keys: 카카오 ID 토큰의 aud로 받을 앱 키(네이티브 앱 키, 쉼표로 여럿). 비면 카카오 계정만 '준비 전'
    google_client_ids: str | None = None
    kakao_app_keys: str | None = None
    identity_pepper: str | None = None
    # Apple 로그인 · 아이폰 푸시(API-IOS-03 · 04). 애플 등록 뒤에 넣는다.
    # apple_login이 꺼져 있으면 Apple 계정만 '준비 전'.
    # apple_key: 애플 개발자 키(.p8 내용, 비밀값으로만). 비면 푸시를 보내지 않고, 탈퇴 때 Apple 쪽 연결은 끊지 못한다
    apple_app_id: str = "com.yoonmaru.dana"
    apple_login: bool = False
    apple_team_id: str | None = None
    apple_key_id: str | None = None
    apple_key: str | None = None
    # 개발용으로 서명한 앱은 api.sandbox.push.apple.com. TestFlight와 앱스토어는 아래 주소
    apns_host: str = "api.push.apple.com"

    # 서버 지켜보기 기록(watch.py): 켜짐 · 꺼짐 · 멈춤 · 느린 요청 · DB 끊김을 event_trace에. start.sh가 켠다
    watch: bool = False

    # DEC-012 시험 서버 전용 오류 주입(/test/faults). SQLite 시험 서버에서만 켜진다(운영 DB에서는 무시)
    test_faults: bool = False

    @property
    def faults_on(self) -> bool:
        return self.test_faults and (self.database_url or "").startswith("sqlite")

    @property
    def identity_on(self) -> bool:
        return bool((self.google_client_ids or self.kakao_app_keys or self.apple_login) and self.identity_pepper)

    @property
    def admin_on(self) -> bool:
        return bool(self.admin_host and self.cf_access_team and self.cf_access_aud and self.admin_emails)

    @property
    def uses_managed_identity(self) -> bool:
        return self.database_url is None and self.db_host is not None


@lru_cache
def settings() -> Settings:
    return Settings()
