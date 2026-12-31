"""코드 → 화면에 보일 한글(관리자 웹 공통, 희성님 12/25 23:25 '코드만 보이는 경우 반드시 한글 매핑').

- 이름의 원본은 관리자 ⑪ 코드 · 설정값: 고친 이름(code_meta 표) → 기본값(code_meta.py · code_meta_ops.py).
- 한글 뒤 괄호에 코드를 늘 같이 적는다: '정기 점검(tick)'(희성님 12/25 23:55 '코드와 한글을 병기').
- 모르는 값도 코드만 내보내지 않는다: '이름 없는 값(x)'.
- 감사 이력은 고칠 수 없는 표라, 저장된 대상 · 이유 글자는 그대로 두고 읽을 때 한글로 바꾼다(옛 줄도 같이).
"""

import re

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import appver, code_meta
from .models import CodeMeta, FaqItem

# scenario_def에 없는 알림 · 카드 코드(시나리오 자리에 같이 나옴)
_EXTRA_SCENARIO = {"S7": "약 기록 없음 알림", "C11": "남은 준비 안내"}
_ALIAS = re.compile(r"\b(" + "|".join(code_meta.system_values("event_trace.kind")) + r"):(?=[A-Z]+[-\d])")
_STUDIO_ALIAS = re.compile(r"\bstudio:(SC\d{2})·(H-\w+)")
_HTTP = re.compile(r"^HTTP (\d{3})(?: (\w+))?$")
_AT = re.compile(r"^([\d.]+)@(\d{4}-\d{2}-\d{2})$")


def scenario_title(code: str) -> str | None:
    from .routers.admin_api.studio import META  # 시나리오 이름의 원본(순환 import 피하려 안에서)

    return META[code]["title"] if code in META else _EXTRA_SCENARIO.get(code)


def both(name: str, code: str) -> str:
    """'정기 점검' + 'tick' → '정기 점검(tick)'. 이름이 괄호로 끝나면 그 안에: '허가 상세(용법 · usage)'"""
    return f"{name[:-1]} · {code})" if name.endswith(")") else f"{name}({code})"


