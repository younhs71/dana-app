"""FR-PLT-006 처리방침 · 약관: 로그인 없이, 앱 판이 낮아도 읽는다."""


def test_docs_public_and_versioned(client) -> None:  # noqa: ANN001
    c = client
    for kind, title in (("privacy", "개인정보 처리방침"), ("terms", "이용약관")):
        r = c.get(f"/v1/docs/{kind}", headers={"X-Dana-App": "n1.w1.b1"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["kind"] == kind and d["title"] == title
        assert d["version"] and d["effective"] and len(d["body"]) > 100
        assert "---" not in d["body"].splitlines()[0]
    assert c.get("/v1/docs/secret").status_code == 404


def test_seed_test_data(client) -> None:  # noqa: ANN001, ARG001
    """v0.37 5-3: 시험 서버 약 사전 · 자주 묻는 질문(시험 이름만). 두 번 불러도 같음"""
    from dana import db
    from dana.routers import test_faults

    with db.session_factory()() as s:
        assert test_faults.seed(s) == {"drugs": 4, "faq": 6}
        assert test_faults.seed(s) == {"drugs": 4, "faq": 6}
