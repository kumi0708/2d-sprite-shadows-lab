# tools/.frames/<name>/*.png を docs/images/<name>.gif にまとめる
import sys, glob, os
from PIL import Image

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
frames_dir = os.path.join(root, 'tools', '.frames')
out_dir = os.path.join(root, 'docs', 'images')
for name in sorted(os.listdir(frames_dir)):
    files = sorted(glob.glob(os.path.join(frames_dir, name, '*.png')))
    if not files:
        continue
    imgs = [Image.open(f).convert('RGB') for f in files]
    # 全フレーム共通のパレットを作ってちらつきを防ぐ
    sheet = Image.new('RGB', (imgs[0].width, imgs[0].height * min(len(imgs), 8)))
    for i, im in enumerate(imgs[:: max(1, len(imgs) // 8)][:8]):
        sheet.paste(im, (0, im.height * i))
    pal = sheet.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    q = [im.quantize(palette=pal, dither=Image.Dither.NONE) for im in imgs]
    out = os.path.join(out_dir, name + '.gif')
    q[0].save(out, save_all=True, append_images=q[1:], duration=66, loop=0, optimize=True)
    print(name, len(files), os.path.getsize(out) // 1024, 'KB')
