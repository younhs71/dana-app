from dana.josa import josa


def test_josa() -> None:
    assert josa("하늘", "가") == "하늘이"
    assert josa("엄마", "가") == "엄마가"
    assert josa("하늘", "는") == "하늘은"
    assert josa("Janeul", "와") == "Janeul과"
    assert josa("Mia", "를") == "Mia를"
