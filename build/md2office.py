import re,sys,subprocess
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.utils import get_column_letter as L
F='Arial'; H=PatternFill('solid',fgColor='1F4E78'); thin=Side(style='thin',color='BFBFBF'); B=Border(top=thin,bottom=thin,left=thin,right=thin)
def cells(l): return [c.strip().replace('\\|','|').replace('**','').replace('`','') for c in re.split(r'(?<!\\)\|',l.strip())[1:-1]]
def blocks(md):
    lines=md.split('\n'); i=0; out=[]
    while i<len(lines):
        l=lines[i]
        if l.startswith('|') and i+1<len(lines) and re.match(r'^\|[-|: ]+\|$',lines[i+1]):
            rows=[cells(l)]; i+=2
            while i<len(lines) and lines[i].startswith('|'): rows.append(cells(lines[i])); i+=1
            out.append(('t',rows)); continue
        out.append(('l',l)); i+=1
    return out
def to_xlsx(md,path,big_names):
    wb=Workbook(); g=wb.active; g.title='규칙·요약'; g.column_dimensions['A'].width=24
    for c in 'BCDEFGH': g.column_dimensions[c].width=22
    n=0
    for k,v in blocks(md):
        if k=='t' and len(v[0])>=10:
            ws=wb.create_sheet(big_names[n] if n<len(big_names) else f'표{n+1}'); n+=1
            for r in v: ws.append(r)
            for c in ws[1]: c.font=Font(name=F,bold=True,color='FFFFFF'); c.fill=H; c.alignment=Alignment(wrap_text=True,vertical='center')
            for row in ws.iter_rows(min_row=2):
                for c in row: c.font=Font(name=F,size=10); c.alignment=Alignment(wrap_text=True,vertical='top'); c.border=B
            for j,h in enumerate(v[0],1):
                w=max(len(str(r[j-1])) if j-1<len(r) else 0 for r in v)
                ws.column_dimensions[L(j)].width=min(max(8,len(h)*2+2,w*0.9),40)
            ws.freeze_panes='B2'; ws.auto_filter.ref=ws.dimensions
        elif k=='t':
            for ri,r in enumerate(v):
                g.append(r); 
                for c in g[g.max_row]:
                    c.font=Font(name=F,size=10,bold=ri==0); c.alignment=Alignment(wrap_text=True,vertical='top'); c.border=B
                    if ri==0: c.fill=PatternFill('solid',fgColor='DDEBF7')
            g.append([])
        else:
            t=v.strip()
            if t in ('','---','```'): continue
            hm=re.match(r'^(#+)\s*(.*)',t); g.append([re.sub(r'[*`]','',hm[2] if hm else t)])
            c=g[g.max_row][0]; c.font=Font(name=F,size=14 if hm and len(hm[1])==1 else 11 if hm else 10,bold=bool(hm)); c.alignment=Alignment(wrap_text=False)
    wb.save(path)
def to_docx(md,path,landscape):
    subprocess.run(['pandoc','-f','gfm','-t','docx','-o',path],input=md.encode(),check=True)
    import docx; from docx.shared import Pt,Cm; from docx.enum.section import WD_ORIENT; from docx.oxml.ns import qn; from docx.oxml import OxmlElement
    d=docx.Document(path)
    for st in d.styles:
        try:
            if st.font is None: continue
            st.font.name='맑은 고딕'; rpr=st.element.get_or_add_rPr(); rf=rpr.find(qn('w:rFonts'))
            if rf is None: rf=OxmlElement('w:rFonts'); rpr.append(rf)
            for a in ('w:ascii','w:hAnsi','w:eastAsia','w:cs'): rf.set(qn(a),'맑은 고딕')
        except Exception: pass
    d.styles['Normal'].font.size=Pt(10)
    for s in d.sections:
        if landscape:
            s.orientation=WD_ORIENT.LANDSCAPE; s.page_width,s.page_height=Cm(29.7),Cm(21.0)
        else: s.page_width,s.page_height=Cm(21.0),Cm(29.7)
        for m in ('left_margin','right_margin','top_margin','bottom_margin'): setattr(s,m,Cm(2.0))
    for t in d.tables:
        tblPr=t._tbl.tblPr; b=OxmlElement('w:tblBorders')
        for e in ('top','left','bottom','right','insideH','insideV'):
            x=OxmlElement(f'w:{e}'); x.set(qn('w:val'),'single'); x.set(qn('w:sz'),'4'); x.set(qn('w:color'),'999999'); b.append(x)
        tblPr.append(b)
        for p in t.rows[0].cells:
            sh=OxmlElement('w:shd'); sh.set(qn('w:val'),'clear'); sh.set(qn('w:fill'),'DDEBF7'); p._tc.get_or_add_tcPr().append(sh)
            for para in p.paragraphs:
                for r in para.runs: r.bold=True
        for row in t.rows:
            for c in row.cells:
                for para in c.paragraphs:
                    for r in para.runs: r.font.size=Pt(9)
    d.save(path)
