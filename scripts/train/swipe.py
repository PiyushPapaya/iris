# Temporal swipe model on raw MediaPipe hands from real webcam videos, split by person.
import numpy as np,torch,torch.nn as nn,sys,time
torch.manual_seed(3);rng=np.random.default_rng(3);torch.set_num_threads(5)
D=np.load('ipn.npy',allow_pickle=True).item(); A=640/480; N=20; HZ=30
CL={5:1,6:2,7:3,8:4} # up down left right
def track(o):
    # follow one hand: nearest to the last one
    P=o['P'][...,:2].copy(); P[...,0]=(1-P[...,0])*A; T=len(P); out=np.full((T,21,2),np.nan,np.float32); last=None
    for t in range(T):
        c=[P[t,i] for i in range(2) if not np.isnan(P[t,i,0,0])]
        if not c: continue
        if last is None: b=c[0]
        else: b=min(c,key=lambda h:np.hypot(*(h[9]-last)))
        out[t]=b; last=b[9]
    return out
V={}
for v,o in D.items(): V[v]=(track(o),o['seg'],o['test'],o['y'])
def size(h): return np.maximum(np.linalg.norm(h[...,0,:]-h[...,9,:],axis=-1),1.25*np.linalg.norm(h[...,5,:]-h[...,17,:],axis=-1))
def feats(W): # W: B,N,21,2 with nan for missing -> B,N,47
    miss=np.isnan(W[:,:,0,0]); W=W.copy()
    # hold the last seen hand (first seen for a leading gap)
    idx=np.where(~miss,np.arange(N)[None],-1); f=np.maximum.accumulate(idx,1); first=np.argmax(~miss,1); f=np.where(f<0,first[:,None],f)
    W=W[np.arange(len(W))[:,None],f]
    s=size(W); m=np.median(s,1)[:,None]; m=np.maximum(m,1e-3); a=(W[:,:,5]+W[:,:,9])/2
    shape=(W-a[:,:,None])/m[...,None,None]; pos=(a-a[:,-1:])/m[...,None]; vel=np.diff(pos,axis=1,prepend=pos[:,:1])*4
    return np.concatenate([shape.reshape(len(W),N,42),pos,vel,(~miss)[...,None]],-1).astype(np.float32)
