import json,sys
# usage: mk.py out.json  dev:file.js[:note] | srv:METHOD:path[:jsonbody] | wait:ms
steps=[]
for a in sys.argv[2:]:
    if a.startswith('wait:'): steps.append({'wait':int(a[5:])}); continue
    if a.startswith('srv:'):
        _,m,p,*b=a.split(':',3); st={'dev':'srv','method':m,'path':p,'note':f'{m} {p}'}
        if b: st['body']=json.loads(b[0])
        steps.append(st); continue
    if a.startswith('adb'):
        d,c=a.split(':',1); steps.append({'dev':d,'cmd':c}); continue
    dev,f,*n=a.split(':')
    js=open(f).read()
    steps.append({'dev':dev,'js':js,'note':n[0] if n else f})
json.dump(steps,open(sys.argv[1],'w'),ensure_ascii=False)
