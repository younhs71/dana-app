import sys,re
sys.path.insert(0,'/home/claude/qa/build')
exec(open('gen_md2.py').read().split("def table(")[0])  # REQ, TRACE, UT, IT, US
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter as L
F='Arial'; H=PatternFill('solid',fgColor='1F4E78'); IN=PatternFill('solid',fgColor='FFF2CC'); thin=Side(style='thin',color='BFBFBF')
wb=Workbook()
def sheet(name,hdr,rows,widths,inputs=(),dv=None):
    ws=wb.create_sheet(name)
    ws.append(hdr)
    for c in ws[1]:
        c.font=Font(name=F,bold=True,color='FFFFFF'); c.fill=H; c.alignment=Alignment(wrap_text=True,vertical='center')
    for r in rows: ws.append(list(r))
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font=Font(name=F,size=10); c.alignment=Alignment(wrap_text=True,vertical='top')
            c.border=Border(top=thin,bottom=thin,left=thin,right=thin)
            if hdr[c.column-1] in inputs: c.fill=IN
    for i,w in enumerate(widths,1): ws.column_dimensions[L(i)].width=w
    ws.freeze_panes='B2'; ws.auto_filter.ref=ws.dimensions
    if dv:
        for col,vals in dv.items():
            j=hdr.index(col)+1; d=DataValidation(type='list',formula1='"'+','.join(vals)+'"',allow_blank=True)
            ws.add_data_validation(d); d.add(f'{L(j)}2:{L(j)}{max(len(rows)+1,200)}')
    return ws
RES=['실행 일시','시험 앱 판','시험 화면 판','결과','결함 ID','개선 ID','비고']
RV={'결과':['P','F','B','N/A']}
ws=wb.active; ws.title='안내'
for line in [
 ['다나 테스트시나리오 v0.8'],[f'작성: 클로이(시험 세션) · {STAMP} KST · 기준 소스 dana-app main 112967c · 요구사항 v3.0'],
 ['저장: 구글드라이브 다온케어 › 새앱_다나 › 테스트 · 프로젝트 claude/테스트/'],[],
 ['시트','쓰는 법'],
 ['요약','시나리오·결과 집계(수식). 결과 칸을 채우면 자동으로 바뀜'],
 ['화면 공통 점검','화면마다 공통 기준 24개(CC-01~24) P/F/I/N/A. 기준은 "공통 점검 기준" 시트, 머리 칸에 마우스를 올리면 기준 설명'],
 ['요구사항추적','대상 요구사항마다 통합 시나리오 1개 이상(누락 0이 통합 진입 조건)'],
 ['단위','화이트박스 겸. UT-{화면ID}-{번호}. 소스 칸 = 파일:줄. 기대 메시지는 앱 문구와 같아야 통과'],
 ['통합','E2E. IT-{묶음}-{번호}{N|E}: J 여정 · R 요구사항별 · P 두 폰 소식 · S 상태 전이'],['사용성','과제 기반, 참여자에게는 과제 말만'],
 ['결함대장 양식','결함 등록 칸(실제 대장은 claude/테스트/다나_결함대장.md)'],
 ['개선요청 양식','개선 요청 칸(실제 대장은 claude/테스트/다나_개선요청대장.md)'],
 ['회차 기록','회차마다 한 줄: 일시·판·범위·결과·종료 산출물'],
 ['의사결정 양식','회차 종료 때 희성님 결정 요청 칸'],[],
 ['노란 칸','시험 때 채우는 칸. 결과: P 통과 · F 실패 · B 막힘 · N/A'],
 ['판 적는 법','앱 0.1.{실행번호} · {커밋7} / 화면 web {커밋7} / 로컬 시험 APK 0.1.0(로컬) · {커밋7} / 일시 YYYY-MM-DD HH:MM KST'],
 ['예시 행','단위 UT-ON-001에 예시 결과 한 줄(2026-12-06 · 시험 APK 0.1.0(로컬) · 112967c · P)을 넣어 둠 — 1회차 때 지우고 씀'],
 ['데이터 규칙','실명·병명·실제 약 이름·토큰·비밀번호 금지. 가명(Haneul)·Meda만']]:
    ws.append(line)
ws['A1'].font=Font(name=F,bold=True,size=14)
for r in ws.iter_rows(min_row=2):
    for c in r: c.font=Font(name=F,size=10,bold=(r[0].row==5)); c.alignment=Alignment(wrap_text=True,vertical='top')
