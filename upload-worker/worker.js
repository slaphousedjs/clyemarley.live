/*
  Next Wave music upload
  Artists send up to 5 tracks with their RSVP. Each track is sent here on its
  own and saved in the private R2 bucket "next-wave-submissions".
  Nothing here is public: files can only be opened from the Cloudflare dashboard.
*/
const ORIGINS = ['https://clydemarley.live', 'https://www.clydemarley.live'];
const MAX_BYTES = 100 * 1024 * 1024;           // 100 MB per track
const TYPES = /^audio\/(mpeg|mp3|wav|x-wav|wave|vnd\.wave|aac|mp4|x-m4a|m4a|flac|x-flac|aiff|x-aiff|ogg)$/;
const EXT = /\.(mp3|wav|m4a|aac|flac|aif|aiff|ogg)$/i;

const slug = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

function cors(origin){
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Methods': 'PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Artist, X-Instagram, X-File-Name, X-Track, X-Batch, X-CRC32',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
const json = (body, status, origin) =>
  new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...cors(origin)}});

export default {
  async fetch(request, env){
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);
    if(request.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors(origin)});
    if(url.pathname !== '/upload' || request.method !== 'PUT') return json({error: 'Not found.'}, 404, origin);
    if(!ORIGINS.includes(origin)) return json({error: 'Uploads only work from the Next Wave RSVP page.'}, 403, origin);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const {success} = await env.UPLOAD_LIMIT.limit({key: ip});
    if(!success) return json({error: 'Too many uploads at once. Wait a minute and try again.'}, 429, origin);

    const size = Number(request.headers.get('Content-Length') || 0);
    const type = (request.headers.get('Content-Type') || '').toLowerCase().split(';')[0].trim();
    const name = decodeURIComponent(request.headers.get('X-File-Name') || '');
    const artist = decodeURIComponent(request.headers.get('X-Artist') || '').trim();
    const ig = decodeURIComponent(request.headers.get('X-Instagram') || '').trim();
    const track = Math.min(5, Math.max(1, parseInt(request.headers.get('X-Track') || '1', 10) || 1));
    const crc = (request.headers.get('X-CRC32') || '').toLowerCase();
    const batch = slug(request.headers.get('X-Batch') || '').slice(0, 24) || Date.now().toString(36);

    if(!size || !request.body) return json({error: 'That file is empty.'}, 400, origin);
    if(size > MAX_BYTES) return json({error: 'Each track can be up to 100 MB.'}, 413, origin);
    if(!TYPES.test(type) && !EXT.test(name)) return json({error: 'Send MP3, WAV, M4A, AAC, FLAC, AIFF or OGG files.'}, 415, origin);
    if(!artist) return json({error: 'Add your artist name first.'}, 400, origin);

    const day = new Date().toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
    const ext = (name.match(EXT) || [''])[0].toLowerCase();
    const base = slug(name.replace(EXT, '')).replace(/\./g, '-') || 'track';
    const key = `${day}/${slug(artist).replace(/\./g, '-') || 'artist'}-${batch}/${track}-${base}${ext}`;
    await env.SUBMISSIONS.put(key, request.body, {
      httpMetadata: {contentType: type || 'application/octet-stream'},
      customMetadata: {artist: artist.slice(0, 120), instagram: ig.slice(0, 60), original: name.slice(0, 200), track: String(track), ...(/^[0-9a-f]{8}$/.test(crc) ? {crc32: crc} : {})}
    });
    return json({ok: true, key}, 200, origin);
  }
};
