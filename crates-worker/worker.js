/*
  Next Wave crates: Clyde's private page for the tracks artists send with their RSVP.
  One zip per artist per night, ready to save in Files on the iPad.
  Locked with a password that Clyde sets himself as the CRATE_PASSWORD secret.
  Reads the private "next-wave-submissions" bucket; changes nothing in it.
*/
const enc = new TextEncoder();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'track';

/* ---- password (HTTP Basic, any user name) ---- */
async function same(a, b){
  const [x, y] = await Promise.all([a, b].map(v => crypto.subtle.digest('SHA-256', enc.encode(v))));
  const p = new Uint8Array(x), q = new Uint8Array(y); let d = 0;
  for(let i = 0; i < p.length; i++) d |= p[i] ^ q[i];
  return d === 0;
}
async function allowed(request, env){
  if(!env.CRATE_PASSWORD) return false;
  const h = request.headers.get('Authorization') || '';
  if(!h.startsWith('Basic ')) return false;
  let pass = '';
  try { const t = atob(h.slice(6)); pass = t.slice(t.indexOf(':') + 1); } catch(e){ return false; }
  return same(pass, env.CRATE_PASSWORD);
}
const locked = env => new Response(env.CRATE_PASSWORD ? 'Password needed.' : 'This page is locked until a password is set.', {
  status: 401, headers: {'WWW-Authenticate': 'Basic realm="Next Wave crates", charset="UTF-8"', 'Cache-Control': 'no-store'}
});

/* ---- list everything, grouped by night and artist ---- */
async function listAll(env){
  const objs = []; let cursor;
  do {
    const r = await env.SUBMISSIONS.list({cursor, include: ['customMetadata'], limit: 1000});
    objs.push(...r.objects); cursor = r.truncated ? r.cursor : undefined;
  } while(cursor);
  const groups = new Map();
  for(const o of objs){
    const parts = o.key.split('/'); if(parts.length < 3) continue;
    const folder = parts[0] + '/' + parts[1] + '/';
    if(!groups.has(folder)) groups.set(folder, {folder, day: parts[0], artist: o.customMetadata?.artist || parts[1], ig: o.customMetadata?.instagram || '', files: []});
    groups.get(folder).files.push(o);
  }
  for(const g of groups.values()) g.files.sort((a, b) => a.key.localeCompare(b.key, undefined, {numeric: true}));
  return [...groups.values()].sort((a, b) => b.day.localeCompare(a.day) || a.artist.localeCompare(b.artist));
}

