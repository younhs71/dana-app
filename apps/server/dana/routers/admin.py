"""운영자 웹 한 장(FR-COM-008): 문의 · 오류 신고 목록 · 답 쓰기 · 상태 바꾸기 · 자주 묻는 질문 쓰기/고치기/내보내기.

- 관리자만: 비밀(DANA_ADMIN_SECRET, Container Apps 비밀값)을 알면 들어온다. 없으면 /admin 자체가 없다(404).
  비밀은 문서 · 코드에 쓰지 않는다. 들어오면 서명한 쿠키(8시간, HttpOnly · SameSite=Strict · Secure).
- 모든 화면 · 바꿈은 접속 기록(admin_access_log)에 남긴다(접속 주소는 해시 앞 16자).
- 문의 내용은 서버가 풀어서 보여 준다. 메일에는 접수 번호 · 분류 · 시각만.
"""

import base64
import hashlib
import hmac
import html
import json
import time
from collections.abc import Iterable
from datetime import UTC, datetime

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Form, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy.orm import Session

from .. import errors, support
from ..access import bypass
from ..config import settings
from ..db import get_db
from ..models import AdminAccessLog, Device, FaqFeedback, FaqItem, SupportAttachment, SupportTicket

router = APIRouter(prefix="/admin", include_in_schema=False)

COOKIE = "dana_admin"
TTL = 8 * 3600
STATUS_WORD = {"received": "받음", "checking": "확인 중", "answered": "답함", "fixed": "고침", "resolved": "해결됨"}
KIND_WORD = {"question": "문의", "bug": "오류 신고"}


def _secret() -> str:
    s = settings().admin_secret
    if not s:
        raise errors.fail(errors.NOT_FOUND)
    return s


def _sign(exp: int, secret: str) -> str:
    return hmac.new(secret.encode(), f"admin:{exp}".encode(), hashlib.sha256).hexdigest()


def _ok(request: Request) -> bool:
    secret = _secret()
    raw = request.cookies.get(COOKIE, "")
    exp_s, _, sig = raw.partition(".")
    if not exp_s.isdigit() or int(exp_s) < time.time():
        return False
    return hmac.compare_digest(sig, _sign(int(exp_s), secret))


def _ip(request: Request) -> str:
    host = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (
        request.client.host if request.client else ""
    )
    return hashlib.sha256(host.encode()).hexdigest()[:16] if host else ""


def _log(db: Session, request: Request, action: str, target: str | None = None) -> None:
    db.add(AdminAccessLog(action=action, target=target, ip_hash=_ip(request), at=datetime.now(UTC)))