ws.column_dimensions['A'].width=18; ws.column_dimensions['B'].width=110
wb.create_sheet('요약')
sheet('요구사항추적',['요구사항 ID','구분','요구사항명','릴리스','범위','단위 건수','통합 정상','통합 오류','사용성','판정'],TRACE,[13,8,40,14,10,8,30,30,14,14])
utrows=[list(r[:11]) + [r[11]] + ['']*7 for r in UT]
utrows[0][12:16]=['2026-12-06 03:00','시험 APK 0.1.0(로컬) · 112967c','APK 안 화면 · 112967c','P']
HU=['ID','영역','화면','소스','유형','사전조건','입력·절차','기대 결과','기대 메시지','요구사항','자동화','우선']+RES
sheet('단위',HU,utrows,[11,8,8,34,7,16,26,34,26,14,12,5,15,20,18,6,9,9,16],inputs=RES,dv=RV)
HI=['ID','업무 흐름','페르소나','유형','사전조건','절차','기대 결과','요구사항','연결 단위','자동화','우선']+RES
sheet('통합',HI,[list(r)+['']*7 for r in IT],[10,22,12,5,18,48,40,26,18,14,5,15,20,18,6,9,9,16],inputs=RES,dv=RV)
UR=['실행 일시','시험 앱 판','참여자(가명)','완료(예/도움/못함)','시간(초)','오류 탭','점수','결과','결함 ID','개선 ID','관찰(한 말)']
sheet('사용성',['ID','페르소나','과제','성공 기준','관찰 지표','목표치','UI·UX 관찰','사후 질문','요구사항']+UR,[list(r)+['']*11 for r in US],
      [7,12,34,20,16,18,30,20,18,15,18,10,10,8,7,7,6,9,9,24],inputs=UR,dv={'결과':['P','F','B','N/A'],'완료(예/도움/못함)':['예','도움','못함']})
DH=['ID','시나리오 ID','등급','페르소나 · 화면','결함 내용','재현 절차','기대 결과','시험 일시','시험 앱 판','시험 화면 판','자동','상태','담당','수정 PR','조치 일시','배포 앱 판','배포 화면 판','처리 내용','재시험 일시','재시험 앱·화면 판','재시험 결과','종결일']
sheet('결함대장 양식',DH,[['D-0xx','UT-ON-021','중간','P1-b · OP5a 동의','(예시) 필수 하나만 체크해도 다음이 켜짐','동의 화면 → 필수 1개 체크','다음 비활성','2026-12-06 03:00','시험 APK 0.1.0(로컬) · 112967c','APK 안 화면 · 112967c','아니오','신규']+['']*10],
      [8,12,6,18,30,26,22,15,20,18,6,8,10,8,15,16,14,24,15,18,14,10],
      dv={'등급':['높음','중간','낮음'],'상태':['신규','접수','수정중','수정완료','재시험중','종결','재오픈','보류','중복','결함아님']})
IH=['ID','시나리오 ID','유형','우선','화면·영역','내용','근거','제안','요청 일시','시험 앱 판','시험 화면 판','상태','개발 회신','반영 PR','반영 일시','배포 앱 판','배포 화면 판','확인 일시','확인 앱·화면 판','확인 결과','종결일']
irows=[['I-001','UT 전체','시험 가능성','상','웹 화면','화면 컴포넌트 시험 도구 없음','신규 자동화 대상 약 100건','RTL+jsdom 도입','2026-12-06 02:40','해당 없음(소스 검토)','main 112967c 소스','요청']+['']*9,
 ['I-002','UT-CH-004 · UT-SY-007 · IT-30-N','시험 가능성','중','대화방·밤 정리','시각 의존 화면 시험에 기기 시계 조작 필요','D-004 재시험·IT-30','now 한곳 + 시험 빌드에서만 바꿈','2026-12-06 02:40','해당 없음(소스 검토)','main 112967c 소스','요청']+['']*9,
 ['I-003','UT·IT 전체','시험 가능성','중','공통 버튼·입력칸','자동 시험이 버튼 글자로 찾아 문구 수정에 깨짐','e2e.mjs WALK','data-testid(화면ID-역할)','2026-12-06 02:40','해당 없음(소스 검토)','main 112967c 소스','요청']+['']*9]
sheet('개선요청 양식',IH,irows,[7,16,10,5,14,30,22,24,15,16,14,8,24,8,15,16,14,15,18,14,10],
      dv={'유형':['UI·UX','문구','기능·흐름','시험 가능성','성능'],'우선':['상','중','하'],'상태':['요청','검토중','수용','반영완료','확인종결','재요청','보류','거절']})
