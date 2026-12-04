import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "apps", "server", "dana"))
from schema_spec import *  # noqa: F403
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.utils import get_column_letter
F="맑은 고딕"; hdr=PatternFill("solid",fgColor="FCEBD9"); encf=PatternFill("solid",fgColor="FFF2CC")
thin=Side(style="thin",color="BFB2A5"); bd=Border(left=thin,right=thin,top=thin,bottom=thin)
wb=Workbook()
def sheet(ws,headers,rows,widths):
    ws.append(headers)
    for c in ws[1]: c.font=Font(name=F,bold=True,size=10); c.fill=hdr; c.border=bd; c.alignment=Alignment(vertical="center",wrap_text=True)
    for r in rows: ws.append(r)
    for row in ws.iter_rows(min_row=2):
        for c in row: c.font=Font(name=F,size=10); c.border=bd; c.alignment=Alignment(vertical="top",wrap_text=True)
    for i,w in enumerate(widths,1): ws.column_dimensions[get_column_letter(i)].width=w
    ws.freeze_panes="A2"; ws.auto_filter.ref=ws.dimensions
PROT={"E":"앱 단 암호화(AES-256-GCM)","B":"블라인드 인덱스(HMAC)","H":"해시/HMAC(원문 없음)","T":"저장소 암호화만","-":"해당 없음"}
# 표지
ws=wb.active; ws.title="표지"
for r in [["다나 테이블정의서 v0.5"],[],["문서","다나_테이블정의서 (데이터모델정의서 v0.51 별첨)"],["기준","다나_데이터모델정의서_v0.51 · 다나_보안설계서_v0.5"],["작성","클로이 · 2026-12-05"],["원본","저장소 dana-app docs/model/spec.py (이 파일은 그 출력)"],[],["시트","내용"],["테이블목록","서버·폰 표 한눈에, 열 수는 수식으로 셈"],["서버_컬럼정의","PostgreSQL 16 (dana DB). 공통 열 포함"],["폰_컬럼정의","SQLite(SQLCipher) 안드로이드 폰 DB. 서버 사본 + 폰 전용 표"],["암호화필드","보호 코드 E·B·H 열 목록(보안설계서 4장과 같음)"],["보호코드","보호 코드 뜻"],[],["읽는 법","노란 칸 = 앱 단 암호화(E) 또는 인덱스(B) 열. 서버에선 bytea(암호문), 폰에선 평문(파일 전체 암호화)"],["주의","실명·병 이름·약 이름 예시는 쓰지 않는다. 예시 사람: 하늘이"]]:
    ws.append(r)
ws["A1"].font=Font(name=F,size=16,bold=True); ws.column_dimensions["A"].width=16; ws.column_dimensions["B"].width=90
for row in ws.iter_rows(min_row=2):
    for c in row: c.font=Font(name=F,size=10,bold=(c.column==1))
# 서버 컬럼
srv=[]
for t,k,g,d,kind,cl,cols in TABLES:
    allc=(COMMON if kind=="full" else COMMON_GLOBAL if kind=="global" else [])
    names=[c[0] for c in cols]
    allc=[c for c in allc if c[0] not in names]
    if t=="person": allc=[c for c in allc if c[0]!="person_id"]
    if kind=="global" and t=="device_setting": pass
    n=0
    for c in allc+cols:
        n+=1; srv.append([t,k,n,c[0],c[1],c[2],"Y" if c[3] else "N",c[4],c[5],c[6],PROT[c[6]],c[7],"공통" if c in allc else ""])
ws2=wb.create_sheet("서버_컬럼정의")
sheet(ws2,["표","표 한글","순번","열","뜻","PG 형식","필수","기본값","제약/키","보호","보호 방식","근거","구분"],srv,[16,14,6,20,34,13,6,16,30,6,20,14,6])
for row in ws2.iter_rows(min_row=2):
    if row[9].value in ("E","B"):
        for c in row: c.fill=encf
