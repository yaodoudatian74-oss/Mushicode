// Saving: files through the Android bridge, or localStorage in a browser.
// Every write keeps the previous good copy, so an interrupted save cannot lose the dog.
const N = () => window.Native, P = 'wdl.';
const read = k => { try { return N() ? N().load(k) || null : localStorage.getItem(P + k); } catch (e) { return null; } };
const write = (k, v) => { if (N()) { if (!N().save(k, v)) throw new Error('保存先に書き込めませんでした'); } else localStorage.setItem(P + k, v); };
const parse = t => { try { return t ? JSON.parse(t) : null; } catch (e) { return null; } };
export const store = {
  loadGame() { const a = parse(read('save')); if (a?.dog) return {save: a, from: 'main'}; const b = parse(read('save.bak')); return b?.dog ? {save: b, from: 'backup'} : {save: null}; },
  saveGame(text) { const old = read('save'); if (parse(old)?.dog) write('save.bak', old); write('save', text); },
  clearGame() { for (const k of ['save', 'save.bak', 'album']) try { N() ? N().remove(k) : localStorage.removeItem(P + k); } catch (e) { /* nothing to clear */ } },
  get(k, d) { return parse(read(k)) ?? d; }, set(k, v) { write(k, JSON.stringify(v)); },
  log(e) { try { const l = this.get('errors', []); l.push({t: new Date().toISOString(), m: String(e?.stack || e).slice(0, 600)}); this.set('errors', l.slice(-50)); } catch (_) { /* the log is best effort */ } },
};
/// Pack a save into a line of text the player can keep, with a checksum.
export function exportText(json) { const b = new TextEncoder().encode(json); let s = '', h = 0; for (const c of b) { s += String.fromCharCode(c); h = h * 31 + c >>> 0; } return 'WDL1.' + h.toString(36) + '.' + btoa(s); }
/// Undo exportText. Returns null when the text is damaged.
export function importText(t) { const m = /^WDL1\.([0-9a-z]+)\.([A-Za-z0-9+/=]+)$/.exec((t || '').replace(/\s/g, '')); if (!m) return null; try { const s = atob(m[2]), b = new Uint8Array(s.length); let h = 0; for (let i = 0; i < s.length; i++) { b[i] = s.charCodeAt(i); h = h * 31 + b[i] >>> 0; } if (h.toString(36) !== m[1]) return null; const o = JSON.parse(new TextDecoder().decode(b)); return o?.dog ? o : null; } catch (e) { return null; } }
