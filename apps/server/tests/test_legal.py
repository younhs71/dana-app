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
