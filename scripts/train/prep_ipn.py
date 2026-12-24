# Raw MediaPipe hands per frame -> arrays per video
import zipfile,json,numpy as np,sys,re
from concurrent.futures import ProcessPoolExecutor
S=sys.argv[1]
def one(n):
    z=zipfile.ZipFile(S+'/ipn/mph.zip'); d=json.loads(z.read(n)); v=n.split('/')[-1][:-5]
    T=len(d); P=np.full((T,2,21,3),np.nan,np.float32); H=np.zeros((T,2),np.int8)
    for k,f in d.items():
        t=int(k[-10:-4])-1
        for i,h in enumerate(f['hand_landmarks'][:2]):
            P[t,i]=[h['landmarks'][str(j)] for j in range(21)]; H[t,i]=1 if h['handedness']=='Right' else 2
    a=zipfile.ZipFile(S+'/ipn/ann.zip'); y=np.zeros(T,np.int8); seg=[]
    for l in a.read(f'temporal_annotations/{v}.txt').decode().split('\n'):
        if l.strip():
            c,s,e=[int(x) for x in l.replace(',',' ').split()]; y[s-1:e]=c; seg.append((c,s-1,e))
    return v,P,H,y,seg
if __name__=='__main__':
    z=zipfile.ZipFile(S+'/ipn/mph.zip'); ns=[n for n in z.namelist() if n.endswith('.json')]
    a=zipfile.ZipFile(S+'/ipn/ann.zip'); test=a.read('splits/test_list.txt').decode()
    out={}
    with ProcessPoolExecutor(6) as ex:
        for v,P,H,y,seg in ex.map(one,ns): out[v]=dict(P=P,H=H,y=y,seg=seg,test=v in test)
    np.save(S+'/work/ipn.npy',out,allow_pickle=True)
    print(len(out),sum(o['test'] for o in out.values()))
    # direction of throws in raw image x
    for c in (5,6,7,8):
        dx=[];dy=[];L=[];miss=[]
        for o in out.values():
            for cc,s,e in o['seg']:
                if cc==c:
                    w=o['P'][s:e,0]; m=~np.isnan(w[:,9,0]); L.append(e-s); miss.append(1-m.mean())
                    if m.sum()>3: q=w[m][:,9]; i=np.argmax(np.abs(np.gradient(q[:,0 if c>6 else 1]))); dx.append(np.gradient(q[:,0])[i]); dy.append(np.gradient(q[:,1])[i])
        print(c,len(L),'len',np.percentile(L,[5,50,95]),'missing',np.mean(miss),'peak dx',np.median(dx),'dy',np.median(dy))