sheet('회차 기록',['회차','시험 일시','시험 앱 판','시험 화면 판','범위(시나리오 ID)','실행','P','F','B','새 결함','새 개선','종합 판정','결과서','의사결정사항','개발 지시문'],
      [['준비','2026-12-06 01:58~02:45','—','소스 main 112967c','계획·시나리오·양식',0,0,0,0,0,3,'준비 완료','양식 v0.1','v0.1','v0.1'],['준비(보강)','2026-12-06 02:22~03:00','—','소스 main 112967c','단위 714·통합 196·공통 점검 24',0,0,0,0,0,0,'준비 완료','양식 v0.1','v0.2','v0.2']],[10,20,22,18,24,6,5,5,5,7,7,12,10,12,12])
sheet('의사결정 양식',['ID','회차','안건','배경','선택지','클로이 권고','기한','결정','결정 일시'],
      [['DEC-001','준비','테스트계획서 v0.7 승인','3단계·기준·대장·종료 산출물','① 승인 ② 고칠 곳','①','지금','','']],[9,8,26,34,26,26,12,16,14],inputs=('결정','결정 일시'))
import re as _re
SCR=[]
for r in UT:
    if r[2] in ('SV','NA','COM','OALL','KTTS') or r[2] in [x[0] for x in SCR]: continue
    SCR.append((r[2], r[1]))
names={}
for r in UT:
    m=_re.search(r'제목 "([^"]*)"', ' '.join(r[6:8]))
    if m and r[2] not in names: names[r[2]]=m[1]
sheet('공통 점검 기준',['ID','분류','항목','통과 기준','요구사항'],CC,[8,10,14,70,16])
CH=['화면ID','영역','화면 이름','점검 일시','시험 앱 판','시험 화면 판']+[c[0] for c in CC]+['결함·개선 ID','비고']
ws=sheet('화면 공통 점검',CH,[[x[0],x[1],names.get(x[0],'')]+['']*(len(CH)-3) for x in SCR],[8,9,16,14,18,16]+[6]*len(CC)+[14,16],
   inputs=tuple(CH[3:]),dv={c[0]:['P','F','I','N/A'] for c in CC})
for c in ws[1][6:6+len(CC)]:
    item=[x for x in CC if x[0]==c.value][0]
    from openpyxl.comments import Comment
    c.comment=Comment(f'{item[2]}: {item[3]}','클로이')
# 요약 수식
s=wb['요약']; s.append(['다나 시험 요약 (수식, 결과 칸을 채우면 바뀜)']); s['A1'].font=Font(name=F,bold=True,size=13); s.append([])
s.append(['단계','시나리오','실행','P','F','B','N/A','통과율'])
for name,col in (('단위','P'),('통합','O'),('사용성','Q')):
    n=s.max_row+1; rng=f"'{name}'!{col}2:{col}1000"; idc=f"'{name}'!A2:A1000"
    s.append([name,f'=COUNTA({idc})',f'=COUNTA({rng})',f'=COUNTIF({rng},"P")',f'=COUNTIF({rng},"F")',f'=COUNTIF({rng},"B")',f'=COUNTIF({rng},"N/A")',f'=IF(C{n}-G{n}=0,"-",D{n}/(C{n}-G{n}))'])
    s[f'H{n}'].number_format='0.0%'
s.append([]); s.append(['요구사항','전체','대상','정상+오류 보유','정상만','누락','범위 밖','확인 필요'])
for k in ('기능','비기능'):
    r="'요구사항추적'!B2:B200"; e="'요구사항추적'!E2:E200"; j="'요구사항추적'!J2:J200"
    s.append([k,f'=COUNTIF({r},"{k}")',f'=COUNTIFS({r},"{k}",{e},"대상")',f'=COUNTIFS({r},"{k}",{j},"충족")',f'=COUNTIFS({r},"{k}",{j},"충족(정상만)")',f'=COUNTIFS({r},"{k}",{j},"누락")',f'=COUNTIFS({r},"{k}",{e},"범위 밖")',f'=COUNTIFS({r},"{k}",{e},"확인 필요")'])
for row in s.iter_rows(min_row=3):
    for c in row: c.font=Font(name=F,size=10,bold=c.row in (3,8)); c.alignment=Alignment(vertical='top')
for col in 'ABCDEFGH': s.column_dimensions[col].width=12
wb.move_sheet('요약',-(wb.sheetnames.index('요약')-1))
for _n in ('공통 점검 기준','화면 공통 점검'): wb.move_sheet(_n, -(wb.sheetnames.index(_n)-wb.sheetnames.index('사용성')-1))
wb.save('/home/claude/qa/out/다나_테스트시나리오_v0.8.xlsx'); print(wb.sheetnames)
