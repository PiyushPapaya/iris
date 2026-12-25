# Hand shapes incl. pinches. Pinch positives: the real "ok" sign, and its thumb+finger moved onto other real hands.
# Negatives: every other HaGRID sign and frames of people resting, pointing and moving in the IPN training videos.
import numpy as np,torch,torch.nn as nn,time
torch.manual_seed(1);R=np.random.default_rng(1);torch.set_num_threads(6)
Z=np.load('hagrid.npz');NAMES=['other','palm','fist','two','point','index','middle','pinky']
M={'palm':1,'stop':1,'fist':2,'two_up':3,'peace':3,'one':4,'ok':5}
DROP={'two_up_inverted','peace_inverted','holy','timeout','xsign','hand_heart','hand_heart2','take_picture','thumb_index2'}
AMB=['four','stop_inverted','grabbing','three3','grip','three_gun']  # not trained as "other", they are close relatives
def norm(x):
    c=(x[:,5]+x[:,9])/2;s=np.maximum(np.linalg.norm(x[:,0]-x[:,9],axis=1),1.25*np.linalg.norm(x[:,5]-x[:,17],axis=1));x=(x-c[:,None])/np.maximum(s,1e-4)[:,None,None]
    m=x[:,5,0]>x[:,17,0];x[m,:,0]*=-1;return x.astype(np.float32)
def upright(x): # wrist to middle knuckle points up
    v=x[:,9]-x[:,0];a=np.arctan2(v[:,0],-v[:,1]);c,s=np.cos(-a)[:,None],np.sin(-a)[:,None];return np.stack([x[...,0]*c-x[...,1]*s,x[...,0]*s+x[...,1]*c],-1),a
def load(s):
    x,y=Z[s+'_x'].copy(),Z[s+'_y'];k=~np.isin(y,list(DROP));x,y=x[k],y[k];x[...,0]*=.75;return norm(x),y
def ipn(test):
    D=np.load('ipn.npy',allow_pickle=True).item();X=[];Y=[]
    for o in D.values():
        if o['test']!=test:continue
        for h in(0,1):
            P=o['P'][:,h,:,:2];k=~np.isnan(P[:,0,0])&(o['y']<9)&(np.arange(len(P))%3==0);x=P[k].copy();x[...,0]*=4/3;X.append(x);Y.append(o['y'][k])
    return norm(np.concatenate(X)),np.concatenate(Y)
def graft(ok,base,f):
    # thumb and index of `ok` onto the knuckle of finger f of `base`; the thumb keeps touching
    o,_=upright(ok);b,a=upright(base);m=[5,9,17][f];ch=[[5,6,7,8],[9,10,11,12],[17,18,19,20]][f];out=b.copy();d=b[:,m]-o[:,5]
    L=[1.,1.08,.8][f]
    for q,i in zip([6,7,8],ch[1:]): out[:,i]=b[:,m]+(o[:,q]-o[:,5])*L
    tip=out[:,ch[3]]+(o[:,4]-o[:,8]);t1=b[:,1];ot=o[:,4]-o[:,1]
    for j in(2,3): # thumb joints: same share of the way as in the real one
        w=np.linalg.norm(o[:,j]-o[:,1],axis=1)/np.maximum(np.linalg.norm(ot,axis=1),1e-3);out[:,j]=t1+(o[:,j]-o[:,1])+(tip-t1-ot)*np.clip(w,0,1)[:,None]
    out[:,4]=tip;c,s=np.cos(a)[:,None],np.sin(a)[:,None];out=np.stack([out[...,0]*c-out[...,1]*s,out[...,0]*s+out[...,1]*c],-1);return norm(out)
BASE={0:['one','two_up','palm','like','three','no_gesture','fist'],1:['one','palm','stop','three3','four','two_up','thumb_index','no_gesture'],2:['palm','stop','four','three','three2','two_up','peace','no_gesture']}
def synth(x,y,n,f):
    ok=x[y=='ok'];b=x[np.isin(y,BASE[f])];return graft(ok[R.integers(len(ok),size=n)],b[R.integers(len(b),size=n)],f)