# 폰 컬럼
cli=[]
for t,k,g,d,kind,cl,cols in TABLES:
    if cl=="N": continue
    allc=(COMMON if kind=="full" else COMMON_GLOBAL)
    names=[c[0] for c in cols]; allc=[c for c in allc if c[0] not in names]
    if t=="person": allc=[c for c in allc if c[0]!="person_id"]
    n=0
    for c in allc+cols:
        n+=1; st=SQLITE_TYPE[c[2]]
        note=SQLITE_NOTE.get(c[2],"")
        cli.append([t,k,"서버 사본"+(" (읽기 전용)" if cl=="R" else ""),n,c[0],c[1],st,"Y" if c[3] else "N",note,"평문(SQLCipher)" if c[6] in ("E","T") else ("두지 않음(서버 전용)" if c[6] in ("B","H") else "-")])
for t,k,d,cols in CLIENT_ONLY:
    for n,c in enumerate(cols,1):
        cli.append([t,k,"폰 전용 · "+d,n,c[0],c[1],c[2],"Y" if c[3] else "N",(c[5]+" "+c[4]).strip(),"평문(SQLCipher)"])
# drop B/H cols from client
cli=[r for r in cli if r[9]!="두지 않음(서버 전용)"]
ws3=wb.create_sheet("폰_컬럼정의")
sheet(ws3,["표","표 한글","출처","순번","열","뜻","SQLite 형식","필수","저장 메모","보호"],cli,[16,14,26,6,20,34,11,6,40,16])
# 암호화 필드
enc=[[r[0],r[1],r[3],r[4],r[9],r[10],r[11]] for r in srv if r[9] in ("E","B","H")]
ws4=wb.create_sheet("암호화필드")
sheet(ws4,["표","표 한글","열","뜻","보호","보호 방식","근거"],enc,[16,14,20,36,6,22,14])
# 테이블 목록 with formulas
ws5=wb.create_sheet("테이블목록",1)
rows=[]
for t,k,g,d,kind,cl,cols in TABLES:
    rows.append([g,t,k,d,"서버+폰" if cl=="Y" else ("서버+폰(읽기 전용)" if cl=="R" else "서버만")])
for t,k,d,cols in CLIENT_ONLY: rows.append(["폰 전용",t,k,d,"폰만"])
sheet(ws5,["묶음","표","표 한글","설명","위치","서버 열 수","폰 열 수","암호화 열(E)"],rows,[14,18,16,46,16,10,10,12])
for i in range(2,len(rows)+2):
    ws5[f"F{i}"]=f"=COUNTIF('서버_컬럼정의'!$A:$A,B{i})"
    ws5[f"G{i}"]=f"=COUNTIF('폰_컬럼정의'!$A:$A,B{i})"
    ws5[f"H{i}"]=f"=COUNTIFS('서버_컬럼정의'!$A:$A,B{i},'서버_컬럼정의'!$J:$J,\"E\")"
    for c in "FGH": ws5[f"{c}{i}"].font=Font(name=F,size=10); ws5[f"{c}{i}"].border=bd
L=len(rows)+2
ws5[f"D{L}"]="합계"; ws5[f"D{L}"].font=Font(name=F,size=10,bold=True)
for c in "FGH": ws5[f"{c}{L}"]=f"=SUM({c}2:{c}{L-1})"; ws5[f"{c}{L}"].font=Font(name=F,size=10,bold=True)
# 보호코드
ws6=wb.create_sheet("보호코드")
sheet(ws6,["코드","방식","설명"],[
 ["E","앱 단 암호화","AES-256-GCM. 사람별 데이터 키(DEK)를 Key Vault 키(KEK)로 감싸 person_key 표에 둠. DB에는 bytea(nonce+암호문+태그)"],
 ["B","블라인드 인덱스","같은 값 찾기용 HMAC-SHA256(사람별 키). 원문 복원 불가"],
 ["H","해시/HMAC","토큰·초대 코드처럼 비교만 하는 값. 원문 저장 안 함"],
 ["T","저장소 암호화만","서버: Azure PostgreSQL 저장 암호화 + 접근 통제. 폰: SQLCipher 파일 암호화"],
 ["-","해당 없음","개인정보 아님(설정·코드값)"]],[8,18,90])
wb.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), "다나_테이블정의서_v0.5.xlsx")); print(len(srv),len(cli),len(enc))
