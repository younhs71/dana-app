import sys, re, openpyxl
sys.path.insert(0, '/home/claude/qa/build')
from ut import UT; from it import IT; from us import US
OUT = '/home/claude/qa/out/'
STAMP = '2026-12-06 02:30'
BASE = 'dana-app main `112967c` (2026-12-06 01:41)'
esc = lambda s: str(s).replace('|', '\\|').replace('\n', ' ')

wb = openpyxl.load_workbook('/home/claude/qa/src/req.xlsx', data_only=True)
REQ = []
for r in wb['기능요구사항'].iter_rows(min_row=2, values_only=True):
    if r[0]: REQ.append((r[0], '기능', r[3], str(r[8])))
for r in wb['비기능요구사항'].iter_rows(min_row=2, values_only=True):
    if r[0]: REQ.append((r[0], '비기능', str(r[2])[:60], str(r[5])))
def cov(rows, col):
    m = {}
    for row in rows:
        for x in re.split(r'[,\s]+', row[col]):
            if x: m.setdefault(x, []).append(row[0])
    return m
CU, CI, CS = cov(UT, 9), cov(IT, 7), cov(US, 8)
UNIMPL = {'FR-NTF-008': '소스에 구현 없음 → DEC-002'}
def scope(rid, rel):
    if rid in UNIMPL: return '확인 필요'
    if rel.startswith('2단계') or rel.startswith('3단계'): return '범위 밖'
    return '대상'
TRACE = []
for rid, kind, name, rel in REQ:
    sc = scope(rid, rel)
    u, i, s = CU.get(rid, []), CI.get(rid, []), CS.get(rid, [])
    if sc == '대상': judge = '충족' if i else '누락'
    elif sc == '범위 밖': judge = '해당 릴리스 때 작성'
    else: judge = UNIMPL[rid]
    TRACE.append((rid, kind, name, rel, sc, ', '.join(u), ', '.join(i), ', '.join(s), judge))

def table(hdr, rows):
    o = ['| ' + ' | '.join(hdr) + ' |', '|' + '---|' * len(hdr)]
    o += ['| ' + ' | '.join(esc(c) for c in r) + ' |' for r in rows]
    return '\n'.join(o)

def head(title, ver, extra=''):
    return f"# {title} {ver}\n\n작성: 클로이(시험 세션) · {STAMP} KST · 기준 소스 {BASE} · 요구사항 v3.0\n저장: 프로젝트 `claude/테스트/` · 구글드라이브 다온케어 › 새앱_다나 › 테스트\n{extra}\n"

# 추적표
tgt = [t for t in TRACE if t[4] == '대상']
miss = [t for t in tgt if t[8] == '누락']
md = head('다나 요구사항추적표', 'v0.7', '\n대상 요구사항마다 통합(IT) 시나리오가 하나 이상 있어야 한다(누락 0이 통합 시험 진입 조건). 단위(UT)·사용성(US)은 함께 보는 시나리오.\n')
md += f"\n## 요약\n\n| 구분 | 전체 | 대상 | 통합 보유 | 누락 | 범위 밖 | 확인 필요 |\n|---|---|---|---|---|---|---|\n"
for k in ('기능', '비기능'):
    rows = [t for t in TRACE if t[1] == k]
    md += f"| {k} | {len(rows)} | {sum(t[4]=='대상' for t in rows)} | {sum(t[4]=='대상' and bool(t[6]) for t in rows)} | {sum(t[8]=='누락' for t in rows)} | {sum(t[4]=='범위 밖' for t in rows)} | {sum(t[4]=='확인 필요' for t in rows)} |\n"
md += '\n## 추적표\n\n' + table(['요구사항 ID','구분','요구사항명','릴리스','범위','단위 시나리오','통합 시나리오','사용성 시나리오','판정'], TRACE)
open(OUT+'다나_요구사항추적표_v0.7.md','w').write(md + '\n')
assert not miss, miss

