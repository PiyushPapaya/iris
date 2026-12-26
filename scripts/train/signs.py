# Thumb up, thumb down and victory: a small network beside the one of pose.py, which stays as it is.
# Learns from HaGRID, with every other sign and the people of the IPN videos as "none of them". Writes the network into nets.json with --write.
# Run it in DATA/work, where prep_hagrid.py and prep_ipn.py left hagrid.npz and ipn.npy.
import numpy as np,torch,torch.nn as nn,json,sys,os,base64
HERE=os.path.dirname(os.path.abspath(__file__));src=open(HERE+'/pose.py').read()
torch.manual_seed(1);R=np.random.default_rng(1);torch.set_num_threads(6)
Z=np.load('hagrid.npz');M={'like':1,'dislike':2,'peace':3}
exec(src[src.index('def norm('):src.index('def upright(')])
DROP=['peace_inverted','three_gun','holy','timeout','xsign','hand_heart','hand_heart2','take_picture']
def load(s):
    x,y=Z[s+'_x'].copy(),Z[s+'_y'];k=~np.isin(y,DROP);x,y=x[k],y[k];x[...,0]*=.75;return norm(x),y
exec(src[src.index('def ipn('):src.index('def graft(')])
x,y=load('train');xi,_=ipn(False);T=torch.tensor(np.concatenate([[M.get(a,0) for a in y],np.zeros(len(xi),int)]));X=np.concatenate([x,xi]);N=len(X);print(N,np.bincount(T))
net=nn.Sequential(nn.Linear(42,48),nn.ReLU(),nn.Linear(48,24),nn.ReLU(),nn.Linear(24,4));E=8;B=2048
opt=torch.optim.AdamW(net.parameters(),2e-3,weight_decay=1e-3);sch=torch.optim.lr_scheduler.OneCycleLR(opt,5e-3,total_steps=E*(N//B+1))
for e in range(E):
    a=R.uniform(-.35,.35,N);c,s=np.cos(a)[:,None],np.sin(a)[:,None];q=R.uniform(.78,1.28,N)[:,None]
    I=torch.tensor(norm(np.stack([(X[...,0]*c-X[...,1]*s)*q,X[...,0]*s+X[...,1]*c],-1)).reshape(N,42));I+=torch.randn_like(I)*.03
    for i in torch.randperm(N).split(B):
        l=nn.functional.cross_entropy(net(I[i]),T[i],label_smoothing=.02);opt.zero_grad();l.backward();opt.step();sch.step()
P=lambda x:net(torch.tensor(x.reshape(-1,42))).softmax(-1).detach().numpy()
x,y=load('test');p=P(x);L=.9
for n,i in M.items():print(n,'read right',(p[y==n,i]>L).mean().round(3),'| other signs read as it',(p[y!=n,i]>L).mean().round(4),{str(c):float((p[y==c,i]>L).mean().round(3)) for c in np.unique(y) if c!=n and (p[y==c,i]>L).mean()>.01})
xi,yi=ipn(True);q=P(xi);print('hands of people who rest, point and swipe, read as one of them',(q[:,1:].max(1)>L).mean().round(5),'of',len(q))
if '--write' in sys.argv:
    f=HERE+'/../../src/engine/nets.json';J=json.load(open(f));J['signs']=[[list(v.shape),base64.b64encode(v.numpy().astype('<f4').tobytes()).decode()] for v in net.state_dict().values()];json.dump(J,open(f,'w'),separators=(',',':'))
