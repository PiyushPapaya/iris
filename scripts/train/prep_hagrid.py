import zipfile,json,numpy as np,sys,re
from concurrent.futures import ProcessPoolExecutor
S=sys.argv[1]
def one(a):
    sp,c,cap=a; z=zipfile.ZipFile(S+'/hagrid/annotations.zip'); d=json.loads(z.read(f'annotations/{sp}/{c}.json')); X=[];Y=[];B=[];U=[]
    for k,v in d.items():
        lm=v.get('hand_landmarks') or []
        for l,b,h in zip(v['labels'],v['bboxes'],lm):
            if h and len(h)==21: X.append(np.array(h)[:,:2]);Y.append(l);B.append(b);U.append(v['user_id'])
        if len(X)>=cap: break
    return sp,X,Y,B
if __name__=='__main__':
    z=zipfile.ZipFile(S+'/hagrid/annotations.zip'); jobs=[]
    for n in z.namelist():
        m=re.fullmatch(r'annotations/(\w+)/(\w+)\.json',n)
        if m: jobs.append((m[1],m[2],{'train':9000,'val':2500,'test':4000}[m[1]]))
    out={s:[[],[]] for s in('train','val','test')}
    with ProcessPoolExecutor(5) as ex:
        for sp,X,Y,B in ex.map(one,jobs): out[sp][0]+=X; out[sp][1]+=Y
    np.savez(S+'/work/hagrid.npz',**{f'{s}_x':np.array(v[0],np.float32) for s,v in out.items()},**{f'{s}_y':np.array(v[1]) for s,v in out.items()})
    for s,v in out.items(): print(s,len(v[1]))
    print(dict(zip(*np.unique(out['test'][1],return_counts=True))))
    print(out['test'][0][0][:3])
