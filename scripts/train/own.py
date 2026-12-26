# Trains on your own recordings and says whether a small network beats the seven nearest examples yet, and from how many examples on.
# Usage: python -I own.py RECORDINGS [hands|phone] [--held]     RECORDINGS is %APPDATA%/Iris/recordings
#        python -I own.py --hagrid hagrid.npz                   the same question on other people's hands
# Tries are kept whole: none has pictures on both sides. What replay.ts keeps aside is only touched with --held, to report and never to tune.
import json,sys,os,glob,numpy as np,torch,torch.nn as nn
torch.set_num_threads(6);NEAR=7;STEPS=[5,10,20,40,80,160,320,640,1280]
def shape(p):
    p=np.asarray(p,float)[:,:2];s=np.hypot(*(p[9]-p[0]))+1e-6;c=(p[5]+p[9])/2;side=-1 if p[5,0]>p[17,0] else 1
    return ((p-c)/s*[side,1]).ravel()
def rows(r,task):
    n=len(r['marks']);out=[]
    for f in r['frames']:
        i=next((k for k in range(n-1,-1,-1) if r['marks'][k]['t']<=f['t']),None);cues=r['step']['kind']=='cues'
        if cues and i is None:continue
        u=(f['t']-r['startedAt'])/max(1,r['endedAt']-r['startedAt'])
        held=(i%3==2 and i<9) if cues else u>=.7
        # A stretch without prompts counts as pieces of two seconds.
        group=(r['step']['id'],i if cues else int((f['t']-r['startedAt'])/2000));label=r['marks'][i]['label'] if cues else r['step']['label']
        if task=='hands':
            h=(f.get('hands') or [None])[0]
            # The start of a try is still the way there.
            if not h or h.get('guessed') or r['step']['group']!='hands' or (cues and f['t']-r['marks'][i]['t']<700):continue
            x=shape(h['points'])
        else:
            h=f.get('face')
            if not h or h['confidence']<=.5 or h['blink']>.5 or r['step']['group']!='phone':continue
            x=np.array(h['gaze']);label='phone' if label=='phone' else 'other'
        out.append((x,label.split('-')[0],group,held))
    return out
def nearest(X,y,Q,k):
    d=((Q[:,None]-X[None])**2).sum(-1) if len(Q)*len(X)<4e6 else np.stack([((X-q)**2).sum(-1) for q in Q]);i=np.argsort(d,1)[:,:NEAR]
    return np.array([np.bincount(y[a],minlength=k).argmax() for a in i])
def network(X,y,Q,k,seed):
    torch.manual_seed(seed);X=torch.tensor(X,dtype=torch.float32);y=torch.tensor(y);n=nn.Sequential(nn.Linear(X.shape[1],32),nn.ReLU(),nn.Dropout(.2),nn.Linear(32,k));o=torch.optim.AdamW(n.parameters(),4e-3,weight_decay=.02)
    for _ in range(250):
        b=torch.randint(len(X),(min(256,len(X)),));l=nn.functional.cross_entropy(n(X[b]+torch.randn(len(b),X.shape[1])*.1),y[b],label_smoothing=.05);o.zero_grad();l.backward();o.step()
    n.eval();return n(torch.tensor(Q,dtype=torch.float32)).argmax(1).detach().numpy()
def compare(X,y,Q,z,k,seed):
    m,s=X.mean(0),X.std(0)+.02;X,Q=(X-m)/s,(Q-m)/s
    return (nearest(X,y,Q,k)==z).mean(),(network(X,y,Q,k,seed)==z).mean()
def curve(pick,most):
    print('examples of each kind | seven nearest | small network')
    for n in [s for s in STEPS if s<=most]:
        a=np.array([compare(*pick(n,s),s) for s in range(5)]);d=a[:,1]-a[:,0]
        print(f'{n:21} | {a[:,0].mean():12.1%} | {a[:,1].mean():12.1%}'+('   better in all 5 draws' if d.min()>0 else ''))
if '--hagrid' in sys.argv:
    Z=np.load(sys.argv[sys.argv.index('--hagrid')+1]);S=['palm','fist','peace','one','ok','like','no_gesture','mute'];R=np.random.default_rng(1)
    def get(part,n,r):
        X,y=[],[]
        for k,c in enumerate(S):
            i=r.choice(np.flatnonzero(Z[part+'_y']==c),n,replace=False);p=Z[part+'_x'][i].copy();p[...,0]*=.75;X+=[shape(q) for q in p];y+=[k]*n
        return np.array(X),np.array(y)
    Q,z=get('test',100,R);print("Other people's hands, every example another person")
    curve(lambda n,s:(*get('train',n,np.random.default_rng(s)),Q,z,len(S)),1280);sys.exit()
task=next((a for a in sys.argv[2:] if a in('hands','phone')),'phone')
D=[q for f in sorted(glob.glob(os.path.join(sys.argv[1],'*.json'))) for q in rows(json.load(open(f,encoding='utf8')),task)]
if not D:sys.exit('Nothing usable in these recordings.')
names=sorted({d[1] for d in D});T=[d for d in D if not d[3]]
arr=lambda d:(np.array([q[0] for q in d]),np.array([names.index(q[1]) for q in d]))
print(f'{task}: {len(D)} pictures, {len({d[2] for d in D})} tries, {names}')
def pick(n,s):
    r=np.random.default_rng(s);test=set()
    for c in names:
        g=sorted({d[2] for d in T if d[1]==c})
        if len(g)>1:test|={g[i] for i in r.permutation(len(g))[:max(1,len(g)//3)]}
    a=[d for d in T if d[2] not in test];b=[d for d in T if d[2] in test];X,y=arr(a);Q,z=arr(b)
    i=np.concatenate([r.permutation(np.flatnonzero(y==k))[:n] for k in range(len(names))]);return X[i],y[i],Q,z,len(names)
few=min(sum(d[1]==c for d in T) for c in names)
if '--held' in sys.argv:
    H=[d for d in D if d[3]];a,b=compare(*arr(T),*arr(H),len(names),0);print(f'Kept aside, report only: seven nearest {a:.1%}, small network {b:.1%}, {len(H)} pictures')
else:curve(pick,few)
