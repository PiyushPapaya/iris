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

## Finer networks

`assets/models/hand_fine.onnx` is [RTMPose-hand](https://huggingface.co/bukuroo/RTMPose-ONNX) (Apache 2.0) in half precision. `gaze_fine.onnx` is the graph of [UniGaze](https://github.com/ut-vision/UniGaze) ViT-B/16 without its weights, exported with opset 17 and turned to half precision; `gaze_fine.json` lists which published weight goes where, and `scripts/fetch-assets.mjs` puts them together. UniGaze may not be used commercially. Nothing was trained for either.

`pose_fine.py points.json [--write]` trains the hand shapes in `nets.json` again on joints that the finer network placed on HaGRID pictures.

Only for measuring: [Columbia Gaze](https://www.cs.columbia.edu/CAVE/databases/columbia_gaze/), MPIIFaceGaze, FreiHAND. All three are for research only, and nothing of them is in Iris.

`things_fine.onnx` is [D-FINE medium for Objects365](https://huggingface.co/onnx-community/dfine_m_obj365-ONNX) (Apache 2.0), unchanged. Its input is set to 512 x 288, as wide as a camera picture. Measured on 462 COCO pictures of people and 60 tablets of Open Images; none of them were in its training. Found, and in brackets seen in pictures without a label for it:

| Above 0.4 | EfficientDet-Lite2 | D-FINE |
| --- | --- | --- |
| Phone | 26 % (0) | 74 % (5.9) |
| Bottle, cup | 22 % (0) | 79 % (10.8) |
| Book | 10 % (0.2) | 30 % (5.1) |
| Laptop | 40 % (0.2) | 74 % (0.5) |

COCO's labels are not complete, so the numbers in brackets are too high.