/* ---- zip (stored, no compression; audio doesn't shrink anyway) ---- */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for(let n = 0; n < 256; n++){ let c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes, c = 0xFFFFFFFF){ for(let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return c; }
function dosTime(d){
  const t = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const dt = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return [t, dt];
}
function localHeader(e){
  const b = new Uint8Array(30 + e.name.length), v = new DataView(b.buffer);
  v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
  v.setUint16(10, e.time, true); v.setUint16(12, e.date, true); v.setUint32(14, e.crc, true);
  v.setUint32(18, e.size, true); v.setUint32(22, e.size, true); v.setUint16(26, e.name.length, true); v.setUint16(28, 0, true);
  b.set(e.name, 30); return b;
}
function centralDir(entries, start){
  const parts = []; let size = 0;
  for(const e of entries){
    const b = new Uint8Array(46 + e.name.length), v = new DataView(b.buffer);
    v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(8, 0x0800, true); v.setUint16(10, 0, true);
    v.setUint16(12, e.time, true); v.setUint16(14, e.date, true); v.setUint32(16, e.crc, true);
    v.setUint32(20, e.size, true); v.setUint32(24, e.size, true); v.setUint16(28, e.name.length, true);
    v.setUint32(42, e.offset, true); b.set(e.name, 46); parts.push(b); size += b.length;
  }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, entries.length, true); v.setUint16(10, entries.length, true);
  v.setUint32(12, size, true); v.setUint32(16, start, true);
  parts.push(end); return parts;
}
async function zipResponse(group, env, ctx){
  const entries = []; let offset = 0;
  for(const [i, o] of group.files.entries()){
    let crc = o.customMetadata?.crc32 ? parseInt(o.customMetadata.crc32, 16) >>> 0 : null;
    if(crc === null){
      /* older uploads with no checksum: work it out here (fine for small files) */
      const obj = await env.SUBMISSIONS.get(o.key); const buf = new Uint8Array(await obj.arrayBuffer());
      crc = (crc32(buf) ^ 0xFFFFFFFF) >>> 0;
    }
    const orig = o.customMetadata?.original || o.key.split('/').pop();
    const n = String(i + 1).padStart(2, '0') + ' ' + safeName(orig);
    const [time, date] = dosTime(o.uploaded || new Date());
    const e = {key: o.key, name: enc.encode(n), size: o.size, crc, time, date, offset};
    entries.push(e); offset += 30 + e.name.length + o.size;
  }
  const cd = centralDir(entries, offset), total = offset + cd.reduce((s, p) => s + p.length, 0);
  const {readable, writable} = new FixedLengthStream(total);
  ctx.waitUntil((async () => {
    try {
      for(const e of entries){
        let w = writable.getWriter(); await w.write(localHeader(e)); w.releaseLock();
        const obj = await env.SUBMISSIONS.get(e.key);
        await obj.body.pipeTo(writable, {preventClose: true});
      }
      const w = writable.getWriter(); for(const p of cd) await w.write(p); await w.close();
    } catch(err){ try { await writable.abort(err); } catch(e){} }
  })());
  const fname = `${safeName(group.artist)} - Next Wave ${group.day}.zip`;
  return new Response(readable, {headers: {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${fname.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fname)}`,
    'Cache-Control': 'no-store'
  }});
}

/* ---- the page, in the Vibe Ship look of the sets and RSVP pages ---- */
const nice = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
const mb = n => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : (n / 1048576).toFixed(1) + ' MB';
function page(groups){
  const days = [...new Set(groups.map(g => g.day))];
  let ch = 0;
  const totalTracks = groups.reduce((s, g) => s + g.files.length, 0);
  const body = days.length ? days.map(d => {
    const gs = groups.filter(g => g.day === d);
    return `<section class="night"><div class="night-head"><div><p class="label">&gt; Cargo hold · ${esc(nice(d))}</p><h2>${esc(new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'}))} drop-offs</h2></div><span class="badge">${gs.length} artist${gs.length === 1 ? '' : 's'}</span></div>
    <div class="grid">${gs.map(g => {
      ch++;
      const total = g.files.reduce((s, f) => s + f.size, 0);
      return `<article class="crate"><div class="bar"><span class="rec"><i></i>SEALED</span><span>CRATE ${String(ch).padStart(2, '0')}</span></div>
        <h3>${esc(g.artist)}</h3><p class="meta">${[g.ig, `${g.files.length} track${g.files.length === 1 ? '' : 's'}`, mb(total)].filter(Boolean).map(esc).join(' · ')}</p>
        <ol>${g.files.map((f, k) => `<li><span class="n">${String(k + 1).padStart(2, '0')}</span><a href="/file?k=${encodeURIComponent(f.key)}">${esc(f.customMetadata?.original || f.key.split('/').pop())}</a><small>${mb(f.size)}</small></li>`).join('')}</ol>
        <a class="cta" href="/zip?f=${encodeURIComponent(g.folder)}">DOWNLOAD ZIP <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg></a></article>`;
    }).join('')}</div></section>`;
  }).join('') : `<p class="none">The hold is empty. Tracks land here as artists send them with their RSVP.</p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#0a0c10"><title>Next Wave crates</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Michroma&family=IBM+Plex+Mono:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{color-scheme:dark;--bg:#0a0c10;--amber:#ffb347;--amber-dim:rgba(255,179,71,.5);--amber-faint:rgba(255,179,71,.12);--text:#ffe2b8;--muted:#b9a58a;--white:#fff;--cyan:#7cf7ff;--pink:#ff4fd8;--display:'Michroma',sans-serif;--mono:'IBM Plex Mono',ui-monospace,monospace}
*{box-sizing:border-box;min-width:0}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--mono);font-size:17px;line-height:1.55;overflow-x:clip}
a{color:var(--amber)}a:hover{color:var(--white)}::selection{background:var(--amber);color:var(--bg)}:focus-visible{outline:2px solid var(--cyan);outline-offset:3px}
#sky{position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none}
.scan{position:fixed;inset:0;z-index:1;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(255,255,255,.03) 0 2px,transparent 2px 5px)}
.vignette{position:fixed;inset:0;z-index:1;pointer-events:none;background:radial-gradient(ellipse at center,transparent 50%,rgba(0,0,0,.65) 100%)}
header,main,footer{position:relative;z-index:2}
.top{position:sticky;top:0;z-index:20;display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px clamp(18px,4vw,48px);background:rgba(10,12,16,.82);backdrop-filter:blur(8px);border-bottom:1px solid var(--amber-dim);font-size:13px;letter-spacing:3px;text-transform:uppercase}
.top .sig{color:var(--amber);display:flex;align-items:center;gap:10px}.top span:last-child{color:var(--muted)}
.dot{width:9px;height:9px;border-radius:50%;background:var(--amber);box-shadow:0 0 10px var(--amber);animation:pulse 1.6s ease-in-out infinite}
.wrap{width:min(1180px,100% - 36px);margin-inline:auto}
.hero{padding:clamp(48px,8vw,96px) 0 clamp(30px,5vw,56px)}
.boot{font-size:clamp(13px,1.6vw,15px);color:var(--amber);letter-spacing:2px;margin:0 0 22px;white-space:pre-line}
h1{font-family:var(--display);font-weight:400;font-size:min(10vw,104px);line-height:.98;letter-spacing:-1px;color:var(--white);margin:0;animation:glitch .35s steps(2) .3s 1}
.sub{font-family:var(--display);font-size:clamp(14px,2.2vw,24px);letter-spacing:.3em;color:var(--amber);margin:20px 0 14px}
.tag{font-size:clamp(15px,1.9vw,19px);max-width:640px;margin:0}
.steps{display:flex;flex-wrap:wrap;gap:10px;margin:26px 0 0;padding:0;list-style:none;counter-reset:s}
.steps li{counter-increment:s;padding:10px 14px;border:1px solid var(--amber-dim);background:rgba(15,18,24,.85);font-size:14px}
.steps li::before{content:counter(s,decimal-leading-zero) "  ";color:var(--amber)}
.label{font-size:13px;letter-spacing:4px;color:var(--muted);text-transform:uppercase;margin:0 0 8px}
.night{margin:0 0 64px}
.night-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:10px 20px;border-bottom:1px solid var(--amber-dim);padding-bottom:14px;margin-bottom:24px}
h2{font-family:var(--display);font-weight:400;font-size:clamp(22px,3.4vw,34px);line-height:1.1;color:var(--white);margin:0}
.badge{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--amber);background:var(--amber-faint);font-size:12px;letter-spacing:2px;color:var(--amber);text-transform:uppercase}
.badge::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--amber);box-shadow:0 0 8px var(--amber);animation:pulse 1.6s ease-in-out infinite}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:22px}
.crate{position:relative;display:flex;flex-direction:column;padding:14px 16px 16px;background:linear-gradient(160deg,#1a1d24,#0c0e12);border:2px solid var(--amber-dim);box-shadow:0 20px 50px rgba(0,0,0,.5);transition:border-color .25s}
.crate:hover{border-color:var(--amber)}
.crate::before,.crate::after{content:"";position:absolute;width:22px;height:22px;border:0 solid var(--amber)}
.crate::before{top:-6px;left:-6px;border-width:3px 0 0 3px}.crate::after{bottom:-6px;right:-6px;border-width:0 3px 3px 0}
.bar{display:flex;justify-content:space-between;gap:8px;font-size:11px;letter-spacing:2px;color:var(--amber);padding-bottom:10px;margin-bottom:12px;border-bottom:1px solid rgba(255,179,71,.25)}
.rec{display:inline-flex;align-items:center;gap:6px;color:var(--cyan)}.rec i{width:8px;height:8px;border-radius:50%;background:var(--cyan);box-shadow:0 0 8px var(--cyan);animation:pulse 1.2s ease-in-out infinite}
h3{font-family:var(--display);font-weight:400;font-size:19px;line-height:1.2;color:var(--white);margin:0;overflow-wrap:anywhere}
.meta{margin:4px 0 12px;font-size:14px;color:var(--muted)}
ol{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:2px}
li{display:flex;align-items:baseline;gap:10px;padding:8px 10px;background:rgba(10,12,16,.7);font-size:15px}
li .n{color:var(--amber);font-size:12px;letter-spacing:1px;flex:none}
li a{flex:1;color:var(--text);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}li a:hover{color:var(--white);text-decoration:underline}
li small{flex:none;color:var(--muted);font-size:12px}
.cta{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;min-height:52px;background:var(--amber);color:var(--bg);font-family:var(--display);font-size:13px;letter-spacing:3px;text-decoration:none;transition:box-shadow .2s}
.cta:hover{color:var(--bg);box-shadow:0 0 40px rgba(255,179,71,.55)}.cta svg{width:18px;height:18px;flex:none}
.none{margin:10px 0 80px;padding:22px;border:1px dashed var(--amber-dim);color:var(--muted)}
footer{padding:40px 0 60px;border-top:1px solid var(--amber-dim);font-size:14px;color:var(--muted)}
@keyframes pulse{50%{opacity:.35}}
@keyframes glitch{0%{text-shadow:-6px 0 var(--cyan),6px 0 var(--pink);transform:translateX(3px)}50%{text-shadow:5px 0 var(--cyan),-5px 0 var(--pink);transform:translateX(-3px)}100%{text-shadow:none;transform:none}}
@media (max-width:720px){.top span:last-child{display:none}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style></head><body>
<canvas id="sky" aria-hidden="true"></canvas><div class="scan" aria-hidden="true"></div><div class="vignette" aria-hidden="true"></div>
<header class="top"><span class="sig"><span class="dot" aria-hidden="true"></span>Vibe Ship · Cargo hold</span><span>Captain's eyes only</span></header>
<main class="wrap">
  <section class="hero">
    <p class="boot" aria-hidden="true">&gt; UNLOCKING CARGO HOLD...
&gt; ${totalTracks} TRACK${totalTracks === 1 ? '' : 'S'} ON BOARD</p>
    <h1>THE NEXT<br>WAVE</h1>
    <p class="sub">ARTIST CRATES</p>
    <p class="tag">Every track artists sent with their RSVP, one crate per artist. Pull a crate, unzip it in Files, and load it in djay.</p>
    <ol class="steps"><li>Tap Download zip</li><li>Open it in Files to unzip</li><li>Copy to your drive or pick it in djay</li></ol>
  </section>
  ${body}
</main>
<footer><div class="wrap">Slap House Media · Curated by Vibe Dealer · Private page, not listed anywhere</div></footer>
<script>{
const c=document.getElementById('sky'),x=c.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;let W,H,st=[];
function size(){const d=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;c.width=W*d;c.height=H*d;x.setTransform(d,0,0,d,0,0);st=Array.from({length:Math.round(W*H/5000)},()=>({x:Math.random()*W,y:Math.random()*H,z:Math.random()*.9+.1}));}
size();addEventListener('resize',size);
function draw(t){x.clearRect(0,0,W,H);for(const s of st){const tw=.5+.5*Math.sin(t/700+s.x);x.fillStyle='rgba(255,236,210,'+(.25+.6*s.z*tw)+')';x.fillRect(s.x,s.y-(scrollY*.05*s.z%H),s.z*1.8,s.z*1.8);}
const R=Math.min(W,H)*.42,cx=W*.74,cy=H*.42-Math.min(scrollY*.15,H*.9);x.strokeStyle='rgba(255,179,71,.18)';x.lineWidth=1;for(let i=1;i<=4;i++){x.beginPath();x.arc(cx,cy,R*i/4,0,Math.PI*2);x.stroke();}
x.beginPath();x.moveTo(cx-R,cy);x.lineTo(cx+R,cy);x.moveTo(cx,cy-R);x.lineTo(cx,cy+R);x.stroke();
const a=reduce?1:(t/4000)*Math.PI*2%(Math.PI*2);if(x.createConicGradient){const g=x.createConicGradient(a-Math.PI/2.4,cx,cy);g.addColorStop(0,'rgba(255,179,71,0)');g.addColorStop(.115,'rgba(255,179,71,.32)');g.addColorStop(.116,'rgba(255,179,71,0)');g.addColorStop(1,'rgba(255,179,71,0)');x.fillStyle=g;x.beginPath();x.arc(cx,cy,R,0,Math.PI*2);x.fill();}
if(!reduce)requestAnimationFrame(draw);}
requestAnimationFrame(draw);
}</script></body></html>`;
}

export { page };
export default {
  async fetch(request, env, ctx){
    if(request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not allowed.', {status: 405});
    if(!(await allowed(request, env))) return locked(env);
    const url = new URL(request.url);
    if(url.pathname === '/'){
      return new Response(page(await listAll(env)), {headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}});
    }
    if(url.pathname === '/zip'){
      const f = url.searchParams.get('f') || '';
      const g = (await listAll(env)).find(x => x.folder === f);
      if(!g) return new Response('Not found.', {status: 404});
      return zipResponse(g, env, ctx);
    }
    if(url.pathname === '/file'){
      const k = url.searchParams.get('k') || '';
      const obj = await env.SUBMISSIONS.get(k);
      if(!obj) return new Response('Not found.', {status: 404});
      const name = safeName(obj.customMetadata?.original || k.split('/').pop());
      return new Response(obj.body, {headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream', 'Content-Length': String(obj.size),
        'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'Cache-Control': 'no-store'
      }});
    }
    return new Response('Not found.', {status: 404});
  }
};
