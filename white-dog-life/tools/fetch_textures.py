"""Download CC0 textures from Poly Haven and pack them for the game."""
import io, json, os, urllib.request, concurrent.futures as cf
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../public/assets/tex')
CACHE = os.path.join(HERE, '../.cache')
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
GROUND = ['leafy_grass', 'forrest_ground_01', 'rock_face_03', 'coast_sand_01',
          'brown_mud_dry', 'brown_mud', 'snow_02', 'grassy_cobblestone']
BUILD = ['white_plaster_02', 'weathered_plank_siding', 'wood_planks', 'oak_wood_planks',
         'grey_roof_tiles_02', 'clay_roof_tiles_02', 'cobblestone_floor_04', 'thatch_roof_angled',
         'bark_brown_02', 'pine_bark', 'sakura_bark', 'gingham_check']

def get(url):
    p = os.path.join(CACHE, url.split('/')[-1])
    if not os.path.exists(p):
        r = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})
        open(p, 'wb').write(urllib.request.urlopen(r).read())
    return Image.open(p)

def files(name):
    p = os.path.join(CACHE, name + '.json')
    if not os.path.exists(p):
        r = urllib.request.Request('https://api.polyhaven.com/files/' + name, headers={'User-Agent': 'asset-fetch'})
        open(p, 'wb').write(urllib.request.urlopen(r).read())
    return json.load(open(p))

def one(job):
    name, ground = job
    d = files(name)
    diff = get(d['Diffuse']['1k']['jpg']['url']).convert('RGB')
    nor = get(d['nor_gl']['1k']['jpg']['url']).convert('RGB')
    size = 1024 if ground else 512
    if ground:
        rough = get(d['Rough']['1k']['jpg']['url']).convert('L').resize(nor.size)
        n = np.array(nor); n[..., 2] = np.array(rough)   # z is rebuilt in the shader
        nor = Image.fromarray(n)
    diff.resize((size, size), Image.LANCZOS).save(f'{OUT}/{name}_d.webp', quality=74, method=6)
    nor.resize((size, size), Image.LANCZOS).save(f'{OUT}/{name}_n.webp', quality=70, method=6)
    return name

if __name__ == '__main__':
    with cf.ThreadPoolExecutor(8) as ex:
        for n in ex.map(one, [(g, True) for g in GROUND] + [(b, False) for b in BUILD]): print(n)
