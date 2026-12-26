# Mean real hand per sign for the simulator and the tests.
import re,json,numpy as np
import os
HERE=os.path.dirname(os.path.abspath(__file__))
src=open(HERE+'/pose.py').read();exec(src[:src.index("X,T,*_=data(")])
x,y=load('train');gap=lambda a,t:np.linalg.norm(a[:,4]-a[:,t],axis=1)
up=lambda a:upright(a)[0]
def mean(a):
    a=up(a);m=np.median(a,0);d=np.abs(a-m).sum((1,2));return norm(a[np.argsort(d)[:len(a)//4]].mean(0)[None])[0]
out={}
for n,g in dict(palm='palm',fist='fist',two='two_up',point='one').items():
    a=x[y==g]
    if n=='point':a=a[(gap(a,8)>.6)&(gap(a,12)>.52)&(gap(a,20)>.52)]
    if n=='two':a=a[gap(a,8)>.6]
    print(n,len(a));out[n]=mean(a)
# The way they point is what they are, so these are not turned upright.
for n,g in dict(thumbUp='like',thumbDown='dislike',victory='peace').items():
    a=x[y==g];m=np.median(a,0);out[n]=norm(a[np.argsort(np.abs(a-m).sum((1,2)))[:len(a)//4]].mean(0)[None])[0]
out['index']=mean(x[y=='ok'])
for f,n in((1,'middle'),(2,'pinky')):out[n]=mean(synth(x,y,4000,f))
for n,a in out.items():print(n,[round(float(np.linalg.norm(a[4]-a[t])),2) for t in(8,12,20)])
json.dump({n:[[round(float(v),3) for v in q] for q in a] for n,a in out.items()},open(HERE+'/../../src/engine/hands.json','w'),separators=(',',':'))