def blur(x,f,sd): # covered fingertips are often placed wrong
    x=x.copy();t=[8,12,20][f];x[:,[4,t-1,t]]+=R.normal(0,sd,(len(x),3,2));return norm(x)
def data(s,n):
    x,y=load(s);xi,yi=ipn(s=='test');k=~np.isin(y,AMB)&(y!='grip');X=[x[k]];T=[np.array([M.get(a,0) for a in y[k]])]
    t=np.full(len(yi),0);use=(yi==0)|(yi>=5)  # pointing frames teach only "no pinch"
    X.append(xi[use]);T.append(np.where(yi[use]==0,-1,-1));X.append(xi[~use]);T.append(np.full((~use).sum(),-1))
    for f in range(3):
        q=synth(x,y,n*(2 if f==0 else 1),f);h=len(q)//2;q[:h]=blur(q[:h],f,.1);X.append(q);T.append(np.full(len(q),5+f))
    return np.concatenate(X),np.concatenate(T),x,y,xi,yi
X,T,*_=data('train',14000);print(len(X),np.bincount(T+1))
net=nn.Sequential(nn.Linear(42,96),nn.ReLU(),nn.Linear(96,48),nn.ReLU(),nn.Linear(48,8));E=10;B=2048;N=len(X);opt=torch.optim.AdamW(net.parameters(),2e-3,weight_decay=1e-3);sch=torch.optim.lr_scheduler.OneCycleLR(opt,4e-3,total_steps=E*(N//B+1));TT=torch.tensor(T)
for e in range(E):
    a=R.uniform(-.3,.3,N);c,s=np.cos(a)[:,None],np.sin(a)[:,None];q=R.uniform(.78,1.28,N)[:,None];x=np.stack([(X[...,0]*c-X[...,1]*s)*q,X[...,0]*s+X[...,1]*c],-1);I=torch.tensor(norm(x).reshape(N,42));I+=torch.randn_like(I)*.02
    for i in torch.randperm(N).split(B):
        o=net(I[i]);t=TT[i];g=t>=0;l=nn.functional.cross_entropy(o[g],t[g],label_smoothing=.02)
        p=o[~g].softmax(-1)[:,5:].sum(1).clamp(max=.999);l=l-torch.log(1-p).mean()*1.0  # real moving hands: anything but a pinch
        opt.zero_grad();l.backward();opt.step();sch.step()
Xt,Tt,x,y,xi,yi=data('test',4000)
P=lambda x:net(torch.tensor(x.reshape(-1,42))).softmax(-1).detach().numpy()
p=P(x)
for n,g,i in[('palm','palm',1),('stop','stop',1),('fist','fist',2),('two_up','two_up',3),('peace','peace',3),('one','one',4),('ok','ok',5)]:print(n,(p[y==g,i]>.8).mean().round(3),(p[y==g,i]>.6).mean().round(3))
for i in range(1,8):
    o=~np.isin(y,[g for g,v in M.items() if v==i]+AMB);print('wrongly',NAMES[i],(p[o,i]>.8).mean().round(4),(p[o,i]>.6).mean().round(4))
for f in range(3):
    w=synth(x,y,4000,f);u=P(blur(w,f,.15));print('covered',NAMES[5+f],(u[:,5+f]>.6).mean().round(3));q=P(w);print('pinch',NAMES[5+f],'recall .6',(q[:,5+f]>.6).mean().round(3),'other finger',(q[:,5:].argmax(1)!=f).mean().round(3))
q=P(xi);print('IPN frames with a pinch: resting',(q[yi==0,5:].max(1)>.6).mean().round(4),'pointing',(q[(yi>0)&(yi<5),5:].max(1)>.6).mean().round(4),'swiping',(q[yi>=5,5:].max(1)>.6).mean().round(4))
torch.save(net.state_dict(),'pose.pt')