class Words:
    """요청 하나 동안 쓰는 한글 이름표. 고친 이름은 처음 물을 때 한 번만 읽는다"""

    def __init__(self, db: Session) -> None:
        self.db = db
        self._edited: dict[tuple[str, str], str] | None = None

    def find(self, group: str, code: str) -> str | None:
        if self._edited is None:
            q = sa.select(CodeMeta.grp, CodeMeta.code, CodeMeta.name_ko)
            self._edited = {(g, c): n for g, c, n in self.db.execute(q) if n}
        return self._edited.get((group, code)) or code_meta.default_value(group, code)[0] or None

    def word(self, group: str, code: str | None) -> str:
        if not code:
            return "—"
        return both(self.find(group, code) or "이름 없는 값", code)

    def group(self, group: str) -> str:
        return both(self.find(group, "") or code_meta.default_group(group)[0], group)

    def all(self, group: str) -> dict[str, str]:
        return {c: self.word(group, c) for c in code_meta.system_values(group)}

    # ── 오류 · 사유 ──

    def reason(self, group: str, raw: str | None) -> str | None:
        """작업 오류 · 푸시 사유: 'HTTP 404 UNREGISTERED' · 'TimeoutError' · 'no_token' …"""
        if not raw:
            return None
        if re.search(r"[가-힣]", raw):
            return raw
        m = _HTTP.match(raw)
        if m:
            said = (self.find(group, m.group(2)) if m.group(2) else None) or self.find("error_tally.code", m.group(1))
            return f"{said or '연결 오류'}({raw})"
        return both(self.find(group, raw) or "그 밖의 오류", raw)

    def route(self, route: str) -> str:
        """'/v1/sync' → '동기화(/v1/sync)'"""
        name = route.rstrip("/").rsplit("/", 1)[-1]
        return f"{self.find('error_tally.route', name) or '그 밖의 기능'}({route})"

    def http(self, code: str) -> str:
        return f"{self.find('error_tally.code', code) or '서버 오류'}({code})"

    # ── 화면 · 시나리오 · 사건 · 앱 판 ──

    def screen(self, code: str) -> str:
        """'MN7' → '약 먹는 시간 정하기(MN7)'"""
        if code == "?":
            return "화면 모름"
        return f"{self.find('app.screen', code) or '이름 없는 화면'}({code})"

    def scenario(self, code: str) -> str:
        return f"{scenario_title(code) or '이름 없는 시나리오'}({code})"

    def app_version(self, raw: str | None) -> str | None:
        """'n3.w41.b3' → '앱 3판 · 화면 41판(n3.w41.b3)'"""
        v = appver.parse(raw)
        name = "아이폰 앱" if v and v.platform == "ios" else "앱"
        return f"{name} {v.native}판 · 화면 {v.web}판({raw})" if v else raw

    def aliases(self, text: str) -> str:
        """글 속 사건 가명: 'dose:O-5521' → '약 물음(dose) O-5521', 'studio:SC03·H-7Q2' → '시나리오 시험 …'"""
        text = _STUDIO_ALIAS.sub(
            lambda m: f"{self.word('event_trace.kind', 'studio')} {self.scenario(m.group(1))} · {m.group(2)}", text
        )
        return _ALIAS.sub(lambda m: f"{self.word('event_trace.kind', m.group(1))} ", text)

    # ── 감사 이력 ──

    def audit_action(self, code: str) -> str:
        return self.word("admin_audit.action", code)

    def audit_target(self, action: str, target: str | None) -> str | None:
        if not target:
            return target
        if action in ("code_meta_set", "code_add", "code_hide", "code_show"):
            grp, _, code = target.partition(":")
            name = self.group(grp)
            return f"{name} › {self.word(grp, code)}" if code else name
        if action == "setting_set":
            return self._setting(target)
        if action == "policy_change":
            return self._policy(target)
        if action.startswith("bundle_"):
            return re.sub(r"^w(\d+)$", r"화면 묶음 \1판(w\1)", target)
        if action.startswith("apk_"):
            return re.sub(r"^apk(\d+)$", r"APK \1판(apk\1)", target)
        if action.startswith("ocr_"):
            return self._fix(target)
        if action == "credit_set":
            return _AT.sub(r"\1달러 · \2 기준", target)
        if action == "studio_test_run":
            return re.sub(r"\bSC\d{2}\b", lambda m: self.scenario(m.group(0)), target)
        if action in ("faq_export", "faq_import") and target.isdigit():
            return f"{target}건"
        if action.startswith("faq_"):
            return self._faq(target)
        if action == "diag_read":
            query, _, rest = target.partition(" ")
            return f"{self.word('diag.query', query)} {rest}".strip()
        return self.aliases(target)

    def audit_reason(self, action: str, reason: str, target: str | None = None) -> str:
        """서버가 채운 이유 속 코드만 바꾼다(운영자가 적은 말은 그대로)"""
        if action == "ticket_stage":
            return re.sub(
                r"^단계 ([a-z]+)\b", lambda m: f"단계 {self.word('support_ticket.stage', m.group(1))}", reason
            )
        if action == "ticket_meta":
            return re.sub(
                r"(?:^|(?<= · ))분류 ([a-z]+)\b",
                lambda m: f"분류 {self.word('support_ticket.triage', m.group(1))}",
                reason,
            )
        if action == "apk_publish":
            return reason.replace("DANA_AUTO_PUBLISH 켬", "자동 공개 설정 켬")
        if action in ("faq_save", "faq_publish", "faq_unpublish") and target:
            return reason.removesuffix(target).rstrip()  # 끝의 항목 번호는 대상 칸에 이름으로 있음
        return self.aliases(reason)

    def _setting(self, target: str) -> str:
        from .models import SettingMeta
        from .routers.admin_api.catalog import SETTING_ROWS

        key, _, said = target.partition(" ")
        meta = self.db.get(SettingMeta, key)
        name = meta.name_ko if meta else (SETTING_ROWS[key][0] if key in SETTING_ROWS else "이름 없는 설정")
        return f"{both(name, key)} · {said}" if said else both(name, key)

    def switch(self, code: str) -> str:
        return self.word("app_policy.switches", code)

    def web_mode(self, code: str) -> str:
        return self.word("app_policy.web_mode", code)

    def _policy(self, target: str) -> str:
        """옛 줄 'min_native 1→3, web_mode AUTO→BUILTIN, support 끔'(40자에서 잘렸을 수 있음)"""
        out = re.sub(r"\bmin_native\b", "최소 지원 앱 판(min_native)", target)
        out = re.sub(r"\bweb_mode\b", "비상 스위치(web_mode)", out)
        out = re.sub(r"\b(AUTO|OTA|BUILTIN)\b", lambda m: self.web_mode(m.group(1)), out)
        return re.sub(r"\b(support|bot_time|elder_ui|place_pick|report_room)\b", lambda m: self.switch(m.group(1)), out)

    def _fix(self, target: str) -> str:
        out = re.sub(r"\bpass\b", "통과(pass)", re.sub(r"\bfail\b", "실패(fail)", target))
        m = re.match(r"^v(\d+) ← v(\d+)$", out)
        if m:
            return f"교정표 {m.group(2)}판 → {m.group(1)}판"
        return re.sub(r"^v(\d+)", r"교정표 \1판", out)

    def _faq(self, target: str) -> str:
        f = self.db.get(FaqItem, target)
        return f.question[:40] if f is not None and f.question else f"이름 없는 질문({target})"

    # ── 진단 기록(오류 신고에 붙은 약 시각 바뀜) ──

    def trail(self, e: dict) -> dict:
        """화면 · 무엇 · 이전 → 새 값 · 누른 차례를 한글로. 줄 번호(row)는 그대로"""
        what = str(e.get("what") or "")
        table, _, col = what.partition(".")
        said = " · ".join(self._trail_name(x) for x in (table, col) if x)
        return {
            **e,
            "screen_word": self.screen(str(e.get("screen") or "?")),
            "what_word": said or "—",
            "from_word": self._trail_value(table, col, e.get("from")),
            "to_word": self._trail_value(table, col, e.get("to")),
            "via_word": self._via(e.get("via")),
        }

    def _trail_name(self, code: str) -> str:
        return "모름" if code == "?" else self.word("app.trail", code)

    def _trail_value(self, table: str, col: str, v: str | None) -> str | None:
        if v is None:
            return None
        if v == "?":
            return "모름"
        if col in ("new", "delete"):
            if v in ("row", "new"):
                return "있음"
            pairs = [p.partition("=") for p in v.split(" ")]
            return " · ".join(
                f"{self._trail_name(k)} {self._trail_code(table, k, x) if s else ''}" for k, s, x in pairs
            )
        return self._trail_code(table, col, v)

    def _trail_code(self, table: str, col: str, v: str) -> str:
        if col in ("slot", "repeat_kind", "status"):
            return self.word(f"{table}.{col}", v)
        return v

    def _via(self, via: str | None) -> str | None:
        """'TP1 open 21:00 > hour 12 scroll 12:00 > ok 12:00' → '시각 고르기(TP1) 열기(open) 21:00 › …'"""
        if not via:
            return None

        def one(tok: str) -> str:
            if tok in ("am", "pm"):
                return both("오전" if tok == "am" else "오후", tok)
            if re.match(r"^[A-Z]", tok):
                return self.screen(tok)
            if re.match(r"^[a-z]", tok):
                return self.word("app.trail_input", tok)
            return tok

        return " › ".join(" ".join(one(t) for t in s.split(" ") if t) for s in via.split(" > "))
