# Goes on from the shapes that pose.py learned, with the points of the fine hand network, which are placed a little differently.
# Usage: python -I pose_fine.py points.json  (one entry per hand: cls, user, box, mp and fine as 21 points in pixels)
import json,sys,os,base64,numpy as np,torch,torch.nn as nn
HERE=os.path.dirname(os.path.abspath(__file__));src=open(HERE+'/pose.py').read();torch.manual_seed(1);R=np.random.default_rng(1);torch.set_num_threads(6)
exec(src[src.index('NAMES='):src.index('def load(')]);exec(src[src.index('def graft('):src.index('def data(')])
D=[d for d in json.load(open(sys.argv[1])) if d['cls'] not in DROP]
users=sorted({d['user'] for d in D});R.shuffle(users);hold=set(users[:len(users)//4])
y=np.array([d['cls'] for d in D]);te=np.array([d['user'] in hold for d in D]);C=np.array([np.mean([p[2] for p in d['fine']]) for d in D])
XF=norm(np.array([[p[:2] for p in d['fine']] for d in D],float));XM=norm(np.array([[p[:2] for p in d['mp']] for d in D],float))
P=HERE+'/../../src/engine/nets.json';J=json.load(open(P))
def make():
    n=nn.Sequential(nn.Linear(42,96),nn.ReLU(),nn.Linear(96,48),nn.ReLU(),nn.Linear(48,8))
    n.load_state_dict({k:torch.tensor(np.frombuffer(base64.b64decode(b),'<f4').reshape(s).copy()) for k,(s,b) in zip(n.state_dict(),J['pose'])});return n
old=make().eval();net=make()
prob=lambda n,x:n(torch.tensor(x.reshape(-1,42))).softmax(-1).detach().numpy()
def report(n,name,x,t):
    p=prob(n,x[t]);top=p[:,1:].argmax(1)+1;lim=np.where(top>4,.6,.8);said=np.where(p[np.arange(len(p)),top]>lim,top,0);g=np.array([M.get(a,0) for a in y[t]]);k=~np.isin(y[t],AMB)
    print(name,' '.join(f'{c} {(said[y[t]==c]==M[c]).mean()*100:.0f}' for c in M),'| other hands read as a sign',f'{(said[k&(g==0)]>0).mean()*100:.1f} %',f'as a pinch {(said[k&(g==0)]>4).mean()*100:.1f} %, open hands and fists as a pinch {(said[k&(g>0)&(g<5)]>4).mean()*100:.1f} %')
    for f in(1,2):
        w=synth(x[t],y[t],3000,f);q=prob(n,blur(w,f,.08));print('   ',NAMES[5+f],f'{((q[:,1:].argmax(1)+1==5+f)&(q[:,5+f]>.6)).mean()*100:.0f}',end='')
    print()
print(len(D),'hands,',te.sum(),'of people it never sees; sure',C.mean().round(2))
report(old,'before, MediaPipe points ',XM,te);report(old,'before, fine points      ',XF,te)
k=~te&~np.isin(y,AMB);g=np.array([M.get(a,0) for a in y[k]]);X=[];T=[]
for x,w in((XF,3),(XM,1)):
    for _ in range(w): X.append(x[k]);T.append(g)
    for f in(0,1,2):
        q=synth(x[~te],y[~te],2000*w,f);h=len(q)//2;q[:h]=blur(q[:h],f,.08);X.append(q);T.append(np.full(len(q),5+f))
X=np.concatenate(X);T=torch.tensor(np.concatenate(T));N=len(X);E=14;B=1024;opt=torch.optim.AdamW(net.parameters(),1e-3,weight_decay=1e-3);sch=torch.optim.lr_scheduler.OneCycleLR(opt,2e-3,total_steps=E*(N//B+1))
for e in range(E):
    a=R.uniform(-.3,.3,N);c,s=np.cos(a)[:,None],np.sin(a)[:,None];q=R.uniform(.8,1.25,N)[:,None];I=torch.tensor(norm(np.stack([(X[...,0]*c-X[...,1]*s)*q,X[...,0]*s+X[...,1]*c],-1)).reshape(N,42));I+=torch.randn_like(I)*.02
    for i in torch.randperm(N).split(B):
        # Between two hands lies a hand that is neither. There it keeps saying what it said before.
        mix=I[i]*.5+I[i[torch.randperm(len(i))]]*.5+torch.randn(len(i),42)*.05
        l=nn.functional.cross_entropy(net(I[i]),T[i],label_smoothing=.02)+.5*nn.functional.kl_div(net(mix).log_softmax(-1),old(mix).softmax(-1).detach(),reduction='batchmean')
        opt.zero_grad();l.backward();opt.step();sch.step()
report(net,'after, MediaPipe points  ',XM,te);report(net,'after, fine points       ',XF,te)
if '--write' in sys.argv:
    J['pose']=[[list(v.shape),base64.b64encode(v.numpy().astype('<f4').tobytes()).decode()] for v in net.state_dict().values()];json.dump(J,open(P,'w'),separators=(',',':'))
