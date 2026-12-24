"""Compose leaf, needle and blossom cards from CC0 scans, and small sprite sheets."""
import os, json, urllib.request
import numpy as np
from scipy.ndimage import uniform_filter
from PIL import Image, ImageFilter, ImageDraw
from fetch_textures import get, files, OUT
R = np.random.default_rng(4)
def leafset(model, key):
    d = files(model); a = get(d[key+'_alpha']['1k']['png']['url']); a = np.array(a); a = a[..., 0] if a.ndim == 3 else a; a = (a >> 8 if a.dtype != np.uint8 else a).astype('uint8')
    return Image.fromarray(np.dstack([np.array(get(d[key+'_diff']['1k']['png']['url']).convert('RGB')), a]))
def crop(im, x0, y0, x1, y1): return im.crop(tuple(int(v*1024/480) for v in (x0, y0, x1, y1)))
def paste(card, leaf, x, y, ang, size, shade):
    w, h = leaf.size; k = size/h; l = leaf.resize((max(2, int(w*k)), max(2, int(h*k))), Image.LANCZOS); a = np.array(l).astype(float); a[..., :3] *= shade; l = Image.fromarray(np.clip(a, 0, 255).astype('uint8'))
    pad = Image.new('RGBA', (l.size[1]*2+4,)*2); pad.paste(l, (l.size[1]+2-l.size[0]//2, 2)); pad = pad.rotate(ang, Image.BICUBIC); card.alpha_composite(pad, (int(x-pad.size[0]/2), int(y-pad.size[1]/2))) if 0 <= x-pad.size[0]/2 and 0 <= y-pad.size[1]/2 and x+pad.size[0]/2 <= card.size[0] and y+pad.size[1]/2 <= card.size[1] else None
S = 512
def twig(draw, pts, w, c=(74, 58, 42, 255)): draw.line([tuple(p) for p in pts], fill=c, width=w, joint='curve')
def broad():
    src = leafset('island_tree_01', 'leaves'); L = [crop(src, *b) for b in ((78, 8, 165, 192), (245, 20, 312, 172), (5, 8, 72, 190))]
    L = [Image.fromarray(np.dstack([np.clip(np.array(l)[..., :3]*np.array([.80, 1.02, .9]), 0, 255).astype('uint8'), np.array(l)[..., 3]])) for l in L]
    c = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(c); ends = []
    for i in range(9):
        a = (i-4)*.30+R.normal()*.07; n = 150+R.random()*120; p = [(256, 505)]
        for t in np.linspace(.15, 1, 8): p.append((256+np.sin(a*(.6+.5*t))*n*1.45*t, 505-np.cos(a*(.6+.5*t))*n*1.5*t))
        twig(d, p, 4); ends += [(x, y, a) for x, y in p[2:]]
    R.shuffle(ends)
    for k in range(3):
        for x, y, a in ends:
            for s in (-1, 1): paste(c, L[R.integers(3)], x+R.normal()*14, y+R.normal()*14, -np.degrees(a)+s*(35+R.random()*50), 46+R.random()*24, .55+.18*k+R.random()*.22)
    return c
def fir():
    src = leafset('fir_tree_01', 'twig'); T = [crop(src, 145, 190, 312, 375), crop(src, 302, 215, 462, 402), crop(src, 312, 18, 455, 180)]; c = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(c); twig(d, [(256, 510), (250, 300), (256, 40)], 7)
    for k in range(3):
        for t in np.linspace(.02, .93, 13):
            for s in (-1, 1):
                w = (1-t)**.8*150+22; y = 470-t*400
                for q in np.linspace(-.05, 1, max(3, int(w/40))): paste(c, T[R.integers(3)], 254+s*w*q*.92, y-w*q*.42+R.normal()*5, -s*(58+R.random()*22), 84+R.random()*34, .55+.16*k+R.random()*.22)
    paste(c, T[2], 256, 92, 0, 120, 1); return c
def blossom():
    c = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(c); P = []
    for i in range(8):
        a = (i-3.5)*.33; p = [(256, 505)]
        for t in np.linspace(.15, 1, 9): p.append((256+np.sin(a*(.6+.5*t))*300*t, 505-np.cos(a*(.6+.5*t))*330*t))
        twig(d, p, 5, (64, 44, 40, 255)); P += p[2:]
    f = Image.new('RGBA', (96, 96)); q = ImageDraw.Draw(f)
    for i in range(5):
        a = i*2*np.pi/5; x, y = 48+np.sin(a)*22, 48-np.cos(a)*22; q.ellipse((x-19, y-19, x+19, y+19), fill=(250, 214, 224, 255)); q.ellipse((x-10, y-10, x+10, y+10), fill=(255, 232, 238, 255))
    q.ellipse((40, 40, 56, 56), fill=(214, 110, 130, 255))
    for i in range(9): a = i*.7; q.ellipse((46+np.sin(a)*13, 46+np.cos(a)*13, 50+np.sin(a)*13, 50+np.cos(a)*13), fill=(240, 200, 90, 255))
    for k in range(4):
        for x, y in P:
            for _ in range(3): paste(c, f, x+R.normal()*20, y+R.normal()*20, R.random()*360, 24+R.random()*12, .72+.09*k+R.random()*.08)
    return c
def maple():
    c = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(c); P = []
    m = Image.new('RGBA', (128, 128)); q = ImageDraw.Draw(m)
    for i, l in zip((-2, -1, 0, 1, 2), (.62, .9, 1, .9, .62)):
        a = i*.72; tip = (64+np.sin(a)*58*l, 70-np.cos(a)*58*l); q.polygon([(64, 74), (64+np.sin(a-.28)*34*l, 70-np.cos(a-.28)*34*l), tip, (64+np.sin(a+.28)*34*l, 70-np.cos(a+.28)*34*l)], fill=(120, 158, 62, 255)); q.line([(64, 74), tip], fill=(160, 190, 96, 255), width=2)
    q.line([(64, 72), (64, 122)], fill=(140, 120, 70, 255), width=3)
    for i in range(9):
        a = (i-4)*.30; p = [(256, 505)]
        for t in np.linspace(.15, 1, 8): p.append((256+np.sin(a*(.6+.5*t))*300*t, 505-np.cos(a*(.6+.5*t))*330*t))
        twig(d, p, 4); P += p[2:]
    for k in range(4):
        for x, y in P:
            for _ in range(2): paste(c, m, x+R.normal()*20, y+R.normal()*20, R.random()*360, 40+R.random()*20, .60+.13*k+R.random()*.2)
    return c
def bleed(im):
    """Spread colour under transparent texels so mipmaps do not darken the edges."""
    a = np.array(im).astype(np.float32); rgb, al = a[..., :3]*(a[..., 3:]/255), a[..., 3:]/255; out = a[..., :3].copy(); k = al[..., 0] < .5
    for r in (2, 6, 16, 48):
        f = lambda q: np.dstack([uniform_filter(q[..., i], 2*r+1, mode='constant') for i in range(q.shape[2])])
        b, w = f(rgb), f(al); m = k & (w[..., 0] > .003); out[m] = (b/np.maximum(w, 1e-4))[m]; k &= ~m
    out[k] = out[~k].mean(0) if (~k).any() else 90
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), a[..., 3]]).astype('uint8'))
A = Image.new('RGBA', (1024, 1024))
for i, f in enumerate((broad, fir, blossom, maple)): A.paste(bleed(f()), (i % 2*512, i//2*512))
A.save(OUT+'/leaves.webp', quality=82, alpha_quality=85, exact=True, method=6); print(os.path.getsize(OUT+'/leaves.webp')//1024, 'KB')
