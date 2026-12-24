import torch,base64,json,numpy as np
import os
HERE=os.path.dirname(os.path.abspath(__file__))
def pack(sd): return [[list(v.shape),base64.b64encode(v.numpy().astype('<f4').tobytes()).decode()] for v in sd.values()]
json.dump({'pose':pack(torch.load('pose.pt')),'swipe':pack(torch.load('swipe.pt'))},open(HERE+'/../../src/engine/nets.json','w'),separators=(',',':'))
