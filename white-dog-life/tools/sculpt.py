"""Sculpt the game's animals from signed distance fields.

Every animal is a set of tapered capsules and ellipsoids, each tied to a bone.
The blended field is polygonised, decimated, and every vertex attribute
(normal, skin weights, colour, fur length, gloss) is evaluated from the field,
so one description yields mesh, rig and fur map.

Axes: +x left, +y up, +z forward. Units: metres.
"""
import json, os, sys
import numpy as np
from skimage.measure import marching_cubes
import fast_simplification as fs

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public/assets/animals')
V = lambda *a: np.array(a, np.float32)

class Sculpt:
    def __init__(s, voxel): s.p = []; s.cut = []; s.bones = []; s.extra = []; s.voxel = voxel; s.paint = None; s.spots = []; s.fine = 1.
    def bone(s, name, parent, pos): s.bones.append((name, parent, V(*pos)))
    def cone(s, bone, a, b, ra, rb, col, fur, k=.03, flat=None, gloss=.0):
        s.p.append(dict(t='c', bone=bone, a=V(*a), b=V(*b), ra=ra, rb=rb, col=col, fur=fur, k=k, flat=flat, gloss=gloss))
    def ell(s, bone, c, r, col, fur, k=.03, gloss=.0, rot=0):
        s.p.append(dict(t='e', bone=bone, a=V(*c), r=V(*r), col=col, fur=fur, k=k, gloss=gloss, rot=rot))
    # Distances. Everything off-centre is authored on the left (+x) and mirrored.
    @staticmethod
    def dist(q, P):
        if q['t'] == 'e':
            d = P - q['a']
            if q['rot']:
                c, n = np.cos(q['rot']), np.sin(q['rot']); d = np.stack([d[:, 0], c*d[:, 1]+n*d[:, 2], -n*d[:, 1]+c*d[:, 2]], 1)
            k0 = np.linalg.norm(d/q['r'], axis=1); k1 = np.linalg.norm(d/(q['r']**2), axis=1)
            return np.where(k1 > 1e-6, k0*(k0-1)/np.maximum(k1, 1e-6), -q['r'].min())
        a, b = q['a'], q['b']; ba = b-a; pa = P-a
        h = np.clip(pa@ba/max(ba@ba, 1e-9), 0, 1); d = pa-h[:, None]*ba
        if q['flat'] is not None: d = d*V(*q['flat'])
        return np.linalg.norm(d, axis=1)-(q['ra']+(q['rb']-q['ra'])*h)
    def field(s, P):
        P = P.copy(); P[:, 0] = np.abs(P[:, 0]); f = None
        for q in s.p:
            d = s.dist(q, P)
            if f is None: f = d; continue
            k = q['k']
            h = np.maximum(k-np.abs(f-d), 0)/k if k else 0
            f = np.minimum(f, d)-h*h*k*.25
        for c in s.cut:
            d = -s.dist(c, P); k = c['k']; h = np.maximum(k-np.abs(f-d), 0)/k
            f = np.maximum(f, d)+h*h*k*.25
        return f
    def build(s, tris, head_z=None, head_gain=1.6):
        lo = np.min([np.minimum(q['a'], q.get('b', q['a']))-np.max(q.get('r', [q.get('ra', 0), q.get('rb', 0)])) for q in s.p], 0)-.03
        hi = np.max([np.maximum(q['a'], q.get('b', q['a']))+np.max(q.get('r', [q.get('ra', 0), q.get('rb', 0)])) for q in s.p], 0)+.03
        v = s.voxel; nx = int(hi[0]/v)+2
        xs = np.arange(-1, nx)*v; ys = np.arange(lo[1], hi[1], v); zs = np.arange(lo[2], hi[2], v)
        G = np.stack(np.meshgrid(xs, ys, zs, indexing='ij'), -1).reshape(-1, 3).astype(np.float32)
        F = np.concatenate([s.field(g) for g in np.array_split(G, max(1, len(G)//400000))]).reshape(len(xs), len(ys), len(zs))
        F = np.concatenate([F[:1:-1], F[1:]], 0); x0 = -(len(xs)-2)*v
        vert, tri, *_ = marching_cubes(F, 0, spacing=(v, v, v)); vert = (vert+[x0, ys[0], zs[0]]).astype(np.float32)

        w = vert.copy()
        if head_z is not None:   # enlarge the head so decimation keeps more of it
            g = 1+(head_gain-1)*np.clip((vert[:, 2]-head_z)/.05, 0, 1)
            w *= g[:, None]
        res = []
        for n in tris:
            pv, pt = fs.simplify(w, tri.astype(np.uint32), target_count=n, agg=4)
            if head_z is not None:
                from scipy.spatial import cKDTree
                pv = pv/g[cKDTree(w).query(pv)[1]][:, None]
            pv = pv.astype(np.float32)
            for _ in range(3): pv -= s.normal(pv)*s.field(pv)[:, None]*.8
            res.append(s.attrs(pv, pt))
        return res
    def normal(s, P, e=.002):
        g = np.stack([s.field(P+np.eye(3, dtype=np.float32)[i]*e)-s.field(P-np.eye(3, dtype=np.float32)[i]*e) for i in range(3)], 1)
        return g/np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
    def attrs(s, P, T):
        names = [b[0] for b in s.bones]; N = s.normal(P); left = P[:, 0] >= 0
        A = P.copy(); A[:, 0] = np.abs(A[:, 0])
        D = np.full((len(P), len(names)), 9., np.float32); W = np.zeros((len(P), len(s.p)), np.float32)
        for i, q in enumerate(s.p):
            d = s.dist(q, A); W[:, i] = np.exp(-np.maximum(d+.012, 0)/.006)*(1 if d is not None else 0)
            b = q['bone']
            if b+'L' in names:
                for side, m in (('L', left), ('R', ~left)):
                    j = names.index(b+side); D[:, j] = np.where(m, np.minimum(D[:, j], d), D[:, j])
            else: j = names.index(b); D[:, j] = np.minimum(D[:, j], d)
        sk = np.exp(-(D-D.min(1, keepdims=True))/(s.voxel*3.2)); idx = np.argsort(-sk, 1)[:, :4]; sw = np.take_along_axis(sk, idx, 1); sw /= sw.sum(1, keepdims=True)
        W = np.maximum(W, 1e-12); W /= W.sum(1, keepdims=True)
        col = W@np.array([q['col'] for q in s.p], np.float32); fur = W@np.array([q['fur'] for q in s.p], np.float32); gl = W@np.array([q['gloss'] for q in s.p], np.float32)
        for c in s.cut:
            m = np.clip(1.6-np.abs(s.dist(c, A))/(.004*s.fine), 0, 1); col = col*(1-m[:, None])+V(*c['col'])*m[:, None]; fur = fur*(1-m); gl = np.maximum(gl, m*.5)
        for c, r, cc, g in s.spots:
            m = np.clip((r-np.linalg.norm(A-V(*c), axis=1))/(.006*s.fine)+.5, 0, 1); col = col*(1-m[:, None])+V(*cc)*m[:, None]; fur *= 1-m; gl = np.maximum(gl, m*g)
        if s.paint: col = s.paint(P, N, col, fur)
        out = [P, N, col, fur, gl, idx, sw, T]
        for pv, pn, pc, pg, pb, pt in s.extra:
            b = np.zeros((len(pv), 4), int); b[:, 0] = names.index(pb); bw = np.zeros((len(pv), 4)); bw[:, 0] = 1
            n0 = len(out[0]); add = [pv, pn, pc, np.zeros(len(pv)), np.full(len(pv), pg), b, bw, pt+n0]
            out = [np.concatenate([a, c]) for a, c in zip(out, add)]
        return out
    def sphere(s, bone, c, r, col, gloss, n=14, m=10, cap=None, dome=None):
        """Eyeball, or an eyelid when `cap` limits it to a dome."""
        th = np.linspace(0, cap or np.pi, m+1); ph = np.linspace(0, 2*np.pi, n+1)
        t, p = np.meshgrid(th, ph, indexing='ij')
        # The pole points along `dome`.
        z = V(*(dome or (0, 0, 1))); z /= np.linalg.norm(z); x = np.cross(V(0, 1, .01), z); x /= np.linalg.norm(x); y = np.cross(z, x)
        nrm = np.sin(t)[..., None]*np.cos(p)[..., None]*x+np.sin(t)[..., None]*np.sin(p)[..., None]*y+np.cos(t)[..., None]*z
        nrm = nrm.reshape(-1, 3); T = []
        for i in range(m):
            for j in range(n): a = i*(n+1)+j; b = a+n+1; T += [[a, b, a+1], [a+1, b, b+1]]
        cc = np.array([col(x) if callable(col) else col for x in t.reshape(-1)], np.float32)
        s.extra.append(((V(*c)+nrm*r).astype(np.float32), nrm.astype(np.float32), cc, gloss, bone, np.array(T)))
    def tube(s, bone, pts, rs, col, gloss, n=7, flat=1.):
        pts = np.array(pts, np.float32); T = []; vs = []; ns = []
        for i, (p, r) in enumerate(zip(pts, rs)):
            d = pts[min(i+1, len(pts)-1)]-pts[max(i-1, 0)]; d /= np.linalg.norm(d)
            x = np.cross(d, V(.1, .2, 1) if abs(d[1]) > .7 else V(0, 1, 0)); x /= np.linalg.norm(x); y = np.cross(x, d)
            for j in range(n+1): q = 2*np.pi*j/n; o = np.cos(q)*x+np.sin(q)*y*flat; vs.append(p+o*r); ns.append(np.cos(q)*x*flat+np.sin(q)*y)
        for i in range(len(pts)-1):
            for j in range(n): a = i*(n+1)+j; b = a+n+1; T += [[a, a+1, b], [a+1, b+1, b]]
        vs = np.array(vs, np.float32); ns = np.array(ns, np.float32); ns /= np.linalg.norm(ns, axis=1, keepdims=True)
        T = np.array(T); f = vs[T]; fn = np.cross(f[:, 1]-f[:, 0], f[:, 2]-f[:, 0]); 
        if (fn*ns[T[:, 0]]).sum() < 0: T = T[:, ::-1]
        s.extra.append((vs, ns, np.tile(V(*col), (len(vs), 1)), gloss, bone, T))

def save(name, s, lods, meta):
    os.makedirs(OUT, exist_ok=True); blob = b''; L = []
    for P, N, col, fur, gl, idx, sw, T in lods:
        scale = float(np.abs(P).max()); w = np.round(sw*255).astype(int); w[:, 0] += 255-w.sum(1)
        parts = [('position', np.round(P/scale*32767).astype('<i2')), ('normal', np.round(np.clip(N, -1, 1)*127).astype('i1')),
                 ('color', np.round(np.clip(col, 0, 1)*255).astype('u1')), ('fur', np.stack([np.clip(fur/.1, 0, 1)*255, np.clip(gl, 0, 1)*255], 1).round().astype('u1')),
                 ('skinIndex', idx.astype('u1')), ('skinWeight', w.astype('u1')), ('index', T.astype('<u2'))]
        e = dict(scale=scale, verts=len(P), tris=len(T))
        for k, a in parts:
            while len(blob) % 4: blob += b'\0'
            e[k] = [len(blob), a.size]; blob += a.tobytes()
        L.append(e)
    head = json.dumps(dict(name=name, bones=[[b, p, [round(float(x), 4) for x in pos]] for b, p, pos in s.bones], lods=L, **meta)).encode()
    head += b' '*(-len(head) % 4)
    open(f'{OUT}/{name}.bin', 'wb').write(np.array([len(head)], '<u4').tobytes()+head+blob)
    print(name, [(l['verts'], l['tris']) for l in L], (len(blob)+len(head))//1024, 'KB')

PINK = (.62, .32, .32); BLACK = (.12, .11, .11)

def quadruped(name, c, tris=(9000, 3000, 900), voxel=.005):
    """One four-legged animal from a table of proportions."""
    S = c['S']                      # overall scale (shoulder height / 0.56)
    g = lambda k, d: c.get(k, d)
    leg = g('leg', 1.); ln = g('len', 1.); fat = g('fat', 1.); thin = g('legfat', 1.); hs = g('head', 1.); mz = g('muzzle', 1.); F = g('fur', 1.)
    col = c['col']; col2 = g('belly', col); pawc = g('paw', col); face = g('face', col)
    s = Sculpt(voxel*max(S, .32)); s.fine = min(1., S*1.1); up = .155*(leg-1)*2    # longer legs lift the trunk
    f = lambda x, y, z: (x*S, (y+up)*S, z*S*ln)
    ny, nz = g('neck', (.63, .36)); k = .045*S
    hp = np.array([0, ny+.055, nz+.03])                     # skull centre
    H = lambda x, y, z: (x*hs*S, (hp[1]+up+y*hs)*S, (hp[2]*ln+z*hs)*S)
    hips = (0, .455, -.22); chest = (0, .45, .13)
    s.bone('hips', None, f(*hips)); s.bone('spine', 'hips', f(0, .465, -.06)); s.bone('chest', 'spine', f(0, .455, .10))
    s.bone('neck', 'chest', f(0, .50, .22)); s.bone('head', 'neck', f(0, ny, nz)); s.bone('jaw', 'head', H(0, -.045, .025))
    ear = g('ear', 'prick'); ez = g('earlen', 1.)
    for sd, n in ((1, 'L'), (-1, 'R')): s.bone('ear'+n, 'head', H(sd*.052, .045, -.012))
    er = .0150*g('eye', 1.); eye = np.array([g('eyex', .0395), .0125, g('eyez', .0615)]) 
    for sd, n in ((1, 'L'), (-1, 'R')): s.bone('lid'+n, 'head', H(sd*eye[0], eye[1], eye[2]))
    # Trunk
    fu = lambda x: x*F
    s.cone('hips', f(0, .455, -.26), f(0, .46, -.07), .112*fat*S, .118*fat*S, col, fu(.034), k)
    s.cone('spine', f(0, .458, -.08), f(0, .45, .08), .12*fat*S, .138*fat*S, col, fu(.034), k)
    s.ell('spine', f(0, .42, 0), (.10*fat*S, .10*fat*S, .2*S*ln), col2, fu(.034), k)
    s.ell('chest', f(0, .43, .13), (.135*fat*S, .15*fat*S, .16*S*ln), col, fu(.038), k)
    s.ell('chest', f(0, .42, .23), (.095*fat*S, .11*fat*S, .09*S), col2, fu(.05), k)
    nr = g('neckr', 1.)
    s.cone('neck', f(0, .495, .20), f(0, ny-.02, nz-.03), .115*nr*S, .085*nr*S, col, fu(.05), k)
    # Head
    s.ell('head', H(0, .0, 0), (.076*hs*S, .070*hs*S, .080*hs*S), face, fu(.014), .03*S)
    s.ell('head', H(.040, -.026, .012), (.044*hs*S, .044*hs*S, .052*hs*S), col2, fu(g('cheek', .026)), .03*S)
    s.ell('head', H(.027, .026, .046), (.028*hs*S, .02*hs*S, .03*hs*S), face, fu(.008), .025*S)      # brow
    mw = g('mw', 1.)
    s.cone('head', H(0, -.016, .055), H(0, -.024, .055+.095*mz), .045*mw*hs*S, .027*mw*hs*S, g('muz', col2), fu(.0045), .025*S)
    s.ell('head', H(.013*mw, -.036, .055+.082*mz), (.016*mw*hs*S, .017*hs*S, .026*hs*S), g('muz', col2), fu(.004), .012*S)   # lip pads
    nose = (0, -.008, .055+.118*mz); ns = g('nose', 1.)
    s.ell('head', H(*nose), (.0165*ns*hs*S, .0125*ns*hs*S, .013*hs*S), g('nosec', BLACK), 0, .006*S, gloss=.75)
    s.cone('jaw', H(0, -.060, .035), H(0, -.074, .055+.075*mz), .027*mw*hs*S, .0155*mw*hs*S, col2, fu(.005), 0.004)
    s.cone('jaw', H(0, -.055, -.005), H(0, -.060, .035), .03*hs*S, .027*mw*hs*S, col2, fu(.02), .02*S)
    # Mouth: a wedge between upper and lower jaw
    s.cut.append(dict(t='c', a=V(*H(0, -.044, .047)), b=V(*H(0, -.062, .075+.10*mz)), ra=.0055*hs*S, rb=(.0055+.006*mz)*hs*S, flat=(.22, 1, 1), k=.004*S, col=(.20, .07, .07)))
    # Nostrils, eye sockets
    s.spots.append((H(nose[0], nose[1]+.001, nose[2]+.003), .0165*ns*hs*S, g('nosec', BLACK), .8))
    s.spots.append((H(.0075*ns, -.010, nose[2]+.0095), .0042*hs*S, (.0, .0, .0), .3))
    s.spots.append((H(*eye), er*1.24*hs*S, g('rim', BLACK), .55))
    s.cut.append(dict(t='e', a=V(*H(*eye)), r=V(1, 1, 1)*er*.98*hs*S, rot=0, k=.004*S, col=g('rim', BLACK)))
    iris = g('iris', (.25, .12, .05)); pr = g('pupil', .42)
    def eyec(t): return (.02, .02, .02) if t < pr else ((iris if t < .86 else (.10, .06, .04)) if t < 1.0 else (.55, .50, .47) if t < 1.6 else (.16, .10, .10))
    for sd, n in ((1, 'L'), (-1, 'R')):
        o = H(sd*eye[0], eye[1], eye[2]); d = (sd*g('eyeout', .42), .06, 1)
        s.sphere('head', o, er*hs*S, eyec, 1., 16, 14, dome=d)
        s.sphere('lid'+n, o, er*1.07*hs*S, tuple(np.array(face)*.80), .1, 12, 5, cap=1.2, dome=(sd*.1, 1, -1.15))
    # Tongue
    s.bone('tongue', 'jaw', H(0, -.056, .03))
    s.tube('tongue', [H(0, -.056, .03), H(0, -.0605, .06), H(0, -.066, .06+.05*mz), H(0, -.072, .064+.078*mz)], [.013*mw*hs*S, .016*mw*hs*S, .0155*mw*hs*S, .006*hs*S], (.72, .30, .32), .6, 8, .35)
    # Ears
    e0 = np.array([.050, .045, -.012])
    if ear == 'prick':
        tip = e0+np.array([.020, .082*ez, .006]); a, b = H(*e0), H(*tip)
        s.cone('ear', a, b, .034*g('earw', 1.)*hs*S, .007*hs*S, g('earc', face), fu(.007), .016*S, flat=(1, 1, 2.1))
        m = (np.array(a)+np.array(b))/2; s.cut.append(dict(t='c', a=V(*(np.array(a)*.8+np.array(b)*.2+V(.001*S, 0, .021*hs*S)))[:3], b=V(*(np.array(a)*.25+np.array(b)*.75+V(0, 0, .012*hs*S))), ra=.021*g('earw', 1.)*hs*S, rb=.004*hs*S, flat=(1, 1, 1.6), k=.006*S, col=(.60, .40, .37)))
    elif ear == 'drop':
        s.cone('ear', H(*e0), H(e0[0]+.030, e0[1]-.015, .005), .022*hs*S, .024*hs*S, g('earc', face), fu(.008), .012*S, flat=(1.6, 1, 1))
        s.cone('ear', H(e0[0]+.030, e0[1]-.015, .005), H(e0[0]+.034, e0[1]-.085*ez, .018), .024*hs*S, .013*hs*S, g('earc', face), fu(.008), .012*S, flat=(1.9, 1, 1))
    elif ear == 'side':       # deer, sheep
        tip = e0+np.array([.085*ez, .035*ez, -.015]); s.cone('ear', H(*e0), H(*(e0*.45+tip*.55)), .014*hs*S, .024*hs*S, g('earc', face), fu(.006), .014*S, flat=(1, 1, 1.9))
        s.cone('ear', H(*(e0*.45+tip*.55)), H(*tip), .024*hs*S, .006*hs*S, g('earc', face), fu(.006), .01*S, flat=(1, 1, 1.9))
    # Tail
    tl = g('tail', 'curl'); tf = g('tailfur', .065); tr = g('tailr', 1.); tc = g('tailc', col)
    pts = {'curl': [(0, .50, -.335), (0, .60, -.395), (0, .685, -.33), (0, .675, -.225), (0, .62, -.165)],
           'down': [(0, .48, -.34), (0, .42, -.43), (0, .33, -.49), (0, .25, -.53), (0, .19, -.58)],
           'up': [(0, .49, -.34), (0, .56, -.43), (0, .66, -.48), (0, .75, -.46), (0, .82, -.42)],
           'stub': [(0, .49, -.35), (0, .495, -.375), (0, .49, -.395), (0, .48, -.41), (0, .47, -.42)]}[tl]
    pts = [f(*p) for p in pts]; rr = np.array([.034, .040, .040, .034, .018])*tr*S
    for i in range(4):
        s.bone(f'tail{i+1}', 'hips' if i == 0 else f'tail{i}', pts[i]); s.cone(f'tail{i+1}', pts[i], pts[i+1], rr[i], rr[i+1], tc if i < 3 else g('tailtip', tc), fu(tf), .02*S)
    # Legs
    yl = lambda y: y*leg if y < .31 else y+up            # joints below the elbow stretch
    L = lambda x, y, z: (x*S*g('stance', 1.), yl(y)*S, z*S*ln)
    lf = lambda x: x*thin*S; furl = g('legfur', .010)
    j = dict(fU=(.074, .42, .185), fL=(.079, .30, .125), fF=(.079, .105, .150), hU=(.072, .44, -.245), hL=(.084, .30, -.175), hF=(.080, .155, -.315))
    hoof = g('hoof', False)
    for sd, n in ((1, 'L'), (-1, 'R')):
        for b, pa in (('fU', 'chest'), ('fL', 'fU'), ('fF', 'fL'), ('hU', 'hips'), ('hL', 'hU'), ('hF', 'hL')):
            p = j[b]; s.bone(b+n, pa if pa in ('chest', 'hips') else pa+n, L(sd*p[0], p[1], p[2]))
    th = g('thigh', 1.)
    s.cone('fU', L(*j['fU']), L(*j['fL']), .070*S*g('shoulder', 1.), lf(.045), col, fu(.030), k)
    s.cone('fL', L(*j['fL']), L(*j['fF']), lf(.043), lf(.026), pawc, fu(furl*1.4), .02*S)
    s.cone('hU', L(*j['hU']), L(*j['hL']), .092*S*th, lf(.058)*th, col, fu(.034), k)
    s.cone('hL', L(*j['hL']), L(*j['hF']), lf(.052)*min(th, 1.2), lf(.0245), pawc, fu(furl*2.2), .045*S)
    for b, z in (('fF', .195), ('hF', -.262)):
        a = j[b]; ank = L(*a); base = L(a[0], .040, z-.022)
        s.cone(b, ank, base, lf(.0255), lf(.024), pawc, fu(furl), .016*S)
        ps = g('pawsize', 1.)
        if hoof: s.cone(b, L(a[0], .034, z-.012), L(a[0], .012, z+.004), lf(.024), lf(.029), (.18, .15, .13), 0, .006*S, gloss=.4)
        else:
            q = L(a[0], .026, z); s.ell(b, (q[0], .026*S, q[2]), (.033*ps*S, .024*S, .044*ps*S), pawc, fu(furl*.6), .015*S)
            for t, (tx, tz) in enumerate(((-.024, .016), (-.0085, .030), (.0085, .030), (.024, .016))):
                s.ell(b, (q[0]+tx*ps*S, .018*S, q[2]+tz*ps*S), (.0105*ps*S, .0155*S, .0185*ps*S), pawc, fu(furl*.4), .006*S)
                s.ell(b, (q[0]+tx*ps*S, .012*S, q[2]+(tz+.0175)*ps*S), (.0032*S, .0034*S, .0075*S), g('claw', (.12, .10, .09)), 0, .002*S, gloss=.4)
    if c.get('antler'):
        for sd in (1, -1):
            q = lambda *a: H(sd*a[0], a[1], a[2]); w = (.33, .25, .17)
            s.tube('head', [q(.03, .055, .0), q(.05, .13, -.03), q(.11, .23, -.05), q(.13, .34, -.01), q(.10, .43, .05)], np.array([.013, .011, .010, .008, .003])*hs*S, w, .15)
            s.tube('head', [q(.04, .10, -.02), q(.05, .15, .05), q(.045, .19, .09)], np.array([.009, .007, .002])*hs*S, w, .15)
            s.tube('head', [q(.12, .27, -.04), q(.17, .32, -.03), q(.19, .39, .0)], np.array([.009, .006, .002])*hs*S, w, .15)
            s.tube('head', [q(.13, .34, -.01), q(.16, .40, .01), q(.17, .46, .04)], np.array([.008, .005, .002])*hs*S, w, .15)
    s.paint = c.get('paint')
    lods = s.build(tris, head_z=(hp[2]*ln-.06*hs)*S)
    save(name, s, lods, dict(kind='quad', S=S, height=(.60+up)*S, eyeH=H(0, .02, .07), eyeR=er*hs*S, headTop=H(0, .07, -.005), headScale=hs*S, nose=H(*nose), neckR=.1*nr*S))

def bird(name, c, tris=(2600, 700), voxel=.0032):
    S = c['S']; g = lambda k, d: c.get(k, d); s = Sculpt(max(voxel*S/.16*1.2, .0011))
    f = lambda x, y, z: (x*S, y*S, z*S); col = c['col']; bel = g('belly', col); hd = g('headc', col); L = g('leglen', .3); nk = g('necklen', .0)
    y = L+.34; hx = (0, y+.42+nk, .36+nk*.35)
    s.bone('hips', None, f(0, y, 0)); s.bone('neck', 'hips', f(0, y+.16, .22)); s.bone('head', 'neck', f(*hx)); s.bone('tail1', 'hips', f(0, y+.02, -.38))
    for sd, n in ((1, 'L'), (-1, 'R')):
        s.bone('wing'+n, 'hips', f(sd*.18, y+.16, .14)); s.bone('wtip'+n, 'wing'+n, f(sd*.55, y+.16, .10)); s.bone('leg'+n, 'hips', f(sd*.12, L+.06, -.02))
    k = .1*S
    s.cone('hips', f(0, y+.03, .14), f(0, y, -.20), .27*S*g('fat', 1), .20*S, col, .02*S, k); s.ell('hips', f(0, y-.05, .08), (.24*S*g('fat', 1), .24*S, .32*S), bel, .02*S, k)
    s.cone('neck', f(0, y+.14, .22), f(hx[0], hx[1]-.05, hx[2]-.03), .20*S*g('nk', 1), .14*S*g('nk', 1), g('neckc', col), .02*S, k)
    s.ell('head', f(*hx), (.145*S, .15*S, .165*S), hd, .01*S, .06*S)
    b = g('beak', .16); bw = g('beakw', 1.)
    s.cone('head', f(0, hx[1]-.02, hx[2]+.12), f(0, hx[1]-.05*(1 if bw < 1.5 else 1.4), hx[2]+.14+b), .048*S*min(bw, 1.6), .012*S*bw*bw, g('beakc', (.75, .45, .08)), 0, .02*S, flat=(1/bw, 1, 1) if bw > 1 else None, gloss=.4)
    if g('comb', 0):
        for i in range(4): s.ell('head', f(0, hx[1]+.14+.02*(i in (1, 2)), hx[2]+.10-i*.07), (.018*S, .06*S, .045*S), (.78, .10, .08), 0, .01*S)
        s.ell('head', f(.02, hx[1]-.16, hx[2]+.13), (.02*S, .06*S, .035*S), (.78, .10, .08), 0, .01*S)
    s.cone('tail1', f(0, y+.02, -.32), f(0, y+g('taily', .02), -.42-g('taill', .28)), .11*S, .10*S, g('tailc', col), .02*S, .05*S, flat=(.7, 2.6, 1))
    for sd, n in ((1, 'L'), (-1, 'R')):
        o = f(sd*.105, hx[1]+.03, hx[2]+.095); s.sphere('head', o, .036*S, lambda t: (.004,)*3 if t < .9 else (.10, .05, .02), 1., 10, 8, dome=(sd, .1, .45))
        lc = g('legc', (.55, .30, .10)); a = L+.06
        s.tube('leg'+n, [f(sd*.12, a+.05, -.02), f(sd*.12, a*.5, -.05), f(sd*.12, .03, -.02)], np.array([.05, .026, .024])*S, lc, .2, 5)
        for q in (-.5, 0, .5): s.tube('leg'+n, [f(sd*.12, .03, -.03), f(sd*.12+np.sin(q)*.13, .018, -.03+np.cos(q)*.16)], np.array([.024, .010 if bw < 1.5 else .05])*S, lc, .2, 5, .5)
        # Wings: thin feathered plates, folded by the animation
        wc = np.array(g('wing', col)); wt = np.array(g('wingtip', wc)); span = g('span', 1.); vs = []; cs = []; T = []; W = 9; Q = 4
        for top in (0, 1):
            for i in range(W+1):
                u = i/W; x = .16+u*.95*span; ch = (.40-.22*u*u)*(1 if u < .97 else .5); z0 = .20-.10*u*u-.05*u
                for q in range(Q+1):
                    v = q/Q; edge = .05*(q == Q)*(i % 2)
                    vs.append(f(sd*x, y+.16+(.022 if top else -.012)*(1-u*.6)*np.sin(np.pi*min(v*.9+.08, 1)), z0-v*ch+edge)); cs.append(wc*(1-.18*(i % 2)*(q > 1)) if u < .7 else wt)
            o0 = top*(W+1)*(Q+1)
            for i in range(W):
                for q in range(Q):
                    a = o0+i*(Q+1)+q; b2 = a+Q+1; t = [[a, b2, a+1], [a+1, b2, b2+1]]
                    if (sd > 0) == (top == 1): t = [x[::-1] for x in t]
                    T += t
        vs = np.array(vs, np.float32); half = (W+1)*(Q+1); nn = np.zeros_like(vs); nn[:half, 1] = -1; nn[half:, 1] = 1; cs = np.array(cs, np.float32); T = np.array(T); T = T[:, ::-1] if False else T
        # Split at mid-span between the wing bones, sharing no vertices.
        mid = np.abs(vs[:, 0]) > .56*S
        for bone, sel in (('wing'+n, ~mid), ('wtip'+n, mid)):
            tt = T[sel[T].sum(1) >= (2 if bone[1] == 'i' else 2)]; used = np.unique(tt); mp = np.zeros(len(vs), int); mp[used] = np.arange(len(used))
            s.extra.append((vs[used], nn[used], cs[used], .1, bone, mp[tt]))
    s.paint = c.get('paint'); lods = s.build(tris); save(name, s, lods, dict(kind='bird', S=S, height=hx[1]*S, legH=(L+.06)*S))

def noise(P, f): return np.sin(P[:, 0]*f*1.3+np.sin(P[:, 1]*f)*1.7)*np.sin(P[:, 1]*f*.9+np.sin(P[:, 2]*f*1.1)*1.5)*np.sin(P[:, 2]*f+np.sin(P[:, 0]*f*.7)*1.9)
def tabby(dark):
    def go(P, N, col, fur):
        w = np.clip((np.sin(P[:, 2]*95+np.sin(P[:, 1]*30)*1.2+np.abs(P[:, 0])*20)*.5+.1)*3, 0, 1)*np.clip((N[:, 1]+.55)*1.5, 0, 1)*(fur > .0008); return col*(1-w[:, None]*.75)+V(*dark)*w[:, None]*.75
    return go
def calico(P, N, col, fur):
    n = noise(P, 16); o = (n > .12)[:, None]; b = (n < -.2)[:, None]; m = (fur > .0008)[:, None]
    return np.where(o & m, V(.80, .45, .18), np.where(b & m, V(.17, .15, .14), col))
def deer_spots(P, N, col, fur):
    q = np.floor(P*22); r = P*22-q-.5; h = np.sin(q@V(12.9, 78.2, 37.7)); m = (np.linalg.norm(r+h[:, None]*.15, axis=1) < .2) & (np.abs(P[:, 2]) < .36) & (P[:, 1] > .68) & (N[:, 1] > -.3); return np.where(m[:, None], V(.85, .78, .66), col)

W = (.93, .915, .885)
A = {
 'hero': lambda: quadruped('hero', dict(S=1., leg=.93, legfat=1.14, head=1.16, neck=(.612, .335), neckr=1.05, fat=1.04, fur=1.12, cheek=.036, earlen=.78, earw=1.12, muzzle=.92, mw=1.06, tailr=1.12, tailfur=.075, col=W, belly=(.95, .935, .91), earc=(.93, .90, .85), muz=(.95, .94, .92)), (9000, 3500), .0045),
 'shiba': lambda: quadruped('shiba', dict(S=.72, col=(.78, .50, .27), belly=(.90, .83, .72), paw=(.86, .74, .58), face=(.78, .50, .27), muz=(.90, .84, .75), fur=.45, fat=.92, neckr=.9, tailfur=.07, legfur=.012), (6000, 1500)),
 'lab': lambda: quadruped('lab', dict(S=1.0, col=(.17, .155, .145), fur=.22, fat=.93, ear='drop', tail='up', tailfur=.05, tailr=.75, muzzle=1.05, mw=1.15, head=1.05, neckr=.9, iris=(.16, .07, .02)), (6000, 1500)),
 'corgi': lambda: quadruped('corgi', dict(S=.62, leg=.62, len=1.3, col=(.80, .53, .30), belly=(.92, .88, .82), paw=(.92, .88, .82), muz=(.92, .88, .82), tail='stub', tailfur=.05, fur=.55, earlen=1.15, earw=1.15, head=1.2, legfat=1.15), (6000, 1500)),
 'cat': lambda: quadruped('cat', dict(S=.46, col=(.66, .60, .52), belly=(.82, .78, .72), face=(.68, .62, .54), muz=(.88, .85, .80), fur=.45, fat=.80, legfat=.78, head=1.12, muzzle=.42, mw=.85, neck=(.60, .32), neckr=.78, tail='up', tailr=.62, tailfur=.035, earlen=.85, earw=1.05, eye=1.18, eyex=.037, eyez=.0535, iris=(.42, .50, .10), pupil=.30, eyeout=.25, nose=.55, nosec=(.55, .26, .24), cheek=.02, paint=tabby((.20, .16, .13))), (6000, 1500), .0044),
 'calico': lambda: quadruped('calico', dict(S=.45, col=(.90, .87, .83), belly=(.92, .90, .87), fur=.5, fat=.84, legfat=.78, head=1.12, muzzle=.42, mw=.85, neck=(.60, .32), neckr=.78, tail='up', tailr=.62, tailfur=.035, earlen=.85, earw=1.05, eye=1.18, eyex=.037, eyez=.0535, iris=(.55, .38, .06), pupil=.30, eyeout=.25, nose=.55, nosec=(.60, .30, .28), cheek=.02, paint=calico), (6000, 1500), .0044),
 'fox': lambda: quadruped('fox', dict(S=.68, col=(.80, .42, .16), belly=(.86, .80, .74), paw=(.16, .12, .10), muz=(.80, .62, .48), earc=(.14, .08, .05), fat=.76, legfat=.75, neckr=.8, tail='down', tailr=1.35, tailfur=.075, tailtip=(.92, .90, .86), fur=.6, muzzle=1.12, mw=.75, earlen=1.2, earw=1.1, iris=(.50, .28, .05)), (6000, 1500)),
 'rabbit': lambda: quadruped('rabbit', dict(S=.36, leg=.62, len=.74, col=(.58, .47, .37), belly=(.80, .75, .68), fur=.55, fat=1.15, head=1.32, muzzle=.30, mw=.9, neck=(.56, .33), neckr=.95, earlen=1.75, earw=.72, eye=1.3, eyex=.0535, eyez=.036, eyeout=2.2, nose=.6, nosec=(.45, .25, .22), tail='stub', tailr=1.25, tailfur=.05, tailc=(.90, .87, .82), th=1., thigh=1.25, legfat=1.05, pawsize=1.1, paint=None), (5000, 1200), .0046),
 'deer': lambda: quadruped('deer', dict(S=1.45, leg=1.42, len=.92, col=(.62, .42, .26), belly=(.70, .60, .47), paw=(.55, .40, .27), muz=(.42, .28, .17), fur=.18, fat=.80, legfat=.60, neck=(.80, .40), neckr=.68, head=.82, muzzle=1.15, mw=.85, ear='side', earlen=1.1, tail='stub', tailc=(.88, .84, .78), tailfur=.05, hoof=True, eye=1.25, eyex=.050, eyeout=1.1, antler=True, shoulder=.9, paint=deer_spots), (6500, 1600)),
 'doe': lambda: quadruped('doe', dict(S=1.28, leg=1.40, len=.92, col=(.66, .46, .29), belly=(.72, .62, .50), paw=(.57, .42, .28), muz=(.45, .31, .20), fur=.18, fat=.80, legfat=.58, neck=(.79, .40), neckr=.62, head=.84, muzzle=1.08, mw=.8, ear='side', earlen=1.2, tail='stub', tailc=(.88, .84, .78), tailfur=.05, hoof=True, eye=1.3, eyex=.050, eyeout=1.1, shoulder=.9, paint=deer_spots), (6500, 1600)),
 'sheep': lambda: quadruped('sheep', dict(S=1.05, leg=.95, len=1.0, col=(.80, .76, .67), belly=(.78, .74, .65), paw=(.20, .17, .15), face=(.22, .19, .17), muz=(.24, .20, .18), earc=(.20, .17, .15), fur=1.0, legfur=.003, cheek=.004, fat=1.32, legfat=.72, neck=(.58, .38), neckr=1.05, head=.98, muzzle=.9, ear='side', tail='stub', tailr=1.2, tailfur=.03, hoof=True, eyex=.050, eyeout=1.1, iris=(.35, .22, .06)), (6000, 1500)),
 'sparrow': lambda: bird('sparrow', dict(S=.11, col=(.55, .40, .27), belly=(.74, .68, .60), headc=(.50, .32, .20), wing=(.48, .35, .24), wingtip=(.14, .10, .08), beak=.09, beakc=(.12, .10, .09), leglen=.22)),
 'gull': lambda: bird('gull', dict(S=.30, col=(.90, .90, .90), belly=(.94, .94, .94), wing=(.55, .58, .62), wingtip=(.15, .15, .17), beak=.20, beakc=(.85, .55, .06), leglen=.28, span=1.5, fat=.85)),
 'duck': lambda: bird('duck', dict(S=.34, col=(.42, .34, .27), belly=(.66, .62, .56), neckc=(.24, .14, .09), headc=(.05, .32, .20), wing=(.36, .30, .25), wingtip=(.16, .13, .12), beak=.17, beakw=1.45, beakc=(.72, .58, .08), leglen=.10, legc=(.80, .36, .06), necklen=.10, tailc=(.86, .84, .80), taill=.14)),
 'chicken': lambda: bird('chicken', dict(S=.36, col=(.88, .85, .79), neckc=(.90, .87, .80), belly=(.90, .88, .84), wing=(.82, .78, .70), wingtip=(.70, .64, .55), beak=.12, comb=1, leglen=.36, legc=(.70, .50, .12), fat=1.12, span=.75, taily=.30, taill=.20, necklen=.06)),
}
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    names = sys.argv[1:] or list(A)
    if len(names) == 1: A[names[0]]()
    else:
        import subprocess
        ps = []
        for n in names:
            while sum(p.poll() is None for p in ps) >= 4: __import__('time').sleep(.2)
            ps.append(subprocess.Popen([sys.executable, __file__, n]))
        sys.exit(any(p.wait() for p in ps))