RESCOL = ['실행 일시','시험 앱 판','시험 화면 판','결과','결함 ID','개선 ID']
md = head('다나 단위테스트시나리오', 'v0.7', '''
단위 시험은 화이트박스를 겸한다. 각 시나리오의 `소스` 칸은 검증하는 파일·함수·조건이다(`W/`= apps/mobile/web/src). 유형: 정상 · 오류 · 경계 · 분기 · 메시지 · UI·UX. **기대 메시지**는 앱 문구와 한 글자까지 같아야 통과(—는 문구 없음).
자동화 칸: 기존 시험 파일 이름이면 그 시험이 있음, `신규`는 자동화할 대상(개선 I-001), `실기기`는 수동.
결과 칸은 결과서 회차마다 채운다(P 통과 · F 실패 · B 막힘 · N/A).
''')
areas = []
for r in UT:
    if r[1] not in areas: areas.append(r[1])
md += '\n## 요약\n\n| 영역 | 건수 | 상 | 오류·경계·메시지 |\n|---|---|---|---|\n'
for a in areas:
    rs = [r for r in UT if r[1] == a]
    md += f"| {a} | {len(rs)} | {sum(r[11]=='상' for r in rs)} | {sum(r[4] in ('오류','경계','메시지','정상/오류') for r in rs)} |\n"
md += f"| 합계 | {len(UT)} | {sum(r[11]=='상' for r in UT)} | {sum(r[4] in ('오류','경계','메시지','정상/오류') for r in UT)} |\n"
for a in areas:
    md += f'\n## {a}\n\n' + table(['ID','화면','소스','유형','사전조건','입력·절차','기대 결과','기대 메시지','요구사항','자동화','우선'],
        [(r[0],r[2],r[3],r[4],r[5],r[6],r[7],r[8],r[9],r[10],r[11]) for r in UT if r[1]==a]) + '\n'
open(OUT+'다나_단위테스트시나리오_v0.7.md','w').write(md)

md = head('다나 통합테스트시나리오', 'v0.7', '''
통합 시험은 화면 연결·앱과 서버·폰과 폰을 잇는 E2E 흐름이다. ID 끝 `-N`은 정상, `-E`는 오류 시나리오. 요구사항 칸은 추적표와 같고, 대상 요구사항은 모두 하나 이상의 통합 시나리오를 가진다(누락 0).
''')
md += '\n' + table(['ID','업무 흐름','페르소나','유형','사전조건','절차(화면 → 화면)','기대 결과','요구사항','연결 단위','자동화','우선'], IT) + '\n'
open(OUT+'다나_통합테스트시나리오_v0.7.md','w').write(md)

md = head('다나 사용성테스트시나리오', 'v0.7', '''
## 진행 방법

- 참여자에게는 **과제 말**만 준다. 화면 이름·버튼 이름을 미리 알려 주지 않는다. 관찰자는 돕지 않는다(막히면 2분 뒤 '막힘' 기록 후 힌트).
- 생각 말하기: 보이는 것·하려는 것을 소리 내어 말하게 한다.
- 기록: 완료(예/도움 받아/못함), 시간, 오류 탭 수, 망설인 곳, 한 말 그대로.
- 실기기(갤럭시)와 실제 글자 크기 설정으로 한다. 시험 서버·가명 데이터만 쓴다.
- 아이(P1-a)는 보호자 동석, 10분 넘기지 않음, 얼굴 척도(1~5)로 묻는다.
- 결과 중 목표치 미달·막힘은 **개선요청대장**에, 기대와 다르게 동작하면 **결함대장**에 등록.

## 지표

완료율, 과제 시간, 오류 탭 수, 도움 요청 수, SUS(성인 10문항, 68 이상 목표), 아이 얼굴 척도(평균 4 이상).
''')
md += '\n## 과제\n\n' + table(['ID','페르소나','과제(참여자에게 주는 말)','성공 기준','관찰 지표','목표치','UI·UX 관찰 포인트','사후 질문','요구사항'], US) + '\n'
open(OUT+'다나_사용성테스트시나리오_v0.7.md','w').write(md)
print('ok', len(TRACE), len(miss))
