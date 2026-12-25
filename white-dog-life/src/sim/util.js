// Small deterministic helpers shared by the simulation.
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const wrapAngle = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
export const hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); h = Math.imul(h ^ h >>> 16, 2246822519); return ((h ^ h >>> 15) >>> 0) / 4294967296; };
export function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function noise(x, y, s = 0) { const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), fx), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), fx), fy); }
export function fbm(x, y, o = 4, s = 0) { let v = 0, a = .5, n = 0; for (let i = 0; i < o; i++) { v += a * noise(x, y, s + i); n += a; const t = x * 1.62 + y * 1.18; y = y * 1.62 - x * 1.18; x = t; a *= .5; } return v / n; }
export const ridged = (x, y, o = 4, s = 0) => { let v = 0, a = .5, n = 0; for (let i = 0; i < o; i++) { v += a * (1 - Math.abs(noise(x, y, s + i) * 2 - 1)); n += a; const t = x * 1.6 + y * 1.2; y = y * 1.6 - x * 1.2; x = t; a *= .5; } return v / n; };
/// Distance from a point to a polyline, with the interpolated third coordinate.
export function polyDist(x, z, pts) { let best = 1e9, val = 0; for (let i = 0; i < pts.length - 1; i++) { const [ax, az, ah = 0] = pts[i], [bx, bz, bh = 0] = pts[i + 1], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)), d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < best) { best = d; val = ah + (bh - ah) * t; } } return [best, val]; }
export const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
