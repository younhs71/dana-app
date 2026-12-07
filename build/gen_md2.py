import sys, re, openpyxl
sys.path.insert(0, '/home/claude/qa/build')
from ut2 import UT; from it2 import IT; from us import US; from cc import CC
OUT = '/home/claude/qa/out/'
STAMP = '2026-12-06 02:50'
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
CIN = cov([r for r in IT if r[3]=='N'],7); CIE = cov([r for r in IT if r[3]=='E'],7)
UNIMPL = {'FR-NTF-008': '소스에 구현 없음 → DEC-002'}
def scope(rid, rel):
    if rid in UNIMPL: return '확인 필요'
    if rel.startswith('2단계') or rel.startswith('3단계'): return '범위 밖'
    return '대상'
TRACE = []
for rid, kind, name, rel in REQ:
    sc = scope(rid, rel)
    u, i, s = CU.get(rid, []), CI.get(rid, []), CS.get(rid, [])
    if sc == '대상': judge = ('충족' if CIE.get(rid) else '충족(정상만)') if CIN.get(rid) else ('오류만' if i else '누락')
    elif sc == '범위 밖': judge = '해당 릴리스 때 작성'
    else: judge = UNIMPL[rid]
    TRACE.append((rid, kind, name, rel, sc, len(u), ', '.join(CIN.get(rid,[])), ', '.join(CIE.get(rid,[])), ', '.join(s), judge))

def table(hdr, rows):
    o = ['| ' + ' | '.join(hdr) + ' |', '|' + '---|' * len(hdr)]
    o += ['| ' + ' | '.join(esc(c) for c in r) + ' |' for r in rows]
    return '\n'.join(o)

def head(title, ver, extra=''):
    return f"# {title} {ver}\n\n작성: 클로이(시험 세션) · {STAMP} KST · 기준 소스 {BASE} · 요구사항 v3.0\n저장: 프로젝트 `claude/테스트/` · 구글드라이브 다온케어 › 새앱_다나 › 테스트\n{extra}\n"

# 추적표
tgt = [t for t in TRACE if t[4] == '대상']
miss = [t for t in tgt if t[9] in ('누락','오류만')]
md = head('다나 요구사항추적표', 'v0.8', '\n대상 요구사항마다 통합(IT) 정상 시나리오와 오류 시나리오가 각각 하나 이상 있어야 한다(누락 0, 정상만 0이 목표). 단위(UT)·사용성(US)은 함께 보는 시나리오.\n')
md += f"\n## 요약\n\n| 구분 | 전체 | 대상 | 정상+오류 보유 | 정상만 | 누락 | 범위 밖 | 확인 필요 |\n|---|---|---|---|---|---|---|---|\n"
for k in ('기능', '비기능'):
    rows = [t for t in TRACE if t[1] == k]
    md += f"| {k} | {len(rows)} | {sum(t[4]=='대상' for t in rows)} | {sum(t[9]=='충족' for t in rows)} | {sum(t[9]=='충족(정상만)' for t in rows)} | {sum(t[9] in ('누락','오류만') for t in rows)} | {sum(t[4]=='범위 밖' for t in rows)} | {sum(t[4]=='확인 필요' for t in rows)} |\n"
md += '\n## 추적표\n\n' + table(['요구사항 ID','구분','요구사항명','릴리스','범위','단위 건수','통합 정상','통합 오류','사용성','판정'], TRACE)
open(OUT+'다나_요구사항추적표_v0.8.md','w').write(md + '\n')
assert not miss, miss

RESCOL = ['실행 일시','시험 앱 판','시험 화면 판','결과','결함 ID','개선 ID']
md = head('다나 단위테스트시나리오', 'v0.8', '''
단위 시험은 화이트박스를 겸한다. ID는 `UT-{화면ID}-{번호}`(화면ID는 소스의 단계 이름: O00·OP4·MA6·K6 등). v0.7의 133건을 소스 단계별로 다시 훑어 늘렸다. 각 시나리오의 `소스` 칸은 검증하는 파일·함수·조건이다(`W/`= apps/mobile/web/src). 유형: 정상 · 오류 · 경계 · 분기 · 메시지 · UI·UX. **기대 메시지**는 앱 문구와 한 글자까지 같아야 통과(—는 문구 없음).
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
open(OUT+'다나_단위테스트시나리오_v0.8.md','w').write(md)

md = head('다나 통합테스트시나리오', 'v0.8', '''
통합 시험은 화면 연결·앱과 서버·폰과 폰을 잇는 E2E 흐름이다. ID는 `IT-{묶음}-{번호}{N|E}` — 묶음 J 페르소나 여정, R 요구사항별(정상·오류), P 두 폰 소식 방향, S 상태 전이·경계. 끝 N은 정상, E는 오류. 요구사항 칸은 추적표와 같고, 대상 요구사항은 모두 하나 이상의 통합 시나리오를 가진다(누락 0).
''')
md += '\n## 요약\n\n| 묶음 | 정상 | 오류 |\n|---|---|---|\n' + ''.join(f"| {g} | {sum(1 for r in IT if r[0].startswith('IT-'+g) and r[3]=='N')} | {sum(1 for r in IT if r[0].startswith('IT-'+g) and r[3]=='E')} |\n" for g in 'JRPS') + f'| 합계 | {sum(r[3]=="N" for r in IT)} | {sum(r[3]=="E" for r in IT)} |\n'
md += '\n' + table(['ID','업무 흐름','페르소나','유형','사전조건','절차(화면 → 화면)','기대 결과','요구사항','연결 단위','자동화','우선'], IT) + '\n'
open(OUT+'다나_통합테스트시나리오_v0.8.md','w').write(md)


import re as _re
SCR=[]
for r in UT:
    if r[2] in ('SV','NA','COM','OALL','KTTS') or r[2] in [x[0] for x in SCR]: continue
    m=_re.search(r'제목 "([^"]*)"', ' '.join(r[6:8]))
    SCR.append((r[2], r[1], m[1] if m else ''))
for r in UT:
    m=_re.search(r'제목 "([^"]*)"', ' '.join(r[6:8]))
    if m:
        for i,x in enumerate(SCR):
            if x[0]==r[2] and not x[2]: SCR[i]=(x[0],x[1],m[1])
md = head('다나 화면공통점검표', 'v0.1', '''
모든 화면을 같은 기준 24개로 본다. 화면 하나를 단위 시험할 때 그 화면의 단위 시나리오와 함께 이 표의 한 줄을 채운다.
결과: P 통과 · F 실패(결함대장에 등록, 시나리오 ID는 `CC-xx/화면ID`) · I 개선(개선요청대장) · N/A 해당 없음.
기준 화면 상태: 글자 보통·크게·크게 보기, 야간 켬/끔, 본인·보호자(같이 기록·보기만)·아이 폰.
''')
md += '\n## 1. 공통 점검 기준\n\n' + table(['ID','분류','항목','통과 기준','요구사항'], CC)
md += '\n\n## 2. 점검 대상 화면\n\n화면마다 아래 24칸을 채운다(엑셀 `화면 공통 점검` 시트).\n\n' + table(['화면ID','영역','화면 이름(제목)'], SCR)
md += '\n'
open(OUT+'다나_화면공통점검표_v0.1.md','w').write(md)
print('ok', len(TRACE), len(miss), len(SCR))