train=[v for v in V if not V[v][2]]; people=sorted({v.rsplit('_#',1)[0] for v in train}); val=set(people[::7])
fit=[v for v in train if v.rsplit('_#',1)[0] not in val]; valv=[v for v in train if v.rsplit('_#',1)[0] in val]
def label(v):
    h,seg,_,_=V[v]; T=len(h); y=np.zeros(T,np.int64)
    for c,s,e in seg:
        if c in CL:
            a=h[s:e]; g=~np.isnan(a[:,9,0]); 
            if g.sum()<4: y[s:e]=-1; continue
            i=np.where(g)[0]; q=np.interp(np.arange(e-s),i,a[g][:,9,0 if c>6 else 1]); w=max(2,(e-s)//10); d=np.abs(np.convolve(np.gradient(q),np.ones(w)/w,'same')); p=s+int(np.argmax(d))
            y[s:e]=-1; y[p+2:min(e,p+12)]=CL[c]; y[min(e,p+12):e+6]=-1
    return y
Y={v:label(v) for v in V}
pos={k:[(v,t) for v in fit for t in np.where(Y[v]==k)[0]] for k in range(1,5)}
neg=[(v,t) for v in fit for t in np.where((Y[v]==0)&~np.isnan(V[v][0][:,0,0]))[0]]
hard=[(v,t) for v in fit for t in np.where((Y[v]==0)&~np.isnan(V[v][0][:,0,0]))[0] if t>8 and np.hypot(*(np.nan_to_num(V[v][0][t,9]-V[v][0][t-8,9])))/size(V[v][0][t])>.5]
print('pos',[len(p) for p in pos.values()],'neg',len(neg),'fast neg',len(hard),flush=True)
def grab(v,t,speed,fps):
    h=V[v][0]; ts=t-(np.arange(N)[::-1]*speed)
    step=30/fps*speed if fps<30 else 1
    if fps<30: ts=t-np.round((t-ts)/step)*step  # low frame rate: repeated samples
    i=np.round(ts).astype(int); w=np.full((N,21,2),np.nan,np.float32); k=i>=0; w[k]=h[i[k]]; return w
FLIP=np.array([0,1,2,4,3])
# Many people slide the whole hand instead of flicking the wrist as in the videos. Real hand shapes on made-up paths teach that,
# together with everything that looks similar: pointing or closed hands, slow or short ways, hands coming into view or leaving it.
Z=np.load('hagrid.npz')
def shapes(sp,g):
    x,y=Z[sp+'_x'],Z[sp+'_y'];x=x[np.isin(y,g)].copy();x[...,0]*=.75;c=(x[:,5]+x[:,9])/2;x=(x-c[:,None])/size(x)[:,None,None];v=x[:,9]-x[:,0];a=-np.arctan2(v[:,0],-v[:,1]);c,s=np.cos(a)[:,None],np.sin(a)[:,None]
    return np.stack([x[...,0]*c-x[...,1]*s,x[...,0]*s+x[...,1]*c],-1).astype(np.float32)
OPEN={s:shapes(s,['palm','stop']) for s in('train','test')};REST={s:shapes(s,['one','two_up','peace','fist','ok','no_gesture','like']) for s in('train','test')}
DIR=np.array([[0,0],[0,-1],[0,1],[-1,0],[1,0]],np.float32);ease=lambda u:(lambda v:v*v*(3-2*v))(np.clip(u,0,1))
def made(B,sp='train',kind=None):
    kind=rng.choice(5,B,p=[.5,.2,.12,.1,.08]) if kind is None else np.full(B,kind) # 0 swipe, 1 other hand shape, 2 slow or short, 3 coming into view, 4 leaving
    k=rng.integers(1,5,B);k=np.where(kind==3,1,np.where(kind==4,2,k));d=DIR[k];a=rng.uniform(-.35,.35,B);d=np.stack([d[:,0]*np.cos(a)-d[:,1]*np.sin(a),d[:,0]*np.sin(a)+d[:,1]*np.cos(a)],-1)
    L=rng.uniform(1.1,4,B);T=rng.uniform(.13,.45,B);sl=kind==2;half=rng.random(B)<.5;T=np.where(sl&half,rng.uniform(.9,2.5,B),T);L=np.where(sl&~half,rng.uniform(.05,.45,B),L)
    fps=rng.choice([30,30,24,18,14],B);back=np.arange(N)[::-1]/30.;end=np.where(kind==0,rng.uniform(-.02,.2,B),rng.uniform(-.35,.35,B)) # seconds since the way was finished
    t=-back[None]-rng.uniform(0,1/30,B)[:,None];q=np.where(fps<30,1/fps,0)[:,None];t=np.where(q>0,-np.round(-t/np.maximum(q,1e-3))*q,t);u=(t+end[:,None])/T[:,None]+1;e=ease(u)
    src=np.where((kind==1)[:,None,None],REST[sp][rng.integers(len(REST[sp]),size=B)],OPEN[sp][rng.integers(len(OPEN[sp]),size=B)])
    W=np.repeat(src[:,None],N,1);w=W[:,:,:1];rot=(d[:,0]*rng.uniform(-.1,.9,B))[:,None]*(e-.5)+rng.uniform(-.3,.3,B)[:,None];c,s=np.cos(rot)[...,None],np.sin(rot)[...,None]
    fl=1-np.abs(d[:,1])[:,None]*rng.uniform(0,.5,B)[:,None]*np.where(d[:,1:]<0,1-e,e);R=(W-w)*np.stack([np.ones_like(fl),fl],-1)[:,:,None];W=np.stack([R[...,0]*c-R[...,1]*s,R[...,0]*s+R[...,1]*c],-1)+w
    W=W+(d[:,None]*(L[:,None]*e)[...,None])[:,:,None];W=(W*rng.uniform(.1,.28,(B,1,1,1))).astype(np.float32)
    W[(kind==3)[:,None]&(u<rng.uniform(.05,.6,B)[:,None])]=np.nan;W[(kind==4)[:,None]&(u>rng.uniform(.5,.95,B)[:,None])]=np.nan
    blur=(kind==0)&(rng.random(B)<.3);W[blur[:,None]&(u>.2)&(u<.8)&(rng.random((B,N))<.5)]=np.nan
    return W,np.where(kind==0,k,0)
def batch(B):
    J=[];L=[]
    M=B//4
    for _ in range(B-M):
        r=rng.random()
        if r<.5: k=int(rng.integers(1,5)); J.append(pos[k][rng.integers(len(pos[k]))]);L.append(k)
        elif r<.78: J.append(hard[rng.integers(len(hard))]);L.append(0)
        else: J.append(neg[rng.integers(len(neg))]);L.append(0)
    W=np.stack([grab(v,t,rng.uniform(.75,1.35),rng.choice([30,30,24,18,14])) for v,t in J]); L=np.array(L);w2,l2=made(M);W=np.concatenate([W,w2]);L=np.concatenate([L,l2])
    m=rng.random(B)<.5; W[m,...,0]*=-1; L[m]=FLIP[L[m]]
    a=rng.uniform(-.2,.2,B);c,s=np.cos(a)[:,None,None],np.sin(a)[:,None,None]; W=np.stack([W[...,0]*c-W[...,1]*s,W[...,0]*s+W[...,1]*c],-1)
    W*=rng.uniform(.85,1.18,(B,1,1,2)); W+=rng.normal(0,.0025,W.shape)
    for b in np.where(rng.random(B)<.35)[0]: i=rng.integers(0,N-2);W[b,i:i+rng.integers(1,5)]=np.nan
    g=~np.isnan(W[:,:,0,0]).all(1); return torch.tensor(feats(W[g])),torch.tensor(L[g])
class Net(nn.Module):
    def __init__(s):
        super().__init__(); s.a=nn.Linear(47,32); s.b=nn.Conv1d(32,48,5); s.c=nn.Conv1d(48,48,5); s.d=nn.Linear(96,5); s.dr=nn.Dropout(.2)
    def forward(s,x):
        x=torch.relu(s.a(x)).transpose(1,2); x=torch.relu(s.b(x)); x=torch.relu(s.c(x)); return s.d(s.dr(torch.cat([x.amax(2),x[:,:,-1]],1)))
def run(net,v,fps=30):
    h=V[v][0]; T=len(h); st=round(30/fps); hh=h
    ts=np.arange(0,T,st); I=ts[:,None]-np.arange(N)[::-1][None]; I=np.round(I/st)*st if st>1 else I; I=I.astype(int)
    if st>1: I=ts[:,None]-(np.round((np.arange(N)[::-1])/st)*st).astype(int)[None]
    W=np.where((I>=0)[...,None,None],hh[np.maximum(I,0)],np.nan).astype(np.float32); ok=~np.isnan(W[:,-4:,0,0]).all(1); P=np.zeros((len(ts),5),np.float32);P[:,0]=1
    if ok.any():
        with torch.no_grad(): P[ok]=torch.cat([net(x) for x in torch.tensor(feats(W[ok])).split(4096)]).softmax(-1).numpy()
    return ts,P
OPP={1:2,2:1,3:4,4:3}
def events(ts,P,thr,need=2,rest=18,opp=36):
    ev=[];c=0;lk=0;last=(-999,0)
    for t,p in zip(ts,P):
        k=int(p[1:].argmax())+1
        if p[k]>thr: c=c+1 if k==lk else 1; lk=k
        else: c=0;lk=0
        if c>=need and t-last[0]>rest and not (OPP[k]==last[1] and t-last[0]<opp): ev.append((t,k)); last=(t,k)
    return ev
def score(net,vs,thr,fps=30,need=2):
    hit=np.zeros(5);n=np.zeros(5);fp=0;mi=0;dl=[]
    for v in vs:
        ts,P=C.setdefault((id(net),v,fps),None) or run(net,v,fps); C[(id(net),v,fps)]=(ts,P); ev=events(ts,P,thr,need); used=set(); mi+=len(V[v][0])/1800
        for c,s,e in V[v][1]:
            if c in CL:
                n[CL[c]]+=1; i=next((i for i,(t,k) in enumerate(ev) if i not in used and s<=t<=e+12 and k==CL[c]),None)
                if i is not None: used.add(i);hit[CL[c]]+=1;dl.append((ev[i][0]-s)*33)
        fp+=len(ev)-len(used)
    return hit[1:],n[1:],fp/mi,np.median(dl) if dl else 0
C={}
net=Net();ema={k:v.clone() for k,v in net.state_dict().items()};ST=int(sys.argv[1]);opt=torch.optim.AdamW(net.parameters(),3e-3,weight_decay=1e-2);sch=torch.optim.lr_scheduler.OneCycleLR(opt,4e-3,total_steps=ST);t0=time.time()
print('params',sum(p.numel() for p in net.parameters()))
for i in range(ST):
    x,y=batch(384);l=nn.functional.cross_entropy(net(x),y,label_smoothing=.03);opt.zero_grad();l.backward();opt.step();sch.step()
    for k,v in net.state_dict().items(): ema[k].mul_(.99).add_(v,alpha=.01)
    if i%300==0: print(i,round(l.item(),3),round(time.time()-t0),flush=True)
net.load_state_dict(ema);net.eval();torch.save(ema,'swipe.pt')
for thr in (.6,.7,.8,.85,.9,.94): h,n,f,d=score(net,valv,thr);print('val',thr,h,n,round(f,2),d)
if len(sys.argv)>2:
  te=[v for v in V if V[v][2]]
  for fps in (30,15):
    h,n,f,d=score(net,te,float(sys.argv[2]),fps,2 if fps==30 else 1);print('TEST',fps,h,n,'false/min',round(f,2),'delay',d)

with torch.no_grad():
  for kd,nm in enumerate(['swipe','other hand shape','slow or short','coming into view','leaving']):
    W,l=made(4000,'test',kd);g=~np.isnan(W[:,-4:,0,0]).all(1);p=net(torch.tensor(feats(W[g]))).softmax(-1).numpy();print('made-up',nm,'found' if kd==0 else 'wrong',round(float((p[np.arange(g.sum()),l[g]]>.85).mean() if kd==0 else (p[:,1:].max(1)>.85).mean()),3))
