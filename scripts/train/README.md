# Training the hand networks

`src/engine/nets.json` holds two small networks, `src/engine/hands.json` one average real hand per sign. They were made on this computer from public hand landmark numbers. No picture and nothing of the user was used.

| Data | Used for | Licence |
| --- | --- | --- |
| [IPN HandS](https://github.com/GibranBenitez/IPN-hand/blob/master/README_HandS.md): MediaPipe Hands points of 200 webcam videos (`mph.zip`) and the annotations (`ann.zip`) | Swipes, hands at rest | CC BY 4.0 |
| [HaGRIDv2](https://github.com/hukenovs/hagrid): annotations with landmarks | Hand shapes, average hands | Its own variant of CC BY-SA 4.0. Read it before publishing Iris |

Put the files into `DATA/ipn` and `DATA/hagrid/annotations.zip`, create `DATA/work`, and run with Python 3.12, numpy and torch from inside `DATA/work`:

```
python -I …/prep_ipn.py DATA
python -I …/prep_hagrid.py DATA
python …/pose.py            # hand shapes, writes pose.pt
python …/swipe.py 1800 .85  # swipes, writes swipe.pt
python …/templates.py       # average hands
python …/export.py          # writes nets.json
```

`things.mjs` and `phones.mjs` measure the ready-made detector on COCO pictures. Nothing is trained there.

People are split, so nobody is in both training and test. Middle and little finger pinches are not in any of these data sets. They were made by moving the closed thumb and finger of the real "ok" sign onto other real hands.