def _page(title: str, body: str) -> HTMLResponse:
    doc = f"""<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>{html.escape(title)} · 다나 운영</title>
<style>
body{{font-family:system-ui,sans-serif;margin:0;background:#fff7ee;color:#2b241f}}
header{{background:#2b241f;color:#fff;padding:10px 16px;display:flex;gap:16px;align-items:center}}
header a{{color:#fff}} main{{padding:16px;max-width:980px}}
table{{border-collapse:collapse;width:100%;background:#fff}}
td,th{{border:1px solid #ecdccb;padding:6px 8px;text-align:left}}
.msg{{background:#fff;border:1px solid #ecdccb;border-radius:10px;padding:10px;margin:8px 0;white-space:pre-wrap}}
.op{{background:#ffe3cc}} textarea,input,select{{font:inherit}} textarea{{width:100%;min-height:120px}}
.pill{{border-radius:8px;padding:2px 6px;background:#ffe3cc}} .urgent{{color:#a8420c;font-weight:800}}
</style></head><body><header><strong>다나 운영</strong><a href="/admin/support">문의 · 신고</a>
<a href="/admin/faq">자주 묻는 질문</a><a href="/admin/log">접속 기록</a></header><main>{body}</main></body></html>"""
    return HTMLResponse(doc, headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY"})


def _need(request: Request, db: Session) -> Response | None:
    """들어오지 않았으면 들어가기로. 막힌 접근도 접속 기록에 남긴다"""
    if not _ok(request):
        _log(db, request, "denied", request.url.path[:40])
        db.commit()
        return RedirectResponse("/admin/login", status_code=303)
    return None


def _e(v: object) -> str:
    return html.escape("" if v is None else str(v))


def _when(v: datetime | None) -> str:
    if v is None:
        return ""
    return support.rows._aware(v).astimezone(support.SEOUL).strftime("%m/%d %H:%M")


# ── 들어오기


@router.get("/login")
def login_page() -> HTMLResponse:
    _secret()
    return _page(
        "들어가기",
        """<form method="post" action="/admin/login"><p>운영자 비밀</p>
<input type="password" name="secret" autocomplete="current-password" required> <button>들어가기</button></form>""",
    )


@router.post("/login")
def login(request: Request, secret: str = Form(...), db: Session = Depends(get_db)) -> Response:
    real = _secret()
    if not hmac.compare_digest(secret.encode(), real.encode()):
        _log(db, request, "login_fail")
        db.commit()
        return RedirectResponse("/admin/login", status_code=303)
    exp = int(time.time()) + TTL
    r = RedirectResponse("/admin/support", status_code=303)
    r.set_cookie(COOKIE, f"{exp}.{_sign(exp, real)}", max_age=TTL, httponly=True, secure=True, samesite="strict")
    _log(db, request, "login")
    db.commit()
    return r


@router.get("")
def home() -> Response:
    _secret()
    return RedirectResponse("/admin/support", status_code=303)


# ── 문의 · 신고


@router.get("/support")
def tickets(
    request: Request,
    kind: str = "",
    status: str = "",
    category: str = "",
    db: Session = Depends(get_db),
) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    q = sa.select(SupportTicket).order_by(SupportTicket.created_at.desc()).limit(300)
    if kind:
        q = q.where(SupportTicket.kind == kind)
    if status:
        q = q.where(SupportTicket.status == status)
    if category:
        q = q.where(SupportTicket.category == category)
    with bypass(db):
        items = db.scalars(q).all()
        rows_html = "".join(
            f"<tr><td><a href='/admin/support/{t.id}'>{_e(t.ref_no)}</a></td><td>{KIND_WORD.get(t.kind, t.kind)}</td>"
            f"<td{' class=urgent' if support.urgent(t.kind, t.category) else ''}>"
            f"{_e(support.CAT_WORD.get(t.category, t.category))}</td>"
            f"<td><span class=pill>{STATUS_WORD.get(t.status, t.status)}</span></td>"
            f"<td>{_when(t.created_at)}</td><td>{_when(t.updated_at)}</td></tr>"
            for t in items
        )
    _log(db, request, "list")
    db.commit()
    opts = "".join(f"<option value='{k}'>{w}</option>" for k, w in STATUS_WORD.items())
    filt = f"""<form method="get">종류 <select name="kind"><option value="">모두</option>
<option value="question">문의</option><option value="bug">오류 신고</option></select>
상태 <select name="status"><option value="">모두</option>{opts}</select> <button>거르기</button></form>"""
    head = "<tr><th>접수 번호</th><th>종류</th><th>분류</th><th>상태</th><th>받은 때</th><th>바뀐 때</th></tr>"
    return _page("문의 · 신고", f"<h1>문의 · 오류 신고</h1>{filt}<table>{head}{rows_html}</table>")


@router.get("/support/{tid}")
def ticket(tid: str, request: Request, db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    with bypass(db):
        t = db.get(SupportTicket, tid)
        if t is None:
            raise errors.fail(errors.SUPPORT_NOT_FOUND)
        d = support.detail(db, t)
        photos = db.scalars(sa.select(SupportAttachment.id).where(SupportAttachment.ticket_id == tid)).all()
    _log(db, request, "view", t.ref_no)
    db.commit()
    msgs = "".join(
        f"<div class='msg{' op' if m['author'] == 'operator' else ''}'><small>"
        f"{'운영팀' if m['author'] == 'operator' else '사용자'} · {_e(m['created_at'])}</small>\n{_e(m['body'])}</div>"
        for m in d["messages"]
    )
    info = d["device_info"]
    info_html = (
        "<p>함께 보낸 정보: "
        + " · ".join(_e(info[k]) for k in ("app_ver", "web_ver", "model", "os", "sent_at") if info[k])
        + "</p>"
        if info
        else ""
    )
    pics = "".join(
        f"<a href='/admin/support/{tid}/photo/{p}' target='_blank'>사진 {i + 1}</a> " for i, p in enumerate(photos)
    )
    opts = "".join(
        f"<option value='{k}'{' selected' if k == d['status'] else ''}>{w}</option>" for k, w in STATUS_WORD.items()
    )
    target = {"this": "이 폰", "child": "아이 폰"}.get(str(d["target_device"]), "")
    body = f"""<p><a href="/admin/support">‹ 목록</a></p>
<h1>{_e(d["ref_no"])} · {KIND_WORD.get(d["kind"], "")} · {_e(support.CAT_WORD.get(d["category"], d["category"]))}
{(" · " + target) if target else ""}</h1>
<h2>{_e(d["title"])}</h2>{msgs}{info_html}<p>{pics}</p>
<form method="post" action="/admin/support/{tid}/reply">
<p>답 쓰기(사용자 폰에 '문의에 답이 왔어요' 알림 — 내용은 알림에 안 나감)</p>
<textarea name="body" maxlength="2000" required></textarea>
<p>실명 · 병명 · 약 이름 없이, 몸이나 약 판단은 '의료진과 상담'으로.</p><button>답 보내기</button></form>
<form method="post" action="/admin/support/{tid}/status"><p>상태 <select name="status">{opts}</select>
<button>바꾸기</button></p></form>"""
    return _page(str(d["ref_no"]), body)


@router.get("/support/{tid}/photo/{aid}")
def photo(tid: str, aid: str, request: Request, db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    with bypass(db):
        a = db.get(SupportAttachment, aid)
        if a is None or str(a.ticket_id) != tid:
            raise errors.fail(errors.SUPPORT_NOT_FOUND)
        raw = base64.b64decode(support._dec(db, str(a.person_id), "support_attachment", "data", aid, a.data))
        mime = a.mime
    _log(db, request, "photo", aid)
    db.commit()
    return Response(raw, media_type=mime, headers={"Cache-Control": "no-store"})


@router.post("/support/{tid}/reply")
def reply(tid: str, request: Request, body: str = Form(...), db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    text = body.strip()[:2000]
    if text:
        with bypass(db):
            t = support.operator_reply(db, tid, text)
            pid, ref = str(t.person_id), t.ref_no
            db.flush()
            support.push_owner(db, pid)
        _log(db, request, "reply", ref)
        db.commit()
    return RedirectResponse(f"/admin/support/{tid}", status_code=303)


@router.post("/support/{tid}/status")
def status(tid: str, request: Request, status: str = Form(...), db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    with bypass(db):
        before = db.get(SupportTicket, tid)
        changed = before is not None and before.status != status
        t = support.set_status(db, tid, status)
        pid, ref = str(t.person_id), t.ref_no
        db.flush()  # bypass 안에서 써야 RLS를 지난다
        if changed:  # F-04: 상태가 바뀔 때마다(확인 중 포함) 주인 폰에 알림
            support.push_owner(db, pid)
    _log(db, request, f"status:{status}", ref)
    db.commit()
    return RedirectResponse(f"/admin/support/{tid}", status_code=303)


# ── 자주 묻는 질문


def _faq_rows(items: Iterable[FaqItem], votes: dict[str, tuple[int, int]]) -> str:
    out = []
    for f in items:
        up, down = votes.get(f.id, (0, 0))
        cats = "".join(
            f"<option value='{c}'{' selected' if c == f.category else ''}>{support.CAT_WORD[c]}</option>"
            for c in support.FAQ_CATS
        )
        out.append(
            f"""<form method="post" action="/admin/faq" class="msg">
<input type="hidden" name="id" value="{_e(f.id)}"><b>{_e(f.id)}</b> · 도움 됨 {up} · 안 됨 {down}
<p><select name="category">{cats}</select> 순서 <input name="order" type="number" value="{f.ord}" style="width:60px">
<label><input type="checkbox" name="published" value="1"{" checked" if f.published else ""}> 보이기</label></p>
<p><input name="question" value="{_e(f.question)}" style="width:100%"></p>
<textarea name="answer">{_e(f.answer)}</textarea><button>고치기</button></form>"""
        )
    return "".join(out)


@router.get("/faq")
def faq_page(request: Request, db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    items = db.scalars(sa.select(FaqItem).order_by(FaqItem.category, FaqItem.ord)).all()
    votes: dict[str, tuple[int, int]] = {}
    for fid, helpful, n in db.execute(
        sa.select(FaqFeedback.faq_id, FaqFeedback.helpful, sa.func.count()).group_by(
            FaqFeedback.faq_id, FaqFeedback.helpful
        )
    ):
        up, down = votes.get(fid, (0, 0))
        votes[fid] = (up + n, down) if helpful else (up, down + n)
    _log(db, request, "faq")
    db.commit()
    cats = "".join(f"<option value='{c}'>{support.CAT_WORD[c]}</option>" for c in support.FAQ_CATS)
    new = f"""<form method="post" action="/admin/faq" class="msg"><b>새 질문</b>
<p>id <input name="id" pattern="[a-z0-9-]{{2,40}}" required> <select name="category">{cats}</select>
순서 <input name="order" type="number" value="1" style="width:60px">
<label><input type="checkbox" name="published" value="1" checked> 보이기</label></p>
<p><input name="question" placeholder="질문" style="width:100%" required></p>
<textarea name="answer" placeholder="답(실명 · 병명 · 약 이름 없이)" required></textarea>
<button>더하기</button></form>"""
    tools = """<p><a href="/admin/faq/export">내보내기(JSON)</a></p>
<form method="post" action="/admin/faq/import">
<p>가져오기(JSON 목록: id · category · question · answer · order · published)</p>
<textarea name="data"></textarea><button>가져오기</button></form>"""
    return _page("자주 묻는 질문", f"<h1>자주 묻는 질문</h1>{tools}{new}{_faq_rows(items, votes)}")


def _upsert(db: Session, item: dict) -> None:
    fid = str(item["id"]).strip()
    if not fid or len(fid) > 40 or item.get("category") not in support.FAQ_CATS:
        raise errors.fail(errors.INVALID_REQUEST)
    f = db.get(FaqItem, fid) or FaqItem(id=fid)
    f.category = str(item["category"])
    f.question = str(item["question"]).strip()
    f.answer = str(item["answer"]).strip()
    f.ord = int(item.get("order") or 0)
    f.published = bool(item.get("published", True))
    f.updated_at = datetime.now(UTC)
    db.add(f)


@router.post("/faq")
def faq_save(
    request: Request,
    id: str = Form(...),  # noqa: A002
    category: str = Form(...),
    question: str = Form(...),
    answer: str = Form(...),
    order: int = Form(0),
    published: str = Form(""),
    db: Session = Depends(get_db),
) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    _upsert(
        db,
        {
            "id": id,
            "category": category,
            "question": question,
            "answer": answer,
            "order": order,
            "published": published == "1",
        },
    )
    _log(db, request, "faq_save", id)
    db.commit()
    return RedirectResponse("/admin/faq", status_code=303)


@router.get("/faq/export")
def faq_export(request: Request, db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    _log(db, request, "faq_export")
    out = support.faq_since(db, datetime(2000, 1, 1, tzinfo=UTC))
    db.commit()
    return JSONResponse(out, headers={"Content-Disposition": 'attachment; filename="dana_faq.json"'})


@router.post("/faq/import")
def faq_import(request: Request, data: str = Form(...), db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    try:
        items = json.loads(data)
        assert isinstance(items, list)  # noqa: S101
    except (ValueError, AssertionError):
        raise errors.fail(errors.INVALID_REQUEST) from None
    for item in items:
        _upsert(db, item)
    _log(db, request, "faq_import", str(len(items)))
    db.commit()
    return RedirectResponse("/admin/faq", status_code=303)


# ── 기기 해제(F-03 · 관리자 6번 분실 기기 해제의 서버 쪽). 화면은 관리자 웹 P0에서


@router.post("/devices/{did}/revoke")
def revoke_device(did: str, request: Request, reason: str = Form(...), db: Session = Depends(get_db)) -> Response:
    """이 폰의 접근을 푼다. 이유는 꼭 적고(개인정보 말고 문의 번호 등), 접속 기록에 두 줄로 남는다.
    풀린 폰은 다음 요청에서 DEV0003을 받아 폰 사본을 지우고 O00r을 띄운다."""
    if (r := _need(request, db)) is not None:
        return r
    why = reason.strip()
    if not why:
        raise errors.fail(errors.INVALID_REQUEST)
    dev = db.get(Device, did)
    if dev is None:
        raise errors.fail(errors.NOT_FOUND)
    if dev.revoked_at is None:
        dev.revoked_at = datetime.now(UTC)
        dev.revoke_reason = "admin"
        dev.push_token = None
    _log(db, request, "device_revoke", did)
    _log(db, request, "revoke_reason", why[:40])
    db.commit()
    return JSONResponse({"device_id": did, "revoked": True})


# ── 접속 기록


@router.get("/log")
def access_log(request: Request, db: Session = Depends(get_db)) -> Response:
    if (r := _need(request, db)) is not None:
        return r
    items = db.scalars(sa.select(AdminAccessLog).order_by(AdminAccessLog.at.desc()).limit(300)).all()
    _log(db, request, "log")
    db.commit()
    rows_html = "".join(
        f"<tr><td>{_when(x.at)}</td><td>{_e(x.action)}</td><td>{_e(x.target)}</td><td>{_e(x.ip_hash)}</td></tr>"
        for x in items
    )
    return _page(
        "접속 기록",
        "<h1>접속 기록</h1><table><tr><th>때</th><th>한 일</th><th>대상</th><th>접속(해시)</th></tr>"
        + rows_html
        + "</table>",
    )
