# 逐張比對兩個截圖資料夾：python diff.py <前> <後> [容許的差異像素比例，預設 0]
import sys, os
from PIL import Image, ImageChops
import numpy as np
a, b = sys.argv[1], sys.argv[2]
tol = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
bad = 0; n = 0
for f in sorted(os.listdir(a)):
    if not f.endswith('.png'): continue
    pa = os.path.join(a, f); pb = os.path.join(b, f)
    if not os.path.exists(pb): print('缺', f); bad += 1; continue
    A = Image.open(pa).convert('RGB'); B = Image.open(pb).convert('RGB'); n += 1
    if A.size != B.size: print('尺寸不同', f, A.size, B.size); bad += 1; continue
    d = np.asarray(ImageChops.difference(A, B)).sum(axis=2)
    cnt = int((d > 0).sum()); frac = cnt / d.size
    mx = int(d.max())
    flag = 'OK ' if frac <= tol else 'DIFF'
    if frac > tol: bad += 1
    if cnt: print(flag, f, '差異像素', cnt, '比例 %.5f' % frac, '最大色差', mx)
print(f'比對 {n} 張，不同 {bad} 張')
