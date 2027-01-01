// ScreenVault app script
{
  // ---------- config ----------
  const CFG = {
    preview: true, // true = skip sign-in and use sample data saved on this device. Set to false when Supabase is set up.
    supabaseUrl: 'https://hjzfjzilvyxtaqkughei.supabase.co',
    supabaseKey: 'sb_publishable_C6Us1AwJyPZzca2h5z1aEw_I7E_B3oN',
    tmdbKey: '1c631158046607c1e27fe1e049b1d38c',
    simklId: '618c032f52d44a910b345aef82e5af0bf28a445c3653ab69c35e9f434b7fab84' // Simkl AUTH V1 client ID (ScreenVault Catalog, app #8281020). Public ID, safe to ship. Free client ID from simkl.com/settings/developer. Also settable in the app's Settings
  };
  const TMDB = 'https://api.themoviedb.org/3', TVM = 'https://api.tvmaze.com', IMG = 'https://image.tmdb.org/t/p/';

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent;
  const https = u => (typeof u === 'string' && u) ? u.replace(/^http:\/\//, 'https://') : '';
  const safeImg = u => (typeof u === 'string' && (u.startsWith('https://') || u.startsWith('data:image/'))) ? u : '';
  const strip = h => h ? (new DOMParser().parseFromString(h, 'text/html').body.textContent || '').trim() : '';
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  // public scores are out of 10: halve and round to the nearest half star (8.6 -> 4.5)
  const pub5 = r => r == null || r === '' ? null : Math.max(.5, Math.round(Number(r)) / 2);
  const pubHtml = r => { const v = pub5(r); return v == null ? '' : `<span class="pubr"><i>★</i> ${v}</span>`; };
  const starStr = r => r ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : '';
  const monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long' }) + ' ' + y; };
  const fmtDate = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const daysAhead = n => daysAgo(-n);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function getJSON(url, opt) {
    let r = await fetch(url, opt);
    if (r.status === 429) { await sleep(1500); r = await fetch(url, opt); } // TVmaze rate limit: wait and try once more
    if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
  }
  // TVmaze allows about 20 calls per 10 seconds, so background calls go through a small queue
  const tvQ = []; let tvActive = 0;
  function tvFetch(url) { return new Promise((res, rej) => { tvQ.push({ url, res, rej }); pump(); }); }
  function pump() {
    while (tvActive < 3 && tvQ.length) {
      const j = tvQ.shift(); tvActive++;
      (async () => {
        for (let a = 0; a < 4; a++) {
          try { const r = await fetch(j.url); if (r.status === 429) { await sleep(2000); continue; } if (!r.ok) throw new Error('HTTP ' + r.status); return j.res(await r.json()); }
          catch (e) { if (a === 3) return j.rej(e); await sleep(600); }
        }
        j.rej(new Error('busy'));
      })().finally(() => { tvActive--; pump(); });
    }
  }
  const cache = {
    get(k, maxAge) { try { const v = JSON.parse(localStorage.getItem('sv-c:' + k)); if (v && Date.now() - v.t < maxAge) return v.d; } catch (e) {} return null; },
    set(k, d) { try { localStorage.setItem('sv-c:' + k, JSON.stringify({ t: Date.now(), d })); } catch (e) {} }
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sv-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sv-' + k, JSON.stringify(v)); } catch (e) {} }
  };
  let toastTimer = null;
  function toast(t, undo) {
    document.querySelectorAll('.toast').forEach(x => x.remove()); clearTimeout(toastTimer);
    const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status');
    const span = document.createElement('span'); span.textContent = t; el.appendChild(span);
    if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { el.remove(); undo(); }; el.appendChild(b); }
    document.body.appendChild(el); toastTimer = setTimeout(() => el.remove(), undo ? 5000 : 2400);
  }
  function bindLongPress(root, selector, fn) {
    let timer = null, fired = false, sx = 0, sy = 0;
    const cancel = () => { clearTimeout(timer); timer = null; };
    root.addEventListener('pointerdown', e => {
      fired = false;
      const el = e.target.closest(selector); if (!el || e.button > 0) return;
      sx = e.clientX; sy = e.clientY; cancel();
      timer = setTimeout(() => { timer = null; fired = true; setTimeout(() => { fired = false; }, 700); try { navigator.vibrate && navigator.vibrate(12); } catch (x) {} fn(el); }, 450);
    });
    root.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
    ['pointerup', 'pointercancel'].forEach(t => root.addEventListener(t, cancel));
    root.addEventListener('click', e => { if (fired) { fired = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    root.addEventListener('contextmenu', e => {
      const el = e.target.closest(selector); if (!el) return;
      e.preventDefault();
      if (fired) return;
      cancel(); fn(el);
    });
  }

  function logoSvg(size) {
    let ticks = '';
    for (let i = 0; i < 24; i++) { const a = i * 15 * Math.PI / 180, r1 = i % 6 === 0 ? 21.5 : 23, r2 = 25.5; ticks += `<line x1="${(32 + r1 * Math.sin(a)).toFixed(2)}" y1="${(32 - r1 * Math.cos(a)).toFixed(2)}" x2="${(32 + r2 * Math.sin(a)).toFixed(2)}" y2="${(32 - r2 * Math.cos(a)).toFixed(2)}"/>`; }
    return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="ScreenVault logo">
      <defs><linearGradient id="lg${size}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7bd5ff"/><stop offset="1" stop-color="#1f8fcf"/></linearGradient></defs>
      <rect x="1" y="26" width="5" height="12" rx="2" fill="#2b3848"/>
      <circle cx="32" cy="32" r="29" fill="#18212d" stroke="url(#lg${size})" stroke-width="3"/>
      <g class="ticks" stroke="#4cc2ff" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round">${ticks}</g>
      <circle cx="32" cy="32" r="17.5" fill="#10151d" stroke="#2b3848" stroke-width="1.5"/>
      <path class="play" d="M28 24.2a1.2 1.2 0 0 1 1.8-1l11.6 7.8a1.2 1.2 0 0 1 0 2l-11.6 7.8a1.2 1.2 0 0 1-1.8-1z" fill="url(#lg${size})"/>
    </svg>`;
  }

  const ICON = {
    gear: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    lines: '<svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 3h16M2 8h16M2 13h11"/></svg>',
    redo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    heart: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.1 5.2 3 1.6-1.9 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z"/></svg>',
    back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    dice: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><g fill="currentColor" stroke="none"><circle cx="9" cy="9" r="1.4"/><circle cx="15" cy="15" r="1.4"/><circle cx="15" cy="9" r="1.4"/><circle cx="9" cy="15" r="1.4"/></g></svg>',
    glove: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 3h6.2A4.3 4.3 0 0 1 18 7.3v2.2a3 3 0 0 1 1.8 2.8v1.4c0 3.6-2.6 6.3-6.2 6.3H10A4.5 4.5 0 0 1 5.5 15.5V5A2 2 0 0 1 7.5 3zm-.3 17.3h8.6v.8a1.9 1.9 0 0 1-1.9 1.9H9.1a1.9 1.9 0 0 1-1.9-1.9z"/></svg>',
    x: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    cam: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    person: '<svg viewBox="0 0 108 108" width="100%" height="100%"><circle cx="54" cy="42" r="21" fill="currentColor"/><path d="M14 104c4-23 21-36 40-36s36 13 40 36z" fill="currentColor"/></svg>',
    bookmark: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="m5 12 5 5 9-10"/></svg>',
    clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    star: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/></svg>',
    down: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>',
    plus: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    tv: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="m8 2 4 4 4-4"/></svg>',
    flow: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="8" y="4" width="8" height="14" rx="1.5"/><path d="M5.5 6.5 2.5 7.5v9l3 1M18.5 6.5l3 1v9l-3 1"/><path d="M4 21h16" stroke-linecap="round"/></svg>',
    grid: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
    shuffle: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h3.5c5 0 6 12 11 12H21M3 18h3.5c1.8 0 3-1.5 4-3.4M14 8.4c1-1.4 2-2.4 3.5-2.4H21"/><path d="m18 3 3 3-3 3M18 15l3 3-3 3"/></svg>',
    listadd: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h11M4 12h11M4 18h7M18 14v7M14.5 17.5h7"/></svg>',
    handle: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>',
    cal: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    flame: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12.5 2.5c.4 3-1.2 4.6-2.7 6.2C8.3 10.3 7 11.8 7 14.3A5 5 0 0 0 17 14.5c0-2.3-1.2-3.6-2-4.6.1 1.5-.4 2.6-1.4 3.2.3-3.6-.5-7.6-1.1-10.6z"/></svg>',
    crown: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5z"/></svg>',
    users: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2"/></svg>',
    layers: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"><path d="M3 7h18M3 12h13M3 17h8"/></svg>',
    vs: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4 3 8l4 4M3 8h11M17 12l4 4-4 4M21 16H10"/></svg>'
  };

  // ---------- show data ----------
  function fromTvmaze(s) {
    const img = s.image || {};
    return {
      key: 'tvmaze:' + s.id, name: s.name || 'Untitled', year: (s.premiered || '').slice(0, 4),
      network: (s.network && s.network.name) || (s.webChannel && s.webChannel.name) || '',
      genres: s.genres || [], rating: s.rating && s.rating.average != null ? s.rating.average : null, src: 'TVmaze',
      poster: https(img.medium), posterLg: https(img.original || img.medium), summary: strip(s.summary),
      ext: { imdb: (s.externals && s.externals.imdb) || null, tvdb: (s.externals && s.externals.thetvdb) || null }, runtime: s.averageRuntime || s.runtime || null
    };
  }
  const TMDB_GENRES = { 10759: 'Action & Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 10762: 'Kids', 9648: 'Mystery', 10763: 'News', 10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics', 37: 'Western' };
  const GENRE_ROWS = [[18, 'Drama'], [35, 'Comedy'], [80, 'Crime'], [10765, 'Sci-Fi & Fantasy'], [16, 'Animation'], [10759, 'Action & Adventure']];
  function fromTmdb(t) {
    return {
      key: 'tmdb:' + t.id, tmdbId: t.id, name: t.name || t.original_name || 'Untitled', year: (t.first_air_date || '').slice(0, 4),
      network: '', genres: (t.genre_ids || []).map(id => TMDB_GENRES[id]).filter(Boolean), rating: t.vote_average ? Math.round(t.vote_average * 10) / 10 : null, src: 'TMDB',
      backdrop: t.backdrop_path ? IMG + 'w780' + t.backdrop_path : '',
      poster: t.poster_path ? IMG + 'w342' + t.poster_path : '', posterLg: t.poster_path ? IMG + 'w500' + t.poster_path : '', summary: t.overview || ''
    };
  }
  // ---------- movies (TMDB) ----------
  const MOVIE_GENRES = { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 10770: 'TV Movie', 53: 'Thriller', 10752: 'War', 37: 'Western' };
  const MOVIE_ROWS = [[28, 'Action'], [35, 'Comedy'], [27, 'Horror'], [878, 'Sci-Fi'], [18, 'Drama'], [16, 'Animation']];
  function fromTmdbMovie(t) {
    return {
      type: 'movie', key: 'tmdbm:' + t.id, tmdbId: t.id, name: t.title || t.original_title || 'Untitled', year: (t.release_date || '').slice(0, 4), network: '',
      genres: t.genres ? t.genres.map(g => MOVIE_GENRES[g.id] || g.name) : (t.genre_ids || []).map(id => MOVIE_GENRES[id]).filter(Boolean),
      rating: t.vote_average ? Math.round(t.vote_average * 10) / 10 : null, src: 'TMDB', mins: t.runtime || null,
      backdrop: t.backdrop_path ? IMG + 'w780' + t.backdrop_path : '',
      poster: t.poster_path ? IMG + 'w342' + t.poster_path : '', posterLg: t.poster_path ? IMG + 'w500' + t.poster_path : '', summary: t.overview || ''
    };
  }

  // ---------- anime (AniList, free GraphQL, no key) ----------
  const ANI = 'https://graphql.anilist.co';
  const ANI_F = 'id title{romaji english} startDate{year} coverImage{large extraLarge} bannerImage genres averageScore description(asHtml:false) episodes duration format status studios(isMain:true){nodes{name}} nextAiringEpisode{episode airingAt}';
  const ANI_FMT = { TV: 'TV series', TV_SHORT: 'TV short', MOVIE: 'Anime movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music video' };
  const ANI_ROWS = ['Action', 'Romance', 'Comedy', 'Fantasy', 'Slice of Life'];
  async function aniQL(query, variables, signal) {
    const d = await getJSON(ANI, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }), signal });
    if (!d || !d.data) throw new Error('AniList'); return d.data;
  }
  function fromAni(m) {
    const st = (m.studios && m.studios.nodes && m.studios.nodes[0]) || null, n = m.nextAiringEpisode, c = m.coverImage || {};
    return {
      type: 'anime', key: 'anilist:' + m.id, aniId: m.id, name: (m.title && (m.title.english || m.title.romaji)) || 'Untitled', year: m.startDate && m.startDate.year ? String(m.startDate.year) : '',
      network: st ? st.name : '', genres: m.genres || [], rating: m.averageScore != null ? m.averageScore / 10 : null, src: 'AniList',
      backdrop: https(m.bannerImage || ''), poster: https(c.large || ''), posterLg: https(c.extraLarge || c.large || ''), summary: strip(String(m.description || '').replace(/<br\s*\/?>/gi, ' ')).replace(/\s+/g, ' ').trim(),
      eps: m.episodes || null, mins: m.episodes && m.duration ? m.episodes * m.duration : null, fmt: ANI_FMT[m.format] || '', status: m.status || '',
      next: n ? { ep: n.episode, at: n.airingAt } : null,
      links: (m.externalLinks || []).filter(l => l.type === 'STREAMING' && /^https:\/\//.test(l.url || '')).map(l => ({ name: l.site, url: l.url, logo: https(l.icon || '') }))
    };
  }

  // ---------- media types: TV, movies, anime ----------
  const TYPES = [['all', 'All'], ['tv', 'TV'], ['movie', 'Movies'], ['anime', 'Anime']];
  const TLABEL = { tv: 'TV', movie: 'Movie', anime: 'Anime' };
  const typeOf = s => { if (!s) return 'tv'; if (s.type) return s.type; const k = String(s.key || ''); return k.startsWith('tmdbm:') || k.startsWith('simkl:') ? 'movie' : k.startsWith('anilist:') ? 'anime' : (s.genres || []).includes('Anime') ? 'anime' : 'tv'; };
  const ofType = t => x => t === 'all' || typeOf(x && x.show ? x.show : x) === t;
  const noun = (t, n) => ({ all: n === 1 ? 'title' : 'titles', tv: n === 1 ? 'show' : 'shows', movie: n === 1 ? 'movie' : 'movies', anime: 'anime' })[t];
  const typeBadge = s => { const t = typeOf(s); return `<span class="tb t-${t}">${TLABEL[t]}</span>`; };
  const hm = m => m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}`.trim() : m + 'm') : '';

  const slim = s => ({ type: typeOf(s), key: s.key, name: s.name, year: s.year, network: s.network, genres: s.genres || [], rating: s.rating, src: s.src, poster: s.poster, posterLg: s.posterLg, summary: s.summary, ext: s.ext || null, runtime: s.runtime || null, tmdbId: s.tmdbId || null, aniId: s.aniId || null, simklId: s.simklId || null, slug: s.slug || '', eps: s.eps || null, mins: s.mins || null, fmt: s.fmt || '' });

  async function searchShows(q, signal) {
    let out = [];
    try { out = (await getJSON(TVM + '/search/shows?q=' + enc(q), { signal })).map(x => fromTvmaze(x.show)); }
    catch (e) { if (e.name === 'AbortError') throw e; }
    if (!out.length) {
      try { out = (await getJSON(`${TMDB}/search/tv?api_key=${CFG.tmdbKey}&include_adult=false&query=${enc(q)}`, { signal })).results.map(fromTmdb); }
      catch (e) { if (e.name === 'AbortError') throw e; }
    }
    return out.slice(0, 12);
  }
  // movies come from Simkl once a Simkl client ID is added (Settings or CFG.simklId); TMDB is the fallback
  const SIMKL = 'https://api.simkl.com', SIMKL_DATA = 'https://data.simkl.in';
  const simklId = () => store.get('simklId', '') || CFG.simklId || '';
  const useSimkl = () => !!simklId();
  const sq = () => `client_id=${enc(simklId())}&app-name=screenvault&app-version=1.0`;
  const simklImg = (path, kind, size) => path ? `https://wsrv.nl/?url=https://simkl.in/${kind}/${path}${size}.webp&q=90` : '';
  function fromSimklMovie(m) {
    const ids = m.ids || {};
    let id = ids.simkl || ids.simkl_id;
    if (!id && m.url) { const mm = String(m.url).match(/\/movies\/(\d+)/); if (mm) id = mm[1]; }
    const slug = ids.slug || (m.url ? String(m.url).split('/').pop() : '');
    const r = m.ratings && m.ratings.simkl ? m.ratings.simkl.rating : (m.ratings && m.ratings.imdb ? m.ratings.imdb.rating : null);
    const year = m.year ? String(m.year) : (m.released || '').slice(0, 4) || (m.release_date || '').slice(-4);
    const mins = typeof m.runtime === 'number' ? m.runtime : null;
    return {
      type: 'movie', key: 'simkl:' + id, simklId: id, slug, name: m.title || 'Untitled', year, network: '',
      genres: (m.genres || []).map(g => g === 'Science Fiction' ? 'Sci-Fi' : g), rating: r != null ? Math.round(Number(r) * 10) / 10 : null, src: 'Simkl', mins,
      backdrop: simklImg(m.fanart, 'fanart', '_medium'), poster: simklImg(m.poster, 'posters', '_ca'), posterLg: simklImg(m.poster, 'posters', '_m'),
      summary: m.overview || '', tmdbId: ids.tmdb ? Number(ids.tmdb) : null
    };
  }
  const simklUrl = s => `https://simkl.com/movies/${s.simklId || String(s.key).slice(6)}${s.slug ? '/' + s.slug : ''}`;
  async function searchMovies(q, signal) {
    if (useSimkl()) {
      const d = await getJSON(`${SIMKL}/search/movie?q=${enc(q)}&extended=full&limit=20&${sq()}`, { signal });
      return (Array.isArray(d) ? d : []).map(fromSimklMovie).filter(m => m.simklId);
    }
    const d = await getJSON(`${TMDB}/search/movie?api_key=${CFG.tmdbKey}&include_adult=false&query=${enc(q)}`, { signal });
    return (d.results || []).map(fromTmdbMovie);
  }
  async function searchAnime(q, signal) {
    const d = await aniQL(`query($q:String){Page(perPage:12){media(search:$q,type:ANIME,isAdult:false,sort:SEARCH_MATCH){${ANI_F}}}}`, { q }, signal);
    return d.Page.media.map(fromAni);
  }
  const normName = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  // one search box for everything: TV from TVmaze, movies from TMDB, anime from AniList
  async function searchAll(q, type, signal) {
    const quiet = p => p.catch(e => { if (e.name === 'AbortError') throw e; return []; });
    if (type === 'tv') return searchShows(q, signal);
    if (type === 'movie') return (await quiet(searchMovies(q, signal))).slice(0, 12);
    if (type === 'anime') return (await quiet(searchAnime(q, signal))).slice(0, 12);
    const [tv, mv, an] = await Promise.all([quiet(searchShows(q, signal)), quiet(searchMovies(q, signal)), quiet(searchAnime(q, signal))]);
    const seen = new Set(tv.map(s => normName(s.name)));
    const an2 = an.filter(s => !seen.has(normName(s.name)));
    const mix = [];
    for (let i = 0; i < 6; i++) for (const l of [tv, mv, an2]) if (l[i]) mix.push(l[i]);
    const nq = normName(q), score = s => { const n = normName(s.name); return n === nq ? 3 : n.startsWith(nq) ? 2 : n.includes(nq) ? 1 : 0; };
    return mix.map((s, i) => [s, i]).sort((a, b) => score(b[0]) - score(a[0]) || a[1] - b[1]).map(x => x[0]).slice(0, 15);
  }
  async function resolveTmdb(show) {
    if (!show.tmdbId || !String(show.key).startsWith('tmdb:')) return show;
    try {
      const ex = await getJSON(`${TMDB}/tv/${show.tmdbId}/external_ids?api_key=${CFG.tmdbKey}`);
      if (ex.tvdb_id) { try { return fromTvmaze(await getJSON(`${TVM}/lookup/shows?thetvdb=${ex.tvdb_id}`)); } catch (e) {} }
      if (ex.imdb_id) { try { return fromTvmaze(await getJSON(`${TVM}/lookup/shows?imdb=${ex.imdb_id}`)); } catch (e) {} }
    } catch (e) {}
    try { const m = fromTvmaze(await getJSON(`${TVM}/singlesearch/shows?q=${enc(show.name)}`)); if (!show.year || m.year === show.year) return m; } catch (e) {}
    return show;
  }

  // ---------- backend: Supabase ----------
  function sbBackend() {
    const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const chk = ({ data, error }) => { if (error) throw error; return data; };
    return {
      preview: false,
      async session() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; },
      onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => setTimeout(() => cb(s ? s.user : null), 0)); },
      async signIn(email, password) { chk(await sb.auth.signInWithPassword({ email, password })); },
      async signUp(email, password) { const d = chk(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })); return !!d.session; },
      async signOut() { await sb.auth.signOut(); },
      async loadAll(u) {
        const [p, d, w, f, er] = await Promise.all([
          sb.from('profiles').select('*').eq('id', u.id).maybeSingle(),
          sb.from('diary_entries').select('*').order('watched_on', { ascending: false }).order('created_at', { ascending: false }),
          sb.from('watchlist').select('*').order('added_at', { ascending: false }),
          sb.from('favorites').select('*').order('created_at', { ascending: false }),
          sb.from('episode_ratings').select('*')
        ]);
        let profile = chk(p);
        if (!profile) profile = chk(await sb.from('profiles').insert({ id: u.id, display_name: (u.email || 'me').split('@')[0] }).select().single());
        return { profile, diary: chk(d), watch: chk(w), favs: chk(f), eps: er.error ? [] : er.data };
      },
      async saveEp(uid, row) { return chk(await sb.from('episode_ratings').upsert({ ...row, user_id: uid, updated_at: new Date().toISOString() }).select().single()); },
      async delEp(key, se, n) { chk(await sb.from('episode_ratings').delete().eq('show_key', key).eq('season', se).eq('number', n)); },
      async saveProfile(id, patch) { return chk(await sb.from('profiles').update(patch).eq('id', id).select().single()); },
      async addDiary(row) { return chk(await sb.from('diary_entries').insert(row).select().single()); },
      async updDiary(id, patch) { return chk(await sb.from('diary_entries').update(patch).eq('id', id).select().single()); },
      async delDiary(id) { chk(await sb.from('diary_entries').delete().eq('id', id)); },
      async addWatch(uid, show) { return chk(await sb.from('watchlist').upsert({ user_id: uid, show_key: show.key, show, media_type: typeOf(show) }).select().single()); },
      async delWatch(key) { chk(await sb.from('watchlist').delete().eq('show_key', key)); },
      async addFav(uid, show) { return chk(await sb.from('favorites').upsert({ user_id: uid, show_key: show.key, show, media_type: typeOf(show) }).select().single()); },
      async delFav(key) { chk(await sb.from('favorites').delete().eq('show_key', key)); },
      async uploadAvatar(uid, blob) {
        const path = uid + '/avatar.jpg';
        chk(await sb.storage.from('avatars').upload(path, blob, { upsert: true, contentType: 'image/jpeg' }));
        return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl + '?v=' + Date.now();
      }
    };
  }

  // ---------- backend: preview (no sign-in, saved on this device) ----------
  function previewBackend() {
    const KEY = 'screenvault-preview-v1';
    const user = { id: 'preview', email: 'Preview mode' };
    let db = null;
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
    const now = () => new Date().toISOString();
    const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    async function seed() {
      const names = ['Jujutsu Kaisen', 'Breaking Bad', 'The Office', 'Arcane', 'Severance', 'Succession', 'The Bear', 'Andor', 'Stranger Things', 'The Wire', 'Shogun', 'Fallout', 'Better Call Saul', 'Attack on Titan'];
      let failed = 0;
      const shows = await Promise.all(names.map(n => tvFetch(`${TVM}/singlesearch/shows?q=${enc(n)}`).then(s => slim(fromTvmaze(s))).catch(() => { failed++; return { key: 'demo:' + n, name: n, year: '', network: '', genres: [], rating: null, src: 'TVmaze', poster: '', posterLg: '', summary: '' }; })));
      const S_ = i => shows[i];
      const plan = [[0, 5, 2, null], [4, 4.5, 9, 'Season 2 finale had me pacing the room.'], [1, 5, 23, 'Rewatched the whole thing. Still the best.'], [6, 4, 31, null], [3, 4.5, 44, 'Animation is unreal.'], [2, 3.5, 58, null], [5, 4, 71, 'Every character is awful and I loved it.'], [7, 4.5, 88, null], [8, 3, 97, null]];
      const diary = plan.map(([i, r, ago, rev], k) => ({ id: uid() + k, show_key: S_(i).key, show: S_(i), media_type: typeOf(S_(i)), watched_on: daysAgo(ago), rating: r, review: rev, rewatch: i === 1, created_at: now() }));
      // a few movies and anime too (skipped quietly if those sites can't be reached)
      const first = async (fn, q) => { try { const r = await fn(q); return r[0] ? slim(r[0]) : null; } catch (e) { return null; } };
      const movies = (await Promise.all(['Interstellar', 'The Dark Knight', 'Spider-Man: Across the Spider-Verse', 'Dune: Part Two', 'Oppenheimer'].map(n => first(searchMovies, n)))).filter(Boolean);
      const anime = (await Promise.all(['Frieren: Beyond Journey\'s End', 'Your Name', 'Spirited Away'].map(n => first(searchAnime, n)))).filter(Boolean);
      const extra = [[movies[0], 5, 5, 'Cried at the docking scene again.'], [movies[1], 4.5, 15, null], [movies[2], 5, 38, 'Best animation I have ever seen.'], [movies[3], 4, 52, null], [anime[0], 5, 12, 'Slow, quiet and perfect.'], [anime[1], 4.5, 64, null]];
      const seenK = new Set(); extra.forEach(([s, r, ago, rev], k) => { if (s && !seenK.has(s.key) && seenK.add(s.key)) diary.push({ id: uid() + 'x' + k, show_key: s.key, show: s, media_type: s.type, watched_on: daysAgo(ago), rating: r, review: rev, rewatch: false, created_at: now() }); });
      const ok = a => a.filter((x, i) => x && a.findIndex(y => y && y.key === x.key) === i);
      db = {
        profile: {
          id: 'preview', display_name: 'Ilan', avatar_url: null, top5: [S_(1), S_(0), S_(4), S_(3), S_(5)],
          ranks: { tv: [S_(1), S_(4), S_(6), S_(5), S_(7), S_(2), S_(8)], movie: ok([movies[0], movies[2], movies[1], movies[3]]), anime: ok([anime[0], S_(0), S_(3), anime[1]]) },
          tiers: { tv: { S: [S_(1), S_(4)], A: [S_(6), S_(5), S_(7)], B: [S_(2)], C: [S_(8)], D: [] } },
          lists: [{ id: uid(), name: 'Comfort shows', desc: 'For when I need something easy.', ranked: false, items: [S_(2), S_(6), S_(5)], created: now() },
            { id: uid() + 'b', name: 'Best of all time', desc: '', ranked: true, items: ok([S_(1), movies[0], anime[0], S_(4)]), created: now() }]
        },
        diary,
        watch: [...[9, 10, 11, 12, 13].map(i => ({ show_key: S_(i).key, show: S_(i), added_at: now() })), ...ok([movies[4], anime[2]]).map(s => ({ show_key: s.key, show: s, added_at: now() }))],
        favs: [0, 1, 4].map(i => ({ show_key: S_(i).key, show: S_(i), created_at: now() }))
      };
      if (failed) { S.offline = true; } else save(); // only keep sample data that loaded properly
    }
    return {
      preview: true,
      async session() { return user; },
      onAuth() {},
      async signIn() {}, async signUp() { return true; }, async signOut() {},
      async reset() { try { localStorage.removeItem(KEY); } catch (e) {} db = null; },
      async loadAll() {
        if (!db) { try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; } }
        if (db && JSON.stringify(db).includes('"demo:')) db = null; // older broken sample data: try again
        if (!db) await seed();
        if (!db.eps) db.eps = [];
        return { profile: { ...db.profile }, diary: [...db.diary], watch: [...db.watch], favs: [...db.favs], eps: [...db.eps] };
      },
      async saveProfile(id, p) { Object.assign(db.profile, p); save(); return { ...db.profile }; },
      async saveEp(u, row) { const x = { ...row, updated_at: now() }; db.eps = [x, ...db.eps.filter(e => !(e.show_key === row.show_key && e.season === row.season && e.number === row.number))]; save(); return x; },
      async delEp(k, se, n) { db.eps = db.eps.filter(e => !(e.show_key === k && e.season === se && e.number === n)); save(); },
      async addDiary(r) { const x = { ...r, id: uid(), created_at: now() }; db.diary.push(x); save(); return x; },
      async updDiary(i, p) { const x = db.diary.find(e => e.id === i); Object.assign(x, p); save(); return { ...x }; },
      async delDiary(i) { db.diary = db.diary.filter(e => e.id !== i); save(); },
      async addWatch(u, s) { const x = { show_key: s.key, show: s, added_at: now() }; db.watch = [x, ...db.watch.filter(w => w.show_key !== s.key)]; save(); return x; },
      async delWatch(k) { db.watch = db.watch.filter(w => w.show_key !== k); save(); },
      async addFav(u, s) { const x = { show_key: s.key, show: s, created_at: now() }; db.favs = [x, ...db.favs.filter(w => w.show_key !== s.key)]; save(); return x; },
      async delFav(k) { db.favs = db.favs.filter(w => w.show_key !== k); save(); },
      async uploadAvatar(u, blob) { return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); }); }
    };
  }

  // ---------- state ----------
  const S = { user: null, profile: null, diary: [], watch: [], favs: [], eps: [], view: 'home', tab: 'profile', popular: null, popErr: false, q: '', results: null, searching: false, offline: false, airing: null, hours: null, sort: { watch: store.get('sort-watch', 'recent'), favs: store.get('sort-favs', 'recent') }, gen: { watch: 'All', favs: 'All' }, df: { q: '', year: 'all', rating: 'all', genre: 'all' }, recent: store.get('recent', []),
    type: store.get('type', 'all'), htype: store.get('htype', 'all'), stype: store.get('stype', 'all'), vm: { watch: store.get('vm-watch', 'shelf'), favs: store.get('vm-favs', 'shelf') }, mv: null, an: null, mins: null, flowI: {},
    pv: { top: store.get('pv-top', 'tv'), rate: store.get('pv-rate', 'all'), stats: store.get('pv-stats', 'all') } };
  const VIEWS = ['home', 'add', 'saved'];
  const allShows = () => { const m = new Map(); for (const x of [...S.diary, ...S.watch, ...S.favs]) if (x.show && !m.has(x.show_key)) m.set(x.show_key, x.show); return m; };
  const TABS = [['profile', 'Profile'], ['diary', 'Diary'], ['lists', 'Lists'], ['watchlist', 'Watchlist'], ['favorites', 'Favorites']];
  const reg = new Map();
  const isFav = k => S.favs.some(f => f.show_key === k);
  const onWatch = k => S.watch.some(w => w.show_key === k);
  const entriesFor = k => S.diary.filter(e => e.show_key === k);
  const sortDiary = () => S.diary.sort((a, b) => (b.watched_on > a.watched_on ? 1 : b.watched_on < a.watched_on ? -1 : (b.created_at > a.created_at ? 1 : -1)));
  let api = null;

  // ---------- small renderers ----------
  function posterHtml(s, lg) {
    const src = safeImg(lg ? (s.posterLg || s.poster) : s.poster);
    return `<div class="poster">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : phHtml(s)}</div>`;
  }
  const phHtml = s => `<div class="ph"><span>${ICON.tv}</span><small>${esc(s.name)}</small></div>`;
  // if a poster fails to load, swap in the placeholder
  document.addEventListener('error', e => {
    const im = e.target;
    if (im && im.tagName === 'IMG' && im.classList.contains('hbg')) { im.remove(); return; }
    if (im && im.tagName === 'IMG' && im.parentElement && im.parentElement.classList.contains('poster')) {
      const k = im.closest('[data-show]') ? im.closest('[data-show]').dataset.show : '';
      const s = reg.get(k) || { name: '' };
      im.outerHTML = phHtml(s);
    }
  }, true);
  function pc(s, sub) {
    reg.set(s.key, s);
    return `<button class="pc press" data-show="${esc(s.key)}" aria-label="${esc(s.name)}">${posterHtml(s)}<div class="nm">${esc(s.name)}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</button>`;
  }
  function drow(e) {
    const s = e.show; reg.set(s.key, s);
    const d = new Date(e.watched_on + 'T12:00:00'), t = typeOf(s);
    return `<button class="drow" data-entry="${esc(e.id)}">
      <span class="dd"><b>${d.getDate()}</b><small>${d.toLocaleString('en-US', { weekday: 'short' })}</small></span>
      ${posterHtml(s)}
      <span class="dinfo"><span class="dt">${esc(s.name)}</span>
        <span class="dm">${S.type === 'all' ? `<i class="tdot t-${t}"></i><em>${TLABEL[t]}</em>` : ''}${s.year ? `<em>${esc(s.year)}</em>` : ''}${e.rating ? `<span class="stars" aria-label="${Number(e.rating)} stars">${starStr(Number(e.rating))}</span>` : '<em class="nr">Not rated</em>'}</span></span>
      <span class="dic">${isFav(s.key) ? `<span class="heart" aria-label="Favorite">${ICON.heart}</span>` : ''}${e.rewatch ? `<span aria-label="Rewatch">${ICON.redo}</span>` : ''}${e.review ? `<span aria-label="Has a review">${ICON.lines}</span>` : ''}</span>
    </button>`;
  }
  function entryRow(e, withDay) {
    const s = e.show; reg.set(s.key, s);
    return `<button class="entry" data-entry="${esc(e.id)}">
      ${withDay ? `<span class="day" aria-hidden="true">${Number(e.watched_on.slice(8, 10))}</span>` : ''}
      ${posterHtml(s)}
      <span class="info"><span class="t">${esc(withDay ? s.name : fmtDate(e.watched_on))} ${withDay && s.year ? `<span>${esc(s.year)}</span>` : ''}</span>
      <span class="marks">${withDay && S.type === 'all' ? typeBadge(s) : ''}${e.rating ? `<span class="stars" aria-label="${Number(e.rating)} stars">${starStr(Number(e.rating))}</span>` : ''}${isFav(s.key) ? `<span class="heart" aria-label="Favorite">${ICON.heart}</span>` : ''}${e.rewatch ? `<span aria-label="Rewatch">${ICON.redo}</span>` : ''}${e.review ? `<span aria-label="Has a review">${ICON.lines}</span>` : ''}</span></span>
    </button>`;
  }
  const empty = (title, text) => `<div class="empty"><div class="ic">${ICON.tv}</div><b>${title}</b><p>${text}</p></div>`;
  const TLBL = { all: 'All', tv: 'TV', movie: 'Movies', anime: 'Anime' };
  const TICON = {
    all: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
    tv: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="m8 3 4 4 4-4"/></svg>',
    movie: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="3" y="9" width="18" height="11" rx="2"/><path d="m3.5 9 2-5 15 0-2 5M9 4 7.5 9M15 4l-1.5 5"/></svg>',
    anime: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M10.5 13.7C14.9 10.5 19 6.5 22.7 1.4c.3.4.3.9.1 1.3C19.9 7.6 16 11.6 11.7 14.9z"/><rect x="8" y="13.8" width="5" height="1.7" rx=".85" transform="rotate(45 10.5 14.65)"/><path d="M9.6 15.9 3.2 22.3" stroke="currentColor" stroke-width="2.3" stroke-dasharray="1.5 .55"/><circle cx="3" cy="22.5" r="1.05"/></svg>'
  };
  // the little circle clicker that lives in a card's top right corner
  const clicker = (attr, cur, opts) => `<div class="clk" role="group" aria-label="Choose type" style="--i:${Math.max(0, opts.indexOf(cur))}"><span class="knob" data-k="${cur}" aria-hidden="true"></span>${opts.map(k => `<button class="k-${k}${cur === k ? ' on' : ''}" data-${attr}="${k}" aria-pressed="${cur === k}" aria-label="${TLBL[k]}" title="${TLBL[k]}">${TICON[k]}</button>`).join('')}</div>`;
  // separate bubbles with an indicator that slides between them
  const typeSwitch = (attr, cur, cls = '') => `<div class="tsw bub ${cls}" role="group" aria-label="Type"><span class="ind" data-k="${cur}" aria-hidden="true"></span>${TYPES.map(([k, l]) => `<button class="k-${k}" data-${attr}="${k}" aria-pressed="${cur === k}"><i>${TICON[k]}</i><span>${l}</span></button>`).join('')}</div>`;
  function placeInd(sw, anim) {
    const ind = sw && sw.querySelector('.ind'), b = sw && sw.querySelector('[aria-pressed=true]'); if (!ind || !b) return;
    if (!anim || reduceMotion()) ind.style.transition = 'none';
    ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`; ind.dataset.k = b.className.match(/k-(\w+)/)[1];
    if (!anim || reduceMotion()) { void ind.offsetWidth; ind.style.transition = ''; }
  }
  const placeAll = () => document.querySelectorAll('.tsw.bub').forEach(sw => placeInd(sw, false));
  addEventListener('resize', () => { cancelAnimationFrame(placeAll.r); placeAll.r = requestAnimationFrame(placeAll); });
  // press a bubble: slide the indicator, pop the icon, return which way we moved
  function pressType(sw, b) {
    const btns = [...sw.querySelectorAll('button')], from = btns.findIndex(x => x.getAttribute('aria-pressed') === 'true'), to = btns.indexOf(b);
    btns.forEach(x => x.setAttribute('aria-pressed', x === b));
    b.classList.remove('popi'); void b.offsetWidth; b.classList.add('popi');
    placeInd(sw, true);
    return to >= from ? 1 : -1;
  }
  // content slides in from the side you moved toward
  function swapMain(dir) {
    const m = $('#main'); if (reduceMotion()) return;
    m.classList.remove('enter', 'swl', 'swr'); void m.offsetWidth; m.classList.add(dir > 0 ? 'swr' : 'swl');
  }

  // ---------- views ----------
  function setView(v) {
    const changed = S.view !== v;
    S.view = v;
    document.querySelectorAll('#nav [data-go]').forEach(b => { if (b.dataset.go === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $('#glow').style.transform = `translateX(${VIEWS.indexOf(v) * 100}%)`;
    renderTop(); renderMain(true); $('#main').scrollTop = 0;
    if (v === 'add' && changed) setTimeout(() => { const i = $('#q'); if (i) i.focus({ preventScroll: true }); }, 60);
    syncHist();
  }

  function miniAvatar() {
    const av = S.profile && safeImg(S.profile.avatar_url);
    return `<span class="mini">${av ? `<img src="${esc(av)}" alt="">` : ICON.person}</span>`;
  }

  function renderTop() {
    const t = $('#top');
    if (S.view === 'home') {
      const st = h2h(), played = st.day === dayKey() && st.pick, streak = st.last === dayKey() || st.last === dayKey(new Date(Date.now() - 864e5)) ? (st.streak || 0) : 0;
      t.innerHTML = `<div class="hbar"><div class="brand big lock">${logoSvg(58)}<b>Screen<span>Vault</span></b></div>
        <div class="hact"><button class="hchip${played ? '' : ' live'}" id="hFight" aria-label="${played ? `Daily matchup done, ${streak} day streak` : 'Today\'s matchup is ready'}">${ICON.glove}<b>${played ? streak : 'Fight'}</b>${played ? '' : '<i class="ping" aria-hidden="true"></i>'}</button>
        <button class="ibtn hb" id="hPick" aria-label="Pick something from my watchlist">${ICON.dice}</button>
        <button class="ibtn hb" id="gear" aria-label="Settings">${ICON.gear}</button></div></div>${typeSwitch('htype', S.htype, 'intop')}`;
      $('#hFight').onclick = () => { S.tab = 'lists'; setView('saved'); };
      $('#hPick').onclick = () => { if (!S.watch.length) return toast('Add a few things to your watchlist first'); S.tab = 'watchlist'; setView('saved'); setTimeout(() => { const b = $('[data-shuffle]'); if (b) pickForMe(b); }, 380); };
      t.querySelectorAll('[data-htype]').forEach(b => b.onclick = () => {
        if (S.htype === b.dataset.htype) return;
        const dir = pressType($('.tsw', t), b);
        S.htype = b.dataset.htype; store.set('htype', S.htype); renderMain(); $('#main').scrollTop = 0; swapMain(dir);
      });
    } else if (S.view === 'add') {
      const ph = { all: 'Shows, movies or anime', tv: 'What show are you looking for?', movie: 'What movie are you looking for?', anime: 'What anime are you looking for?' }[S.stype];
      t.innerHTML = `<div class="trow"><h1>Add anything</h1></div><div class="sbox">${ICON.search}<input id="q" type="search" placeholder="${ph}" autocomplete="off" aria-label="Search" enterkeyhint="search"></div>${typeSwitch('stype', S.stype, 'intop')}`;
      const i = $('#q'); i.value = S.q; i.addEventListener('input', onSearch);
      t.querySelectorAll('[data-stype]').forEach(b => b.onclick = () => {
        if (S.stype === b.dataset.stype) return;
        const dir = pressType($('.tsw', t), b);
        S.stype = b.dataset.stype; store.set('stype', S.stype); S.results = null;
        $('#q').placeholder = { all: 'Shows, movies or anime', tv: 'What show are you looking for?', movie: 'What movie are you looking for?', anime: 'What anime are you looking for?' }[S.stype];
        renderMain(); swapMain(dir); if (S.q.trim().length >= 2) $('#q').dispatchEvent(new Event('input'));
      });
    } else {
      const idx = TABS.findIndex(([k]) => k === S.tab);
      t.innerHTML = `<div class="seg" role="tablist" aria-label="Saved sections" style="--n:${TABS.length}"><span class="pill" id="pill" style="transform:translateX(${idx * 100}%)"></span>${TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${l}</button>`).join('')}</div>${typeSwitch('type', S.type, 'intop')}`;
      const sw = $('.tsw', t); if (sw) sw.hidden = S.tab === 'profile';
      t.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => selectTab(b.dataset.tab));
      t.querySelectorAll('[data-type]').forEach(b => b.onclick = () => {
        if (S.type === b.dataset.type) return;
        const dir = pressType($('.tsw', t), b);
        S.type = b.dataset.type; store.set('type', S.type);
        renderMain(); $('#main').scrollTop = 0; swapMain(dir);
      });
    }
    const g = $('#gear'); if (g) g.onclick = openSettings;
    requestAnimationFrame(placeAll);
  }
  function selectTab(k) {
    if (k === S.tab) return;
    S.tab = k;
    const idx = TABS.findIndex(([x]) => x === k);
    $('#pill').style.transform = `translateX(${idx * 100}%)`;
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === k));
    const sw = $('#top .tsw'); if (sw) { sw.hidden = k === 'profile'; if (!sw.hidden) requestAnimationFrame(() => placeInd(sw, false)); }
    renderMain(true); $('#main').scrollTop = 0;
  }

  function renderMain(animate) {
    const m = $('#main');
    const keep = {}; m.querySelectorAll('[data-keep]').forEach(el => { keep[el.dataset.keep] = el.scrollLeft; });
    if (S.view === 'home') m.innerHTML = homeHtml();
    else if (S.view === 'add') m.innerHTML = searchHtml();
    else m.innerHTML = { profile: profileHtml, diary: diaryHtml, lists: listsHtml, watchlist: watchHtml, favorites: favHtml }[S.tab]();
    const n = $('.pname', m); if (n) n.textContent = (S.profile && S.profile.display_name) || '';
    m.querySelectorAll('[data-keep]').forEach(el => { if (keep[el.dataset.keep]) el.scrollLeft = keep[el.dataset.keep]; });
    if (S.view === 'home') bindHero();
    bindFlows(m);
    if (animate) { m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter'); }
  }

  function homeHtml() {
    const sk = n => `<div class="rowx">${Array.from({ length: n }, () => `<div class="pc"><div class="poster skel"></div></div>`).join('')}</div>`;
    const t = S.htype;
    const tvLoading = !S.popular && !S.popErr;
    const mvLoading = !S.mv, anLoading = !S.an;
    const loading = t === 'tv' ? tvLoading : t === 'movie' ? mvLoading : t === 'anime' ? anLoading : tvLoading;
    // 1. spotlight hero
    let heroItems = [], heroLbl = i => `#${i + 1} trending this week`;
    if (t === 'tv') heroItems = (S.popular || []).slice(0, 5);
    else if (t === 'movie') heroItems = ((S.mv && S.mv.week) || []).slice(0, 5);
    if (t === 'movie' && S.mv && S.mv.simkl) heroLbl = i => `#${i + 1} on Simkl this week`;
    else if (t === 'anime') heroItems = ((S.an && S.an.trend) || []).slice(0, 5);
    else {
      const a = S.popular || [], b = (S.mv && S.mv.week) || [], c = (S.an && S.an.trend) || [];
      for (let i = 0; i < 2; i++) for (const l of [a, b, c]) if (l[i]) heroItems.push(l[i]);
      heroLbl = (i, s) => typeOf(s) === 'movie' && S.mv && S.mv.simkl ? 'Trending on Simkl' : `Trending ${{ tv: 'show', movie: 'movie', anime: 'anime' }[typeOf(s)]}`;
    }
    let hero = '';
    if (loading && !heroItems.length) hero = `<div class="herowrap"><div class="hero"><div class="hcard skel"></div></div></div>`;
    else if (heroItems.length) {
      hero = `<div class="herowrap"><div class="hero" id="hero" data-keep="hero-${t}">${heroItems.map((s, i) => {
        reg.set(s.key, s);
        const bg = safeImg(s.backdrop) || safeImg(s.posterLg);
        return `<article class="hcard" data-show="${esc(s.key)}" role="button" tabindex="0" aria-label="${esc(heroLbl(i, s) + ': ' + s.name)}">
          ${bg ? `<img class="hbg" src="${esc(bg)}" alt="" ${i ? 'loading="lazy"' : ''} decoding="async">` : ''}
          <div class="hshade"></div>
          <div class="hinfo"><span class="hrank">${esc(heroLbl(i, s))}</span>
            <h3>${esc(s.name)}${s.rating ? ` <small>${pubHtml(s.rating)}</small>` : ''}</h3>
            ${s.genres.length ? `<div class="gchips">${s.genres.slice(0, 2).map(g => gChip(g)).join('')}</div>` : ''}
            <div class="hbtns"><button class="hbtn blue" data-hwatch="${esc(s.key)}">${ICON.bookmark}<span>Watchlist</span></button><button class="hbtn" data-hlog="${esc(s.key)}"><span>Log it</span></button></div></div>
        </article>`;
      }).join('')}</div>
      <div class="dots" role="tablist" aria-label="Trending">${heroItems.map((s, i) => `<button class="hdot" data-dot="${i}" aria-label="Item ${i + 1}" aria-selected="${i === 0}"></button>`).join('')}</div></div>`;
    }
    // 2. airing this week (your shows)
    let air = '';
    const tracked = [...allShows().entries()].some(([k, s]) => k.startsWith('tvmaze:') && ofType(t)(s));
    if (tracked && t !== 'movie') {
      const list = (S.airing || []).filter(a => ofType(t)(a.show));
      if (S.airing === null) air = sk(3);
      else if (!list.length) air = `<p class="note">No new episodes from your ${t === 'anime' ? 'anime' : 'shows'} this week.</p>`;
      else air = `<div class="rowx air" data-keep="air">${list.map(a => pc(a.show, `<span class="when">${dayLabel(a.ep.airdate)}</span><span>S${a.ep.season} E${a.ep.number}</span>`)).join('')}</div>`;
      air = `<section class="sec"><h2>Airing this week</h2>${air}</section>`;
    }
    // 3. top 10
    const t10Html = (title, list, ld, kk) => {
      if (ld) return `<section class="sec"><h2>${title}</h2>${sk(3)}</section>`;
      if (!list || !list.length) return '';
      return `<section class="sec"><h2>${title}</h2><div class="rowx t10" data-keep="t10${kk}">${list.slice(0, 10).map((s, i) => {
        reg.set(s.key, s);
        return `<button class="pc t10i press" data-show="${esc(s.key)}" aria-label="${esc('Number ' + (i + 1) + ': ' + s.name)}"><span class="rk${i ? '' : ' one'}" aria-hidden="true">${i + 1}</span>${posterHtml(s)}</button>`;
      }).join('')}</div></section>`;
    };
    const rowHtml = (title, list, color, kk) => list && list.length ? `<section class="sec"><h2 class="gh" style="--g:${color}"><i></i>${esc(title)}</h2>
      <div class="rowx" data-keep="${kk}">${list.map(s => pc(s, pubHtml(s.rating))).join('')}</div></section>` : '';
    const skRows = names => names.slice(0, 2).map(n => `<section class="sec"><h2 class="gh" style="--g:${gColor(n)}"><i></i>Popular in ${esc(n)}</h2>${sk(3)}</section>`).join('');
    let t10 = '', rows = '';
    if (t === 'tv') {
      t10 = t10Html('Top 10 today', S.top10, tvLoading, 'tv');
      rows = tvLoading ? skRows(GENRE_ROWS.map(x => x[1])) : (S.grows || []).map(g => rowHtml('Popular in ' + g.name, g.list, gColor(g.name), 'g' + g.id)).join('');
    } else if (t === 'movie') {
      t10 = t10Html(S.mv && S.mv.simkl ? 'Simkl Trending Today' : 'Top 10 movies today', S.mv && S.mv.day, mvLoading, 'mv');
      rows = mvLoading ? skRows(MOVIE_ROWS.map(x => x[1])) : (S.mv.rows || []).map(g => rowHtml((S.mv.simkl ? 'Simkl trending in ' : 'Popular in ') + g.name, g.list, gColor(g.name), 'm' + g.id)).join('');
    } else if (t === 'anime') {
      t10 = t10Html('Top 10 this season', S.an && S.an.season, anLoading, 'an');
      rows = anLoading ? skRows(ANI_ROWS) : (S.an.rows || []).map(g => rowHtml('Popular in ' + g.name, g.list, gColor(g.name), 'a' + normName(g.name))).join('');
    } else {
      t10 = t10Html('Top 10 shows today', S.top10, tvLoading, 'tv');
      rows = (mvLoading ? skRows(['Trending movies']) : rowHtml(S.mv.simkl ? 'Simkl Trending Movies' : 'Trending movies', S.mv.week, '#ff8a1f', 'allmv'))
        + (anLoading ? skRows(['Trending anime']) : rowHtml('Trending anime', S.an.trend, '#ff6fae', 'allan'));
    }
    const off = (t === 'tv' || t === 'all') ? (S.offline || S.popErr) : t === 'movie' ? (S.mv && S.mv.err) : (S.an && S.an.err);
    return `${off ? `<div class="banner warn">Can't reach the ${t === 'anime' ? 'anime' : t === 'movie' ? 'movie' : 'show'} database, so posters and info won't load. If you opened this inside the Claude app, open it in Safari or Chrome instead, or from the GitHub link once it's up.</div>` : ''}
      ${hero}${air}${t10}${rows}
      <p class="credit">${useSimkl() ? 'Movie info and movie trending from <a href="https://simkl.com" target="_blank" rel="noopener">Simkl</a>. TV trending rows from TMDB.' : 'Movies and trending rows from TMDB.'} This product uses the TMDB API but is not endorsed or certified by TMDB. Show info from <a href="https://www.tvmaze.com" target="_blank" rel="noopener">TVmaze</a> (CC BY-SA). Anime info from <a href="https://anilist.co" target="_blank" rel="noopener">AniList</a>.</p>`;
  }
  function bindHero() {
    const h = $('#hero'); if (!h) return;
    const dots = [...document.querySelectorAll('[data-dot]')];
    let raf = 0;
    const cur = () => Math.round(h.scrollLeft / Math.max(1, h.firstElementChild.offsetWidth + 12));
    const mark = () => { const i = cur(); dots.forEach((d, j) => d.setAttribute('aria-selected', i === j)); };
    h.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(mark); }, { passive: true });
    dots.forEach(d => d.onclick = () => h.scrollTo({ left: +d.dataset.dot * (h.firstElementChild.offsetWidth + 12), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    mark();
  }

  function trendFor(t) {
    if (t === 'tv') return (S.popular || []).slice(0, 8);
    if (t === 'movie') return ((S.mv && S.mv.week) || []).slice(0, 8);
    if (t === 'anime') return ((S.an && S.an.trend) || []).slice(0, 8);
    const out = [], a = S.popular || [], b = (S.mv && S.mv.week) || [], c = (S.an && S.an.trend) || [];
    for (let i = 0; i < 3; i++) for (const l of [a, b, c]) if (l[i]) out.push(l[i]);
    return out;
  }
  function searchHtml() {
    if (S.searching) return `<div class="spin" aria-label="Searching"></div>`;
    if (S.results === null) {
      const rec = S.recent.length ? `<div class="subh"><h3>Recent searches</h3><button id="clrRecent">Clear</button></div><div class="recent">${S.recent.map(q => `<button class="rchip" data-recent="${esc(q)}">${ICON.clock}${esc(q)}</button>`).join('')}</div>` : '';
      const trend = trendFor(S.stype);
      const tr = trend.length ? `<div class="subh"><h3>Trending this week</h3></div>${trend.map(s => resRow(s)).join('')}` : '';
      return (rec || tr) ? `<div style="padding-bottom:8px">${rec}${tr}</div>` : empty('Find anything', 'Search any show, movie or anime to log it, rate it or save it for later.');
    }
    if (!S.results.length) return empty('Nothing found', 'Try another spelling or a shorter name.');
    return `<div style="padding:8px 0 24px">${S.results.map(s => resRow(s)).join('')}</div>`;
  }
  function resRow(s) {
    reg.set(s.key, s);
    const tags = [entriesFor(s.key).length ? 'Logged' : '', onWatch(s.key) ? 'On watchlist' : ''].filter(Boolean);
    const t = typeOf(s);
    const meta = t === 'movie' ? [(s.genres || []).slice(0, 2).join(', ')] : t === 'anime' ? [s.fmt, s.network, (s.genres || []).slice(0, 2).join(', ')] : [s.network, (s.genres || []).slice(0, 2).join(', ')];
    return `<button class="res" data-show="${esc(s.key)}">${posterHtml(s)}
      <span class="tx"><b>${esc(s.name)}</b> ${s.year ? `<span class="yr">${esc(s.year)}</span>` : ''}
      <div class="meta">${typeBadge(s)}${esc(meta.filter(Boolean).join(' · '))}</div>
      ${tags.map(t => `<span class="chip">${t}</span>`).join('')}</span>
      <span class="pr">${pubHtml(s.rating)}</span></button>`;
  }
  function dayLabel(d) {
    const [y, m, dd] = d.split('-').map(Number), t = new Date(y, m - 1, dd), n = new Date(); n.setHours(0, 0, 0, 0);
    const diff = Math.round((t - n) / 864e5), wd = t.toLocaleDateString('en-US', { weekday: 'short' });
    if (diff === 0) return 'Today'; if (diff === 1) return 'Tomorrow'; if (diff === -1) return 'Yesterday';
    return diff < 0 ? 'Aired ' + wd : wd;
  }

  function top5Of(t) {
    const p = S.profile || {};
    if (p.top5s && Array.isArray(p.top5s[t])) return [...p.top5s[t], null, null, null, null, null].slice(0, 5);
    const legacy = (Array.isArray(p.top5) ? p.top5 : []).filter(x => x && typeOf(x) === t);
    return [...legacy, null, null, null, null, null].slice(0, 5);
  }
  const NOUNP = { all: 'everything', tv: 'TV shows', movie: 'movies', anime: 'anime' };
  function profileHtml() {
    const p = S.profile || {};
    const av = safeImg(p.avatar_url);
    const pv = S.pv;
    const top = top5Of(pv.top);
    const podium = [3, 1, 0, 2, 4].map(i => {
      const s = top[i]; if (s) reg.set(s.key, s);
      return `<button class="slot r${i + 1} press" data-slot="${i}" aria-label="${s ? esc('Number ' + (i + 1) + ': ' + s.name) : 'Pick number ' + (i + 1)}">
        ${s ? posterHtml(s) : `<span class="open">+</span>`}<span class="block"><i>${i + 1}</i></span></button>`;
    }).join('');
    const filled = top.filter(Boolean).length;
    // ratings
    const RD = S.diary.filter(ofType(pv.rate));
    const seen = new Set(), counts = Array(10).fill(0);
    let sum = 0;
    for (const e of RD) { if (seen.has(e.show_key)) continue; seen.add(e.show_key); if (e.rating) { counts[Math.round(Number(e.rating) * 2) - 1]++; sum += Number(e.rating); } }
    const total = counts.reduce((a, b) => a + b, 0), max = Math.max(1, ...counts);
    const mode = total ? (counts.indexOf(Math.max(...counts)) + 1) / 2 : 0;
    const avg = total ? sum / total : 0;
    const persona = avg >= 4.2 ? ['easy', 'Easy to please'] : avg >= 3.4 ? ['fair', 'Fair judge'] : ['tough', 'Tough critic'];
    const logged = S.diary.length, favs = S.favs.length, wl = S.watch.length;
    return `<div class="phero"><button class="avatar press" id="avBtn" aria-label="Change profile picture"><span class="in">${av ? `<img src="${esc(av)}" alt="">` : ICON.person}</span><span class="cam">${ICON.cam}</span></button>
        <div class="pname"></div>${av ? '' : '<div class="phint">Tap the photo to add your picture</div>'}
        <div class="pcounts"><span><b>${logged}</b>Logs</span><span><b>${favs}</b>Favorites</span><span><b>${wl}</b>Watchlist</span></div></div>
      <section class="card pcard hof" id="cHof">
        <div class="kbeams" aria-hidden="true"></div>
        <div class="khead"><div class="ktitle"><span class="kmark">${ICON.crown}</span><div><h2 class="foil">Hall of Fame</h2><p class="ksub">All-time top 5 · <em class="swp">${TLBL[pv.top]}</em></p></div></div>${clicker('ptop', pv.top, ['tv', 'movie', 'anime'])}</div>
        <div class="kbody"><div class="podium">${podium}</div>
        <p class="hnote pfoot">${filled === 5 ? 'Tap any spot to swap it out.' : `${5 - filled} spot${5 - filled === 1 ? '' : 's'} open. Tap a + to pick one.`}</p></div>
      </section>
      <section class="card pcard rdna" id="cRate">
        <div class="khead"><div class="ktitle"><span class="kmark st">${'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.8l2.7 5.7 6.2.8-4.6 4.3 1.2 6.2L12 16.8l-5.5 3 1.2-6.2L3.1 9.3l6.2-.8z"/></svg>'}</span><div><h2>Rating DNA</h2><p class="ksub"><em class="swp">${pv.rate === 'all' ? 'Everything you rate' : `Your ${pv.rate === 'tv' ? 'TV' : pv.rate} scores`}</em></p></div></div>${clicker('prate', pv.rate, ['all', 'tv', 'movie', 'anime'])}</div>
        <div class="kbody">${total ? `<div class="rbig"><b>${avg.toFixed(1)}</b><div><span class="stars">${starStr(Math.round(avg * 2) / 2)}</span><span class="persona p-${persona[0]}">${persona[1]}</span><small>${total} ${NOUNP[pv.rate] === 'everything' ? 'titles' : NOUNP[pv.rate]} rated</small></div></div>` : ''}
          <div class="rbars" role="img" aria-label="Ratings spread">${counts.map((c, i) => `<span class="${c && c === max ? 'top' : ''}${c ? '' : ' z'}" style="--h:${c ? Math.max(6, c / max * 100) : 0}%;--n:${i}" title="${c} × ${starStr((i + 1) / 2)}"><i${c && c === max ? ` data-c="${c}"` : ''}></i><small>${i % 2 ? (i + 1) / 2 : ''}</small></span>`).join('')}</div>
          <p class="hnote pfoot">${total ? `Your go-to score is <b>${starStr(mode)}</b>. Based on your latest rating for each title.` : `Rate ${NOUNP[pv.rate]} in your diary and your rating DNA shows up here.`}</p></div>
      </section>${statsHtml(S.diary.filter(ofType(pv.stats)), pv.stats)}<div style="height:12px"></div>`;
  }

  // a card's clicker moved: slide the knob, then swap just that card's body
  function swapCard(btn, k) {
    const clk = btn.closest('.clk'), btns = [...clk.querySelectorAll('button')], i = btns.indexOf(btn);
    const dir = i >= +(clk.style.getPropertyValue('--i') || 0) ? 1 : -1;
    clk.style.setProperty('--i', i); $('.knob', clk).dataset.k = btn.className.match(/k-(\w+)/)[1];
    btns.forEach(x => { x.classList.toggle('on', x === btn); x.setAttribute('aria-pressed', x === btn); });
    const id = { top: 'cHof', rate: 'cRate', stats: 'cStats' }[k], card = $('#' + id);
    const tmp = document.createElement('div'); tmp.innerHTML = profileHtml();
    const nw = $('#' + id, tmp); if (!card || !nw) return renderMain();
    const os = $('.ksub', card), ns = $('.ksub', nw); if (os && ns) { os.innerHTML = ns.innerHTML; os.classList.remove('flip'); void os.offsetWidth; os.classList.add('flip'); }
    const ob = $('.kbody', card), nb = $('.kbody', nw);
    if (!ob || !nb) return;
    if (reduceMotion()) { ob.replaceWith(nb); return; }
    const h = ob.offsetHeight; card.style.minHeight = card.offsetHeight + 'px';
    ob.classList.add(dir > 0 ? 'outl' : 'outr');
    setTimeout(() => { nb.classList.add('swapin', dir > 0 ? 'inr' : 'inl'); ob.replaceWith(nb); card.style.minHeight = ''; }, 150);
  }
  function statsHtml(D, t) {
    const head = `<div class="khead"><div class="ktitle"><span class="kmark bl">${ICON.clock}</span><div><h2>Watch report</h2><p class="ksub"><em class="swp">${t === 'all' ? 'Everything logged' : 'Your ' + NOUNP[t]}</em></p></div></div>${clicker('pstats', t, ['all', 'tv', 'movie', 'anime'])}</div>`;
    if (!D.length) return `<section class="card statcard" id="cStats">${head}<div class="kbody"><p class="hnote">Log some ${NOUNP[t]} and your stats fill in here.</p></div></section>`;
    const shows = new Map(); for (const e of D) if (!shows.has(e.show_key)) shows.set(e.show_key, e);
    const rated = [...shows.values()].filter(e => e.rating);
    const avg = rated.length ? (rated.reduce((a, e) => a + Number(e.rating), 0) / rated.length).toFixed(1) : '–';
    const year = String(new Date().getFullYear());
    const g = {}; for (const e of shows.values()) for (const x of (e.show.genres || [])) g[x] = (g[x] || 0) + 1;
    const gs = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 5), gmax = gs.length ? gs[0][1] : 1;
    const months = []; const now = new Date();
    for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ ym: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, l: d.toLocaleString('en-US', { month: 'narrow' }), n: 0 }); }
    for (const e of D) { const m = months.find(x => x.ym === e.watched_on.slice(0, 7)); if (m) m.n++; }
    const mmax = Math.max(...months.map(m => m.n)), best = months.slice().reverse().find(m => m.n === mmax);
    const hours = S.mins ? Math.round(D.reduce((a, e) => a + (S.mins[e.show_key] || 0), 0) / 60) : null;
    const hrs = hours === null ? '<span class="skel" style="display:inline-block;width:56px;height:26px;border-radius:6px;vertical-align:middle"></span>' : hours.toLocaleString();
    const by = t === 'all' ? ['tv', 'movie', 'anime'].map(k => [k, [...shows.values()].filter(e => typeOf(e.show) === k).length]) : [];
    const lbl = noun(t, 2);
    const tile = (cls, icon, val, label) => `<div class="stat ${cls}"><i>${icon}</i><b>${val}</b><span>${label}</span></div>`;
    return `<section class="card statcard" id="cStats">${head}<div class="kbody">
      <div class="statgrid">
        ${tile('c1', ICON.clock, hrs, 'Hours watched')}
        ${tile('c2', TICON.movie, shows.size, lbl[0].toUpperCase() + lbl.slice(1) + ' logged')}
        ${tile('c3', ICON.cal || ICON.clock, D.filter(e => e.watched_on.startsWith(year)).length, 'Logs in ' + year)}
        ${tile('c4', '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.8l2.7 5.7 6.2.8-4.6 4.3 1.2 6.2L12 16.8l-5.5 3 1.2-6.2L3.1 9.3l6.2-.8z"/></svg>', avg, 'Average rating')}
      </div>
      ${by.length ? `<div class="tsplit">${by.map(([k, n]) => `<span class="t-${k}">${TICON[k]}<b>${n}</b>${TLBL[k]}</span>`).join('')}</div>` : ''}
      ${gs.length ? `<p class="sublbl">Top genres</p>${gs.map(([k, v]) => `<div class="grow"><span>${esc(k)}</span><span class="gb"><i style="width:${v / gmax * 100}%;background:${gColor(k)}"></i></span><em>${v}</em></div>`).join('')}` : ''}
      <p class="sublbl">Last 12 months${mmax ? ` <span class="muted">· busiest in ${esc(monthName(best.ym).split(' ')[0])}</span>` : ''}</p>
      <div class="months" role="img" aria-label="Logs per month">${months.map(m => `<span class="${m.n && m.n === mmax ? 'top' : ''}" style="height:${m.n ? Math.max(6, m.n / mmax * 100) : 0}%" title="${m.n} in ${esc(monthName(m.ym))}"></span>`).join('')}</div>
      <div class="mlbl" aria-hidden="true">${months.map(m => `<span>${m.l}</span>`).join('')}</div>
      <p class="hnote">Hours are estimated from the full runtime of everything you logged.</p></div>
    </section>`;
  }

  // ---------- diary with search + filters ----------
  function diaryHtml() {
    const D = S.diary.filter(ofType(S.type));
    if (!D.length) return S.type === 'all' ? empty('No entries yet', 'Tap the blue + to log something you watched.') : empty(`No ${noun(S.type, 2)} logged yet`, `Tap the blue + to log ${S.type === 'tv' ? 'a show' : S.type === 'movie' ? 'a movie' : 'an anime'} you watched.`);
    const years = [...new Set(D.map(e => e.watched_on.slice(0, 4)))].sort().reverse();
    const genres = [...new Set(D.flatMap(e => e.show.genres || []))].sort();
    const f = S.df;
    const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`;
    return `<div class="dctl">
        <div class="sbox" style="margin:0">${ICON.search}<input id="dq" type="search" placeholder="Search your diary" autocomplete="off" aria-label="Search your diary" value="${esc(f.q)}"></div>
        <div class="sels pills">
          <label class="sel"><span class="sr">Year</span><select id="dy">${opt('all', 'All years', f.year)}${years.map(y => opt(y, y, f.year)).join('')}</select></label>
          <label class="sel"><span class="sr">Rating</span><select id="dr">${[['all', 'Any rating'], ['5', '5★ only'], ['4', '4★ and up'], ['3', '3★ and up'], ['low', 'Under 3★'], ['none', 'Unrated']].map(([v, l]) => opt(v, l, f.rating)).join('')}</select></label>
          <label class="sel"><span class="sr">Genre</span><select id="dg">${opt('all', 'All genres', f.genre)}${genres.map(g => opt(g, g, f.genre)).join('')}</select></label>
        </div>
      </div><div id="dlist">${diaryList()}</div>`;
  }
  function diaryList() {
    const f = S.df, q = f.q.trim().toLowerCase();
    const list = S.diary.filter(e => {
      const r = e.rating ? Number(e.rating) : 0;
      if (!ofType(S.type)(e)) return false;
      if (q && !e.show.name.toLowerCase().includes(q) && !(e.review || '').toLowerCase().includes(q)) return false;
      if (f.year !== 'all' && !e.watched_on.startsWith(f.year)) return false;
      if (f.genre !== 'all' && !(e.show.genres || []).includes(f.genre)) return false;
      if (f.rating === '5' && r < 5) return false;
      if (f.rating === '4' && r < 4) return false;
      if (f.rating === '3' && r < 3) return false;
      if (f.rating === 'low' && !(r && r < 3)) return false;
      if (f.rating === 'none' && r) return false;
      return true;
    });
    const filtered = q || f.year !== 'all' || f.rating !== 'all' || f.genre !== 'all';
    if (!list.length) return `<div class="msg">No entries match. <button class="linkbtn" id="dclear">Clear filters</button></div>`;
    let out = filtered ? `<p class="dcount">${list.length} entr${list.length === 1 ? 'y' : 'ies'} match · <button class="linkbtn" id="dclear">Clear filters</button></p>` : '';
    const groups = [];
    for (const e of list) { const ym = e.watched_on.slice(0, 7); if (!groups.length || groups[groups.length - 1].ym !== ym) groups.push({ ym, es: [] }); groups[groups.length - 1].es.push(e); }
    for (const g of groups) {
      const [m, y] = monthName(g.ym).split(' ');
      out += `<section class="mgroup"><div class="mhead"><b>${esc(m)}</b><span>${esc(y)}</span><em>${g.es.length} ${g.es.length === 1 ? 'entry' : 'entries'}</em></div><div class="mlist">${g.es.map(drow).join('')}</div></section>`;
    }
    return out + '<div style="height:24px"></div>';
  }
  function updDiaryList() { const d = $('#dlist'); if (d) d.innerHTML = diaryList(); }

  // ---------- watchlist + favorites shelves (sort, genre chips, genre sections) ----------
  function shelfView(kind, items) {
    const genres = [...new Set(items.flatMap(w => w.show.genres || []))].sort();
    const sortK = S.sort[kind], gen = genres.includes(S.gen[kind]) ? S.gen[kind] : 'All', vm = S.vm[kind];
    const sorts = [['recent', 'Recent'], ['rating', 'Top rated'], ['genre', 'By genre']];
    const seg = `<div class="sortbar" role="group" aria-label="Sort">${sorts.map(([k, l]) => `<button data-sort="${kind}:${k}" aria-pressed="${sortK === k}">${l}</button>`).join('')}</div>`;
    const vt = sortK === 'genre' ? '' : `<div class="vtog" role="group" aria-label="View"><button data-vm="${kind}:shelf" aria-pressed="${vm === 'shelf'}" aria-label="Shelf view">${ICON.flow}</button><button data-vm="${kind}:grid" aria-pressed="${vm === 'grid'}" aria-label="Grid view">${ICON.grid}</button></div>`;
    const head = `<div class="wtop">${seg}${vt}</div>`;
    if (sortK === 'genre') {
      // one tidy sideways row per genre; a title sits under its main (first) genre
      const groups = new Map();
      for (const w of items) { const g = (w.show.genres || [])[0] || 'Other'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(w); }
      const rows = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      return `<div class="wctl">${head}<p class="count">${items.length} ${noun(S.type, items.length)} in ${rows.length} genre${rows.length === 1 ? '' : 's'}</p></div>
        ${rows.map(([g, ws]) => `<section class="sec gsec" style="--g:${gColor(g)}"><h2 class="gh"><i></i>${esc(g)}<span class="gct">${ws.length}</span></h2>
          <div class="rowx" data-keep="${kind}-${esc(g)}">${ws.map(w => pc(w.show, pubHtml(w.show.rating))).join('')}</div></section>`).join('')}`;
    }
    let list = items.filter(w => gen === 'All' || (w.show.genres || []).includes(gen));
    if (sortK === 'rating') list = list.slice().sort((a, b) => (b.show.rating ?? -1) - (a.show.rating ?? -1));
    const chips = genres.length > 1 ? `<div class="chips" role="group" aria-label="Filter by genre">${['All', ...genres].map(g => `<button class="fchip${g !== 'All' ? ' dot' : ''}" style="--g:${gColor(g)}" data-gen="${kind}:${esc(g)}" aria-pressed="${gen === g}">${esc(g)}</button>`).join('')}</div>` : '';
    const cnt = `${list.length} ${noun(S.type, list.length)}${gen !== 'All' ? ' in ' + esc(gen) : ''}`;
    const wbar = `<div class="wbar"><div><b>${list.length} ${kind === 'watch' ? 'to watch' : 'saved'}</b><small>${gen !== 'All' ? esc(gen) + ' · ' : ''}${S.type === 'all' ? 'shows, movies and anime' : NOUNP[S.type]}</small></div>${kind === 'watch' && vm === 'shelf' && list.length > 2 ? `<button class="pickbtn" data-shuffle="${kind}"><span class="pdice">${ICON.shuffle}</span>Pick for me</button>` : ''}</div>`;
    if (vm === 'shelf' && list.length) {
      return `<div class="wctl">${head}${chips}${wbar}</div>
        <div class="flowwrap"><div class="flow" data-flow="${kind}" data-keep="flow-${kind}">${list.map((w, i) => { reg.set(w.show.key, w.show); return `<button class="fi" data-show="${esc(w.show.key)}" data-i="${i}" aria-label="${esc(w.show.name)}">${posterHtml(w.show, true)}</button>`; }).join('')}</div><div class="ledge" aria-hidden="true"></div></div>
        <div class="fcap" id="fcap-${kind}" aria-live="polite"></div>`;
    }
    return `<div class="wctl">${head}${chips}${wbar}</div>
      <div class="shelf">${list.map(w => pc(w.show, sortK === 'rating' ? pubHtml(w.show.rating) : '')).join('')}</div>`;
  }
  // cover flow: the middle poster faces you, the rest tilt away like a shelf of cases
  function fcapHtml(s) {
    const mine = entriesFor(s.key)[0];
    return `<div class="fname">${esc(s.name)}${s.year ? ` <span>${esc(s.year)}</span>` : ''}</div>
      <div class="fmeta">${typeBadge(s)}${pubHtml(s.rating)}${mine && mine.rating ? `<span class="stars" aria-label="Your rating">${starStr(Number(mine.rating))}</span>` : ''}</div>
      <div class="fbtns"><button class="btn blue" data-flog="${esc(s.key)}">${mine ? 'Log again' : 'Log it'}</button><button class="btn" data-fopen="${esc(s.key)}">Details</button></div>`;
  }
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function centerFlow(el, smooth) { const f = el.parentElement; f.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - f.clientWidth / 2, behavior: smooth && !reduceMotion() ? 'smooth' : 'auto' }); }
  function bindFlows(root) {
    root.querySelectorAll('.flow').forEach(f => {
      const kind = f.dataset.flow, items = [...f.children];
      if (!items.length) return;
      const reduce = reduceMotion();
      let raf = 0, cur = -1;
      const paint = () => {
        raf = 0;
        const c = f.scrollLeft + f.clientWidth / 2;
        let best = 0, bd = 1e9;
        items.forEach((el, i) => {
          const d = (el.offsetLeft + el.offsetWidth / 2 - c) / (el.offsetWidth * .72), ad = Math.abs(d), cd = Math.max(-1, Math.min(1, d));
          if (ad < bd) { bd = ad; best = i; }
          el.style.transform = reduce ? '' : `perspective(900px) translateX(${(-cd * 14).toFixed(1)}px) translateZ(${(-Math.min(ad, 3) * 70).toFixed(1)}px) rotateY(${(-cd * 42).toFixed(1)}deg)`;
          el.style.zIndex = String(100 - Math.round(ad * 10));
          el.style.opacity = String(Math.max(.25, 1 - Math.max(0, ad - 1.6) * .4).toFixed(2));
        });
        if (best !== cur) {
          cur = best; S.flowI[kind] = best;
          items.forEach((el, i) => el.classList.toggle('cur', i === best));
          const cap = document.getElementById('fcap-' + kind), s = reg.get(items[best].dataset.show);
          if (cap && s) { cap.innerHTML = fcapHtml(s); if (!rolling) cap.classList.remove('tonight'); }
        }
      };
      f.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(paint); }, { passive: true });
      f.addEventListener('keydown', e => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
        const n = items[Math.max(0, Math.min(items.length - 1, cur + d))]; e.preventDefault(); centerFlow(n, true); n.focus({ preventScroll: true });
      });
      const i0 = Math.min(S.flowI[kind] || 0, items.length - 1);
      f.scrollLeft = items[i0].offsetLeft + items[i0].offsetWidth / 2 - f.clientWidth / 2;
      paint();
    });
  }
  let rolling = false;
  async function pickForMe(btn) {
    const f = $(`.flow[data-flow="${btn.dataset.shuffle}"]`); if (!f || rolling) return;
    const items = [...f.children], n = items.length, cur = Math.max(0, items.findIndex(x => x.classList.contains('cur')));
    let target = Math.floor(Math.random() * n); if (n > 1 && target === cur) target = (target + 1 + Math.floor(Math.random() * (n - 1))) % n;
    rolling = true; btn.classList.add('rolling'); f.classList.add('rolling');
    items.forEach(x => x.classList.remove('picked'));
    const cap = document.getElementById('fcap-' + btn.dataset.shuffle); if (cap) cap.classList.remove('tonight');
    if (!reduceMotion()) {
      // spin through the shelf, slowing down like a slot machine, and land on the pick
      const steps = Math.max(12, Math.min(22, n * 2)); let idx = cur;
      for (let k = 0; k < steps; k++) {
        const left = steps - k - 1;
        idx = left === 0 ? target : (idx + 1) % n;
        if (left > 0 && left < 3 && idx === target) idx = (idx + 1) % n;
        centerFlow(items[idx], false);
        await sleep(45 + Math.pow(k / steps, 3) * 320);
      }
    }
    centerFlow(items[target], false);
    await sleep(60);
    f.classList.remove('rolling'); btn.classList.remove('rolling'); rolling = false;
    items[target].classList.add('picked');
    if (cap) { cap.classList.add('tonight'); if (!cap.querySelector('.tbadge')) cap.insertAdjacentHTML('afterbegin', `<div class="tbadge">${ICON.crown}Tonight's pick</div>`); }
    try { navigator.vibrate && navigator.vibrate([12, 40, 18]); } catch (e) {}
  }
  function watchHtml() {
    const W = S.watch.filter(ofType(S.type));
    if (!W.length) return empty(S.type === 'all' ? 'Nothing saved yet' : `No ${noun(S.type, 2)} saved yet`, 'Add things you want to watch from search or any page.');
    return shelfView('watch', W, 'added_at');
  }
  function favHtml() {
    const F = S.favs.filter(ofType(S.type));
    if (!F.length) return empty(S.type === 'all' ? 'No favorites yet' : `No ${noun(S.type, 2)} in favorites yet`, 'Tap the heart on any page to save it here.');
    const sortK = ['recent', 'rating', 'az'].includes(S.sort.favs) ? S.sort.favs : 'recent';
    let list = F.slice();
    if (sortK === 'rating') list.sort((a, b) => myRating(b.show_key) - myRating(a.show_key) || (b.show.rating ?? 0) - (a.show.rating ?? 0));
    if (sortK === 'az') list.sort((a, b) => a.show.name.localeCompare(b.show.name));
    // spotlight: your highest rated favorite, newest breaks ties
    const star = F.slice().sort((a, b) => myRating(b.show_key) - myRating(a.show_key))[0];
    const s = star.show; reg.set(s.key, s);
    const mine = entriesFor(s.key).find(e => e.review) || entriesFor(s.key)[0];
    const bg = safeImg(s.posterLg || s.poster);
    const by = ['tv', 'movie', 'anime'].map(t => [t, F.filter(x => typeOf(x.show) === t).length]).filter(x => x[1]);
    const since = star.created_at ? new Date(star.created_at).toLocaleString('en-US', { month: 'short', year: 'numeric' }) : '';
    return `<div class="favhero">
        <div class="fhtop"><span class="fheart">${ICON.heart}</span><div><h2>Your favorites</h2><p>${F.length} ${F.length === 1 ? 'title' : 'titles'} you love${by.length > 1 ? ' · ' + by.map(([t, n]) => `${n} ${TLBL[t]}`).join(' · ') : ''}</p></div></div>
        <div class="spot" data-show="${esc(s.key)}" role="button" tabindex="0">
          ${bg ? `<img class="spbg" src="${esc(bg)}" alt="">` : ''}<div class="spshade"></div>
          ${posterHtml(s, true)}
          <div class="spinfo"><span class="sptag">${ICON.crown}Spotlight</span><b>${esc(s.name)}</b>
            <small>${typeBadge(s)}${esc(s.year || '')}</small>
            ${myRating(s.key) ? `<span class="stars">${starStr(myRating(s.key))}</span>` : ''}
            ${mine && mine.review ? `<q>${esc(mine.review.slice(0, 90))}${mine.review.length > 90 ? '…' : ''}</q>` : since ? `<em>Favorite since ${esc(since)}</em>` : ''}</div>
        </div>
      </div>
      <div class="fsort" role="group" aria-label="Sort">${[['recent', 'Recent'], ['rating', 'Your rating'], ['az', 'A to Z']].map(([k, l]) => `<button data-sort="favs:${k}" aria-pressed="${sortK === k}">${l}</button>`).join('')}</div>
      <div class="fwall">${list.map((x, i) => { const sh = x.show; reg.set(sh.key, sh); const r = myRating(sh.key); return `<button class="fcard press" data-show="${esc(sh.key)}" aria-label="${esc(sh.name)}" style="--d:${Math.min(i, 12) * 30}ms">${posterHtml(sh)}<span class="fhb">${ICON.heart}</span><span class="fnm">${esc(sh.name)}</span>${r ? `<span class="stars">${starStr(r)}</span>` : `<span class="fno">${typeBadge(sh)}</span>`}</button>`; }).join('')}</div><div style="height:16px"></div>`;
  }

  // ---------- rankings, tier lists, custom lists (saved on your profile) ----------
  const TIERS = ['S', 'A', 'B', 'C', 'D'];
  const TNAME = { tv: 'TV', movie: 'Movies', anime: 'Anime' };
  const rankList = t => ((((S.profile || {}).ranks) || {})[t] || []).filter(Boolean);
  const rankOf = s => { const l = rankList(typeOf(s)), i = l.findIndex(x => x.key === s.key); return i < 0 ? null : { i, n: l.length }; };
  const tierOf = t => { const x = (((S.profile || {}).tiers) || {})[t] || {}; return Object.fromEntries(TIERS.map(k => [k, (x[k] || []).filter(Boolean)])); };
  const myRating = k => { const e = S.diary.find(x => x.show_key === k && x.rating); return e ? Number(e.rating) : 0; };
  async function saveProf(patch) { try { S.profile = await api.saveProfile(S.user.id, patch); return true; } catch (e) { toast('Couldn\'t save. Try again.'); return false; } }
  const setRanks = (t, list) => saveProf({ ranks: { ...(S.profile.ranks || {}), [t]: list.filter(Boolean).map(slim) } });
  // everything you've logged or hearted of one type, newest first
  function seenOfType(t) {
    const m = new Map();
    for (const x of [...S.diary, ...S.favs]) if (x.show && !m.has(x.show_key) && typeOf(x.show) === t) m.set(x.show_key, x.show);
    return [...m.values()];
  }
  const miniImg = s => `<span class="mp">${safeImg(s.poster) ? `<img src="${esc(s.poster)}" alt="" loading="lazy">` : ''}</span>`;

  // ---------- daily matchup (head-to-head), saved on your profile ----------
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hashStr = str => { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const h2h = () => (S.profile && S.profile.h2h) || {};
  // picks two titles you've seen: an unranked one against your ranking, or two neighbours that are close
  function duelPair(t, seed) {
    const pool = seenOfType(t); if (pool.length < 2) return null;
    const keys = new Set(pool.map(x => x.key));
    const ranked = rankList(t).filter(x => keys.has(x.key)), un = pool.filter(x => !ranked.some(r => r.key === x.key));
    if (un.length && ranked.length) return [un[seed % un.length], ranked[(seed >> 3) % ranked.length]];
    if (un.length >= 2) { const i = seed % un.length; return [un[i], un[(i + 1 + (seed >> 5) % (un.length - 1)) % un.length]]; }
    const i = seed % (ranked.length - 1); return [ranked[i + 1], ranked[i]];
  }
  function dailyDuel() {
    const today = dayKey(), st = h2h();
    if (st.day === today && st.pair) return { t: st.type, pair: st.pair, pick: st.pick };
    const order = S.type === 'all' ? ['tv', 'movie', 'anime'] : [S.type];
    const seed = hashStr(today + (S.user ? S.user.id : ''));
    for (let k = 0; k < order.length; k++) {
      const t = order[(seed + k) % order.length], pair = duelPair(t, seed);
      if (pair) return { t, pair: pair.map(slim), pick: null, fresh: true };
    }
    return null;
  }
  async function applyDuel(t, win, lose, extra) {
    let l = rankList(t);
    const wi = l.findIndex(x => x.key === win.key), li = l.findIndex(x => x.key === lose.key);
    if (wi < 0 && li < 0) l = [...l, win, lose];
    else if (wi < 0) l.splice(li, 0, win);
    else if (li < 0) l.splice(wi + 1, 0, lose);
    else if (wi > li) { l.splice(wi, 1); l.splice(li, 0, win); }
    return { ranks: { ...(S.profile.ranks || {}), [t]: l.map(slim) }, pos: l.findIndex(x => x.key === win.key) + 1, n: l.length, ...(extra || {}) };
  }
  function duelCard(d, extraRound) {
    const st = h2h(), streak = st.streak || 0, fights = st.played || 0;
    const winner = d.pick ? d.pair.find(x => x.key === d.pick) : null, rk = winner ? rankOf(winner) : null;
    const fighter = (s, i) => {
      reg.set(s.key, s);
      const won = d.pick === s.key, lost = d.pick && !won, corner = i ? 'blue' : 'red';
      return `<button class="fighter ${corner}${won ? ' won' : ''}${lost ? ' ko' : ''}" data-duel="${i}" ${d.pick ? 'disabled' : ''} aria-label="${esc((i ? 'Blue' : 'Red') + ' corner: ' + s.name)}">
        <span class="corner">${i ? 'Blue' : 'Red'} corner</span>
        <span class="fpost">${posterHtml(s, true)}${won ? `<span class="belt">${ICON.crown}Winner</span>` : ''}${lost ? '<span class="kostamp">K.O.</span>' : ''}</span>
        <b>${esc(s.name)}</b></button>`;
    };
    const tape = (label, f) => `<div class="trw"><span>${f(d.pair[0])}</span><em>${label}</em><span>${f(d.pair[1])}</span></div>`;
    const rkTxt = s => { const r = rankOf(s); return r ? '#' + (r.i + 1) : 'New'; };
    const rtTxt = s => { const r = myRating(s.key); return r ? '★ ' + r : '–'; };
    return `<div class="ring t-${d.t}${d.pick ? ' done' : ''}">
      <div class="ropes" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="rtop"><span class="bout">${extraRound ? 'Bonus bout' : 'Main event'} · ${TLBL[d.t]}</span><span class="rec">${streak ? `${ICON.flame}${streak}-day streak` : fights ? `${fights} fights` : 'First fight'}</span></div>
      <p class="dq">${d.pick ? `${esc(winner.name)} wins` : 'Who takes it?'}</p>
      <div class="bout2">${fighter(d.pair[0], 0)}<span class="vsb2" aria-hidden="true"><b>VS</b></span>${fighter(d.pair[1], 1)}</div>
      <div class="tape" aria-label="Tale of the tape">${tape('Your score', rtTxt)}${tape('Rank', rkTxt)}${tape('Year', x => esc(x.year || '–'))}</div>
      ${d.pick ? `<p class="dres">Now <b>#${rk ? rk.i + 1 : '?'}</b> of your ${rk ? rk.n : ''} ${noun(d.t, 2)}.</p>
        <div class="dbtns"><button class="btn sm red" id="duelMore">${ICON.glove}Another bout</button><button class="btn sm" data-ranked="${d.t}">See ranking</button></div>`
        : `<p class="dhint">Tap the winner. It climbs your ranking. New fight every day.</p>`}
    </div>`;
  }
  // community showdown: two popular titles. Votes are saved now and tallied once multiplayer is live.
  function commPair() {
    const today = dayKey(), seed = hashStr('c' + today);
    const lists = [['tv', S.popular || []], ['movie', (S.mv && S.mv.week) || []], ['anime', (S.an && S.an.trend) || []]].filter(x => x[1].length >= 4);
    if (!lists.length) return null;
    const [t, l] = lists[seed % lists.length], i = seed % Math.min(8, l.length - 1);
    return { t, pair: [l[i], l[i + 1]] };
  }
  function commCard() {
    const c = commPair(); if (!c) return '';
    const vote = (h2h().comm || {}), picked = vote.day === dayKey() ? vote.pick : null;
    return `<div class="crowd">
      <div class="crh"><span class="bout">${ICON.users}Crowd bout · ${TLBL[c.t]}</span><span class="soon">Multiplayer soon</span></div>
      <div class="cvs">${c.pair.map((s, i) => { reg.set(s.key, s); return `<button class="cpick ${i ? 'blue' : 'red'}${picked === s.key ? ' won' : ''}${picked && picked !== s.key ? ' lost' : ''}" data-comm="${i}" ${picked ? 'disabled' : ''}>${posterHtml(s)}<b>${esc(s.name)}</b></button>`; }).join('<span class="vsmini" aria-hidden="true">VS</span>')}</div>
      <p class="dhint">${picked ? 'Vote saved. Everyone\'s results show up here once ScreenVault opens to the community.' : 'Two of this week\'s most popular. Cast your vote.'}</p>
    </div>`;
  }
  const shd = (title, sub, action = '') => `<header class="lhd"><div><h2>${title}</h2><p>${sub}</p></div>${action}</header>`;
  const hueOf = str => hashStr(String(str)) % 360;

  // ---------- saved tier lists ----------
  function tierLists() {
    const p = S.profile || {};
    if (Array.isArray(p.tier_lists)) return p.tier_lists;
    const old = p.tiers || {};
    return ['tv', 'movie', 'anime'].filter(t => old[t] && TIERS.some(k => (old[t][k] || []).length)).map(t => ({ id: 'tl-' + t, name: `My ${TLBL[t] === 'TV' ? 'TV' : TLBL[t].toLowerCase()} tiers`, type: t, tiers: old[t], extra: [], created: new Date().toISOString() }));
  }
  const saveTierLists = lists => saveProf({ tier_lists: lists });
  const tlCount = l => TIERS.reduce((a, k) => a + ((l.tiers || {})[k] || []).filter(Boolean).length, 0);
  function tierCard(l) {
    const tl = l.tiers || {};
    return `<button class="board press" data-tiers="${esc(l.id)}">
      <div class="bhead"><b>${esc(l.name)}</b><span class="tb t-${l.type === 'mix' ? 'all' : l.type}">${l.type === 'mix' ? 'Mix' : TLBL[l.type]}</span></div>
      <div class="brows">${TIERS.map(k => { const it = (tl[k] || []).filter(Boolean); return `<div class="brow"><span class="bl t${k}">${k}</span><span class="bitems">${it.slice(0, 6).map(miniImg).join('')}${it.length > 6 ? `<em>+${it.length - 6}</em>` : ''}</span></div>`; }).join('')}</div>
      <small class="bfoot">${tlCount(l)} placed</small></button>`;
  }

  function listsHtml() {
    const types = S.type === 'all' ? ['tv', 'movie', 'anime'] : [S.type];
    const d = S.duelExtra || dailyDuel();
    const duel = d ? duelCard(d, !!S.duelExtra) : `<div class="ring empty"><div class="ropes" aria-hidden="true"><i></i><i></i><i></i></div><p class="dq">No fight yet</p><p class="dhint">Log at least two ${S.type === 'all' ? 'titles of the same type' : noun(S.type, 2)} and the first bout gets booked.</p></div>`;
    const ladders = types.map(t => {
      const l = rankList(t), pool = seenOfType(t), un = pool.filter(s => !l.some(x => x.key === s.key));
      return `<div class="ladder t-${t}">
        <div class="lh"><span class="lt">${TICON[t]}${TNAME[t]}</span><span class="ln">${l.length ? `${l.length} ranked` : 'Empty'}</span>${l.length ? `<button class="linkbtn" data-ranked="${t}">Full ranking</button>` : ''}</div>
        ${l.length ? `<div class="lrow" data-keep="lad-${t}">${l.slice(0, 10).map((s, i) => { reg.set(s.key, s); return `<button class="lpos${i < 3 ? ' m' + (i + 1) : ''} press" data-show="${esc(s.key)}" aria-label="${esc('#' + (i + 1) + ' ' + s.name)}"><span class="lnum">${i + 1}</span>${posterHtml(s)}</button>`; }).join('')}</div>`
          : `<p class="lempty">${pool.length ? 'Win bouts or rank a few to start your ladder.' : `Log some ${noun(t, 2)} first.`}</p>`}
        ${un.length ? `<button class="rmore" data-rankmore="${t}">${ICON.vs}<span>Rank ${un.length} more</span></button>` : ''}
      </div>`;
    }).join('');
    const tls = tierLists();
    const lists = (S.profile && S.profile.lists) || [];
    const coll = l => { const it = l.items.filter(Boolean); const h = hueOf(l.id + l.name);
      return `<button class="coll press" data-list="${esc(l.id)}" style="--h:${h}">
        <span class="fan">${[2, 1, 0].map(i => it[i] ? `<span class="fp f${i}">${miniImg(it[i])}</span>` : `<span class="fp f${i} e"></span>`).join('')}</span>
        <span class="cinfo"><b>${esc(l.name)}</b><small>${it.length} ${it.length === 1 ? 'title' : 'titles'}${l.ranked ? ' · ranked' : ''}</small></span></button>`; };
    return `<section class="lsec fight">${shd('Fight night', 'One bout a day. The winner climbs your rankings.')}${duel}${commCard()}</section>
      <section class="lsec">${shd('Ladders', 'Your rankings, built from every pick')}${ladders}</section>
      <section class="lsec">${shd('Tier boards', 'S to D, saved so you can come back', `<button class="addbtn" id="newTier" aria-label="New tier board">${ICON.plus}</button>`)}
        <div class="tgal">${tls.map(tierCard).join('')}<button class="board add press" id="newTier2"><span class="plus">${ICON.plus}</span><b>New tier board</b><small>TV, movies, anime or a mix</small></button></div></section>
      <section class="lsec">${shd('Collections', 'Comfort shows, best openings, anything', `<button class="addbtn" id="newList" aria-label="New collection">${ICON.plus}</button>`)}
        <div class="colls">${lists.map(coll).join('')}<button class="coll add press" id="newList2"><span class="fan"><span class="fp f0 e">${ICON.plus}</span></span><span class="cinfo"><b>New collection</b><small>Mix shows, movies and anime</small></span></button></div></section><div style="height:18px"></div>`;
  }
  async function pickDuel(i) {
    const d = S.duelExtra || dailyDuel(); if (!d || d.pick) return;
    const win = d.pair[i], lose = d.pair[1 - i];
    const fs = document.querySelectorAll('.ring .fighter'); if (fs[i]) { fs[i].classList.add('won'); if (fs[1 - i]) fs[1 - i].classList.add('ko'); fs.forEach(f => f.disabled = true); }
    let extra = {};
    if (!S.duelExtra) {
      const st = h2h(), yest = dayKey(new Date(Date.now() - 864e5));
      const streak = st.last === yest ? (st.streak || 0) + 1 : st.last === dayKey() ? (st.streak || 1) : 1;
      extra = { h2h: { ...st, day: dayKey(), type: d.t, pair: d.pair.map(slim), pick: win.key, last: dayKey(), streak, played: (st.played || 0) + 1 } };
    }
    const patch = await applyDuel(d.t, win, lose, extra);
    const { pos, n } = patch; delete patch.pos; delete patch.n;
    if (await saveProf(patch)) {
      if (S.duelExtra) S.duelExtra = { ...S.duelExtra, pick: win.key };
      setTimeout(() => { const y = $('#main').scrollTop; renderMain(); $('#main').scrollTop = y; toast(`${win.name} is #${pos} of ${n}`); }, reduceMotion() ? 0 : 900);
    }
  }
  function bonusDuel() {
    const order = S.type === 'all' ? ['tv', 'movie', 'anime'] : [S.type];
    const seed = Math.floor(Math.random() * 1e9);
    for (let k = 0; k < order.length; k++) {
      const t = order[(seed + k) % order.length], pair = duelPair(t, seed);
      if (pair) { S.duelExtra = { t, pair: pair.map(slim), pick: null }; const y = $('#main').scrollTop; renderMain(); $('#main').scrollTop = y; return; }
    }
    toast('Log a few more to play bonus rounds');
  }
  async function voteComm(i) {
    const c = commPair(); if (!c) return;
    if (await saveProf({ h2h: { ...h2h(), comm: { day: dayKey(), pick: c.pair[i].key, type: c.t } } })) { const y = $('#main').scrollTop; renderMain(); $('#main').scrollTop = y; toast('Vote saved'); }
  }

  // drag to reorder or move between rows. Handles drag right away; posters need a short hold on touch so the page still scrolls.
  function dragSort(root, o) {
    let st = null, suppress = false;
    const begin = () => {
      if (!st || st.active) return;
      const r = st.el.getBoundingClientRect(), g = st.el.cloneNode(true);
      g.classList.add('dghost'); g.removeAttribute('data-k');
      Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      document.body.appendChild(g);
      st.g = g; st.active = true; st.el.classList.add('dsrc'); root.classList.add('dragging');
      try { navigator.vibrate && navigator.vibrate(10); } catch (e) {}
    };
    const cancel = () => { if (st) clearTimeout(st.timer); st = null; };
    root.addEventListener('pointerdown', e => {
      if (e.button > 0 || st) return;
      const h = e.target.closest(o.handle || o.item); if (!h || !root.contains(h)) return;
      const el = h.closest(o.item); if (!el) return;
      st = { el, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, active: false, moved: false, touch: e.pointerType !== 'mouse' };
      if (o.handle) { e.preventDefault(); begin(); }
      else if (st.touch) st.timer = setTimeout(begin, 230);
    });
    const move = e => {
      if (!st) return;
      st.x = e.clientX; st.y = e.clientY;
      const dist = Math.hypot(st.x - st.x0, st.y - st.y0);
      if (!st.active) { if (st.touch) { if (dist > 8) cancel(); return; } if (dist > 5) begin(); else return; }
      if (dist > 3) st.moved = true;
      st.g.style.transform = `translate(${st.x - st.x0}px,${st.y - st.y0}px) scale(1.05)`;
      const under = document.elementFromPoint(st.x, st.y);
      const z = under && under.closest(o.zone), over = under && under.closest(o.item);
      root.querySelectorAll('.dover').forEach(x => { if (x !== z) x.classList.remove('dover'); });
      if (z && root.contains(z)) {
        z.classList.add('dover');
        if (over && over !== st.el && z.contains(over)) {
          const r = over.getBoundingClientRect();
          const after = o.axis === 'y' ? st.y > r.top + r.height / 2 : st.x > r.left + r.width / 2;
          const ref = after ? over.nextElementSibling : over;
          if (ref !== st.el) z.insertBefore(st.el, ref);
        } else if (!over && st.el.parentNode !== z) z.appendChild(st.el);
      }
      const sc = root.closest('.panel');
      if (sc) { const pr = sc.getBoundingClientRect(); if (st.y < pr.top + 70) sc.scrollTop -= 12; else if (st.y > pr.bottom - 70) sc.scrollTop += 12; }
    };
    const up = () => {
      if (!st) return; clearTimeout(st.timer);
      const s = st; st = null;
      if (!s.active) return;
      suppress = true; setTimeout(() => { suppress = false; }, 60);
      s.g.remove(); s.el.classList.remove('dsrc'); root.classList.remove('dragging');
      root.querySelectorAll('.dover').forEach(x => x.classList.remove('dover'));
      if (s.moved) o.onDrop(s.el);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    root.addEventListener('touchmove', e => { if (st && st.active) e.preventDefault(); }, { passive: false });
    root.addEventListener('click', e => { if (suppress) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    root.addEventListener('contextmenu', e => { if (e.target.closest(o.item)) e.preventDefault(); });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }

  // head-to-head: binary search, so about 5 picks place something among 30
  function openCompare(first, queue = [], after) {
    const L = openLayer('Rank it', { card: true });
    let show, t, list, lo, hi, mid, steps, est, busy = false;
    const start = s => {
      show = s; t = typeOf(s);
      list = rankList(t).filter(x => x.key !== s.key);
      lo = 0; hi = list.length; steps = 0; est = Math.max(1, Math.ceil(Math.log2(list.length + 1)));
      if (!list.length) { finish(0); return; }
      step();
    };
    const card = (s, k) => `<button class="cmpc" data-cmp="${k}">${posterHtml(s, true)}<b>${esc(s.name)}</b><span class="stars">${starStr(myRating(s.key)) || '&nbsp;'}</span></button>`;
    const step = () => {
      mid = (lo + hi) >> 1;
      L.body.innerHTML = `<p class="cmpq">Which did you like more?</p>
        <div class="cmp">${card(show, 'new')}<span class="vsb" aria-hidden="true">VS</span>${card(list[mid], 'old')}</div>
        <div class="cmpbar" aria-hidden="true"><i style="width:${Math.round(Math.min(1, steps / est) * 100)}%"></i></div>
        <p class="hnote cmpn">Pick ${steps + 1} of about ${est}${queue.length ? ` · ${queue.length} more to rank after this` : ''}</p>
        <div class="frow"><button class="btn" id="tie">Too close to call</button><button class="btn" id="skip">${queue.length ? 'Skip this one' : 'Not now'}</button></div>`;
    };
    const next = () => { if (queue.length && L.el.isConnected) start(queue.shift()); else { L.close(); refreshAll(); if (after) after(); } };
    const finish = async pos => {
      const nl = [...list]; nl.splice(pos, 0, show);
      if (await setRanks(t, nl)) toast(`${show.name} is #${pos + 1} of your ${nl.length} ${noun(t, nl.length)}`);
      next();
    };
    L.body.addEventListener('click', e => {
      const p = e.target.closest('[data-cmp]');
      if (p) {
        if (busy) return; busy = true; p.classList.add('win');
        setTimeout(() => { busy = false; steps++; if (p.dataset.cmp === 'new') hi = mid; else lo = mid + 1; if (lo >= hi) finish(lo); else step(); }, reduceMotion() ? 0 : 220);
        return;
      }
      if (e.target.closest('#tie')) return finish(mid + 1);
      if (e.target.closest('#skip')) next();
    });
    start(first);
    return L;
  }
  function rankMore(t) {
    const l = rankList(t);
    const un = seenOfType(t).filter(s => !l.some(x => x.key === s.key)).sort((a, b) => myRating(b.key) - myRating(a.key));
    if (!un.length) return toast('Everything is ranked');
    openCompare(un[0], un.slice(1));
  }
  function rowHtmlR(s, i, extra) {
    reg.set(s.key, s);
    const r = myRating(s.key);
    return `<div class="rrow" data-k="${esc(s.key)}">${i != null ? `<span class="rn${i < 3 ? ' top' : ''}">${i + 1}</span>` : ''}<button class="rbody" data-open="${esc(s.key)}">${posterHtml(s)}<span class="rt"><b>${esc(s.name)}</b><small>${S.type === 'all' || extra === 'mixed' ? typeBadge(s) : ''}${esc(s.year || '')}${r ? ` <span class="stars">${starStr(r)}</span>` : ''}</small></span></button>${extra && extra !== 'mixed' ? extra(s) : ''}</div>`;
  }
  function openRanked(t) {
    const L = openLayer(`Your ${{ tv: 'TV', movie: 'movie', anime: 'anime' }[t]} ranking`);
    const draw = () => {
      const l = rankList(t);
      L.body.innerHTML = !l.length ? `<p class="msg">Nothing ranked yet.</p>` : `<p class="hnote" style="margin:0 0 10px">Drag the dots to move something. Tap ${ICON.vs.replace('width="22" height="22"', 'width="15" height="15" style="display:inline;vertical-align:-2px"')} to rank it again.</p>
        <div class="rlist" data-noswipe data-zone="r">${l.map((s, i) => rowHtmlR(s, i, x => `<button class="rx" data-rerank="${esc(x.key)}" aria-label="Rank ${esc(x.name)} again">${ICON.vs}</button><button class="rx" data-unrank="${esc(x.key)}" aria-label="Remove ${esc(x.name)} from ranking">${ICON.x}</button><span class="hd" aria-hidden="true">${ICON.handle}</span>`)).join('')}</div>
        ${seenOfType(t).some(s => !l.some(x => x.key === s.key)) ? `<div class="frow"><button class="btn blue" id="rmore">${ICON.vs}Rank more</button></div>` : ''}`;
    };
    L.redraw = draw; draw();
    L.onclose = dragSort(L.body, { item: '.rrow', handle: '.hd', zone: '[data-zone]', axis: 'y', onDrop: async () => {
      const by = new Map(rankList(t).map(s => [s.key, s]));
      await setRanks(t, [...L.body.querySelectorAll('.rrow')].map(r => by.get(r.dataset.k)));
      draw(); renderMain();
    } });
    L.body.addEventListener('click', async e => {
      const o = e.target.closest('[data-open]'); if (o) { const s = reg.get(o.dataset.open); if (s) openShow(s, o); return; }
      const rr = e.target.closest('[data-rerank]'); if (rr) { const s = reg.get(rr.dataset.rerank); if (s) openCompare(s, [], draw); return; }
      const un = e.target.closest('[data-unrank]');
      if (un) {
        const old = rankList(t), s = reg.get(un.dataset.unrank);
        if (await setRanks(t, old.filter(x => x.key !== un.dataset.unrank))) { draw(); renderMain(); toast(`Removed ${s ? s.name : ''}`, async () => { await setRanks(t, old); draw(); renderMain(); }); }
        return;
      }
      if (e.target.closest('#rmore')) rankMore(t);
    });
  }

  function openNewTier() {
    const L = openLayer('New tier board');
    let type = S.type === 'all' ? 'tv' : S.type;
    const opts = [['tv', 'TV', 'Shows you have logged'], ['movie', 'Movies', 'Films, from classics to new'], ['anime', 'Anime', 'Series and anime movies'], ['mix', 'Mix', 'Anything goes']];
    const cnt = k => k === 'mix' ? seenOfType('tv').length + seenOfType('movie').length + seenOfType('anime').length : seenOfType(k).length;
    const draw = () => {
      L.body.innerHTML = `<div class="ntb">
        <label class="ntl" for="tn">Name your board</label>
        <input id="tn" class="bigin" type="text" maxlength="50" placeholder="Best shows of 2026" autocomplete="off">
        <p class="ntl">What goes on it</p>
        <div class="tkinds">${opts.map(([k, l, d]) => `<button class="tkind k-${k}" data-tt="${k}" aria-pressed="${type === k}"><span class="tki">${TICON[k] || TICON.all}</span><b>${l}</b><small>${d}</small><em>${cnt(k)} ready to place</em></button>`).join('')}</div>
        <p class="ntl">Preview</p>
        <div class="tprev" aria-hidden="true">${TIERS.map(k => `<div class="brow"><span class="bl t${k}">${k}</span><span class="bitems"></span></div>`).join('')}</div>
        <div class="stick"><button class="btn blue wide" id="tmk">Create board</button></div></div>`;
    };
    draw();
    L.body.addEventListener('click', async e => {
      const b = e.target.closest('[data-tt]');
      if (b) { type = b.dataset.tt; L.body.querySelectorAll('[data-tt]').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
      if (e.target.closest('#tmk')) {
        const name = $('#tn', L.body).value.trim() || `My ${type === 'mix' ? 'mixed' : TLBL[type] === 'TV' ? 'TV' : TLBL[type].toLowerCase()} tiers`;
        const l = { id: 'tl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, type, tiers: { S: [], A: [], B: [], C: [], D: [] }, extra: [], created: new Date().toISOString() };
        if (await saveTierLists([l, ...tierLists()])) { renderMain(); openTierList(l.id, L); }
      }
    });
    setTimeout(() => { const i = $('#tn', L.body); if (i) i.focus({ preventScroll: true }); }, 300);
  }
  function openTierList(id, into) {
    const get = () => tierLists().find(x => x.id === id);
    let l = get(); if (!l) return;
    const L = into || openLayer(l.name);
    if (into) { const nb = L.body.cloneNode(false); L.body.replaceWith(nb); L.body = nb; nb.classList.add('swapin', 'inr'); L.panel.scrollTop = 0; }
    let sel = null, armed = false;
    const seenAll = () => l.type === 'mix' ? [...seenOfType('tv'), ...seenOfType('movie'), ...seenOfType('anime')] : seenOfType(l.type);
    const pool = () => { const placed = new Set(TIERS.flatMap(k => ((l.tiers || {})[k] || []).filter(Boolean).map(s => s.key))); const m = new Map(); for (const s of [...(l.extra || []), ...seenAll()]) if (s && !placed.has(s.key) && !m.has(s.key)) m.set(s.key, s); return [...m.values()]; };
    const item = s => { reg.set(s.key, s); return `<div class="ti${sel === s.key ? ' sel' : ''}" data-k="${esc(s.key)}" role="button" tabindex="0" aria-label="${esc(s.name)}">${posterHtml(s)}</div>`; };
    const draw = () => {
      l = get(); if (!l) { L.close(); return; }
      $('.phead h3', L.el).textContent = l.name;
      const p = pool(), placed = tlCount(l);
      L.body.innerHTML = `<input class="bigin tname" id="tnm" maxlength="50" value="${esc(l.name)}" aria-label="Board name">
        <div class="tlbar"><span class="tb t-${l.type === 'mix' ? 'all' : l.type}">${l.type === 'mix' ? 'Mixed' : TLBL[l.type]}</span><span class="count" style="padding:0">${placed} placed</span><span class="lbtns"><button class="btn sm blue" id="tadd">${ICON.plus}Add title</button></span></div>
        <p class="hnote" style="margin:0 0 12px">Hold a poster and drag it into a row, or tap a poster and then tap a letter.</p>
        <div class="tiers big" data-noswipe>${TIERS.map(k => `<div class="tierrow"><button class="tl t${k}" data-tz="${k}" aria-label="Move to ${k}">${k}</button><div class="tz" data-zone="${k}">${((l.tiers || {})[k] || []).filter(Boolean).map(item).join('')}</div></div>`).join('')}</div>
        <div class="trayh"><h4 class="ftitle">Not placed yet</h4><span class="count" style="padding:0">${p.length}</span></div>
        <div class="tz tray" data-zone="pool" data-noswipe>${p.length ? p.map(item).join('') : `<p class="note tnote">${placed ? 'Everything is placed. Drag one back here to unplace it.' : 'Tap Add title, or log a few things first.'}</p>`}</div>
        <div class="frow"><button class="btn danger" id="tdel">${armed ? 'Tap again to delete' : 'Delete board'}</button></div>`;
    };
    const persist = async () => {
      const by = new Map([...pool(), ...TIERS.flatMap(k => ((l.tiers || {})[k] || []).filter(Boolean))].map(s => [s.key, s]));
      const tiers = {}; TIERS.forEach(k => { tiers[k] = [...L.body.querySelectorAll(`[data-zone="${k}"] .ti`)].map(el => by.get(el.dataset.k)).filter(Boolean).map(slim); });
      await saveTierLists(tierLists().map(x => x.id === id ? { ...x, tiers } : x)); renderMain();
    };
    L.redraw = draw; draw();
    L.onclose = dragSort(L.body, { item: '.ti', zone: '[data-zone]', axis: 'x', onDrop: async () => { sel = null; await persist(); draw(); } });
    L.body.addEventListener('click', async e => {
      const ti = e.target.closest('.ti');
      if (ti) { sel = sel === ti.dataset.k ? null : ti.dataset.k; L.body.querySelectorAll('.ti').forEach(x => x.classList.toggle('sel', x.dataset.k === sel)); return; }
      const z = e.target.closest('[data-tz],[data-zone]');
      if (z && sel) {
        const el = L.body.querySelector(`.ti[data-k="${CSS.escape(sel)}"]`), zone = L.body.querySelector(`[data-zone="${z.dataset.tz || z.dataset.zone}"]`);
        if (el && zone) { const n = zone.querySelector('.tnote'); if (n) n.remove(); zone.appendChild(el); sel = null; await persist(); draw(); }
        return;
      }
      if (e.target.closest('#tadd')) return openFinder('Add to ' + l.name, async sh => {
        if (l.type !== 'mix' && typeOf(sh) !== l.type) return toast(`This tier list is ${TLBL[l.type]} only`);
        await saveTierLists(tierLists().map(x => x.id === id ? { ...x, extra: [slim(sh), ...(x.extra || []).filter(y => y.key !== sh.key)] } : x)); draw(); toast(`${sh.name} is ready to place`);
      }, false, l.type === 'mix' ? 'all' : l.type);

      if (e.target.closest('#tdel')) {
        if (!armed) { armed = true; return draw(); }
        const all = tierLists(), idx = all.findIndex(x => x.id === id), old = all[idx];
        if (await saveTierLists(all.filter(x => x.id !== id))) {
          L.close(); renderMain();
          toast('Board deleted', async () => { const cur = [...tierLists()]; cur.splice(idx, 0, old); await saveTierLists(cur); renderMain(); });
        }
      }
    });
    L.body.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('ti')) { e.preventDefault(); e.target.click(); } if (e.key === 'Enter' && e.target.id === 'tnm') e.target.blur(); });
    L.body.addEventListener('change', async e => {
      if (e.target.id !== 'tnm') return;
      const name = e.target.value.trim().slice(0, 50); if (!name || name === l.name) { e.target.value = l.name; return; }
      await saveTierLists(tierLists().map(x => x.id === id ? { ...x, name } : x)); $('.phead h3', L.el).textContent = name; renderMain(); toast('Renamed');
    });
  }

  // ---------- custom lists ----------
  const getList = id => ((S.profile && S.profile.lists) || []).find(l => l.id === id);
  const updList = (id, fn) => saveProf({ lists: (S.profile.lists || []).map(x => x.id === id ? fn({ ...x, items: [...x.items] }) : x) });
  function openNewList(withShow, after) {
    const L = openLayer('New list', { card: true });
    let ranked = false;
    L.body.innerHTML = `<div class="f"><label for="ln">Name</label><input id="ln" type="text" maxlength="60" placeholder="Comfort shows, Best anime openings...">
      <label for="ld">Description</label><textarea id="ld" style="min-height:84px" placeholder="Optional"></textarea>
      <div class="togs"><button class="tog" id="lr" aria-pressed="false">${ICON.lines} Numbered list</button></div>
      <p class="hnote">Numbered lists keep an order, like a top 10. Shows, movies and anime can all go in one list.</p>
      <div class="frow"><button class="btn blue" id="lmk">Create list</button></div></div>`;
    setTimeout(() => $('#ln', L.body).focus({ preventScroll: true }), 80);
    $('#lr', L.body).onclick = e => { ranked = !ranked; e.currentTarget.setAttribute('aria-pressed', ranked); };
    $('#lmk', L.body).onclick = async () => {
      const name = $('#ln', L.body).value.trim(); if (!name) { toast('Give your list a name'); return; }
      const l = { id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, desc: $('#ld', L.body).value.trim(), ranked, items: withShow ? [slim(withShow)] : [], created: new Date().toISOString() };
      if (await saveProf({ lists: [l, ...((S.profile.lists) || [])] })) {
        L.close(); renderMain(); if (after) after();
        toast(withShow ? `Added to ${name}` : 'List created');
        if (!withShow) setTimeout(() => openList(l.id), 240);
      }
    };
  }
  function openAddToList(show, after) {
    const L = openLayer('Add to a list', { card: true });
    const draw = () => {
      const lists = S.profile.lists || [];
      L.body.innerHTML = `${lists.length ? `<div class="atl">${lists.map(l => { const on = l.items.some(x => x && x.key === show.key); return `<button class="atlrow" data-tl="${esc(l.id)}" aria-pressed="${on}"><span class="ck">${on ? ICON.check : ''}</span><span class="rt"><b>${esc(l.name)}</b><small>${l.items.length} ${l.items.length === 1 ? 'title' : 'titles'}</small></span></button>`; }).join('')}</div>` : `<p class="note">No lists yet.</p>`}
        <div class="frow"><button class="btn blue" id="nl">${ICON.plus}New list with this</button></div>`;
    };
    draw();
    L.body.addEventListener('click', async e => {
      const r = e.target.closest('[data-tl]');
      if (r) {
        const l = getList(r.dataset.tl), on = l.items.some(x => x && x.key === show.key);
        if (await updList(l.id, x => { x.items = on ? x.items.filter(i => i && i.key !== show.key) : [...x.items, slim(show)]; return x; })) { draw(); renderMain(); toast(on ? `Removed from ${l.name}` : `Added to ${l.name}`); if (after) after(); }
        return;
      }
      if (e.target.closest('#nl')) { L.close(); setTimeout(() => openNewList(show, after), 200); }
    });
  }
  function openList(id) {
    let l = getList(id); if (!l) return;
    const L = openLayer(l.name);
    let edit = false, armed = false;
    const draw = () => {
      l = getList(id); if (!l) { L.close(); return; }
      $('.phead h3', L.el).textContent = l.name;
      const items = l.items.filter(Boolean);
      let body;
      if (!items.length) body = `<p class="msg">Nothing here yet. Tap Add to put shows, movies or anime in this list.</p>`;
      else if (edit || l.ranked) body = `<div class="rlist" data-noswipe data-zone="l">${items.map((s, i) => rowHtmlR(s, l.ranked ? i : null, edit ? x => `<button class="rx" data-lrm="${esc(x.key)}" aria-label="Remove ${esc(x.name)}">${ICON.x}</button><span class="hd" aria-hidden="true">${ICON.handle}</span>` : 'mixed')).join('')}</div>`;
      else body = `<div class="shelf" style="padding:14px 0 0">${items.map(s => pc(s, typeBadge(s))).join('')}</div>`;
      L.body.innerHTML = `${l.desc ? '<p class="ldesc"></p>' : ''}<div class="lbar"><span class="count" style="padding:0">${items.length} ${items.length === 1 ? 'title' : 'titles'}${l.ranked ? ' · Numbered' : ''}</span>
          <span class="lbtns"><button class="btn sm" id="ladd">${ICON.plus}Add</button><button class="btn sm${edit ? ' blue' : ''}" id="ledit">${edit ? 'Done' : 'Edit'}</button></span></div>${body}
        ${edit ? `<div class="f"><label for="lnm">Name</label><input id="lnm" type="text" maxlength="60"><label for="lds">Description</label><textarea id="lds" style="min-height:70px"></textarea>
          <div class="togs"><button class="tog" id="lrk" aria-pressed="${!!l.ranked}">${ICON.lines} Numbered list</button></div>
          <div class="frow"><button class="btn" id="lsave">Save changes</button></div><div class="frow"><button class="btn danger" id="ldel">${armed ? 'Tap again to delete' : 'Delete list'}</button></div></div>` : ''}`;
      if (l.desc) $('.ldesc', L.body).textContent = l.desc;
      if (edit) { $('#lnm', L.body).value = l.name; $('#lds', L.body).value = l.desc || ''; }
    };
    L.redraw = draw; draw();
    L.onclose = dragSort(L.body, { item: '.rrow', handle: '.hd', zone: '[data-zone]', axis: 'y', onDrop: async () => {
      const keys = [...L.body.querySelectorAll('.rrow')].map(r => r.dataset.k);
      await updList(id, x => { const by = new Map(x.items.filter(Boolean).map(s => [s.key, s])); x.items = keys.map(k => by.get(k)).filter(Boolean); return x; });
      draw(); renderMain();
    } });
    L.body.addEventListener('click', async e => {
      const o = e.target.closest('[data-open],[data-show]'); if (o && !edit) { const s = reg.get(o.dataset.open || o.dataset.show); if (s) openShow(s, o); return; }
      if (e.target.closest('#ladd')) return openFinder('Add to ' + l.name, async sh => {
        if (getList(id).items.some(x => x && x.key === sh.key)) return toast('Already in this list');
        if (await updList(id, x => { x.items = [...x.items, slim(sh)]; return x; })) { draw(); renderMain(); toast(`Added ${sh.name}`); }
      }, true);
      if (e.target.closest('#ledit')) { edit = !edit; armed = false; return draw(); }
      const rm = e.target.closest('[data-lrm]');
      if (rm) {
        const old = getList(id).items;
        if (await updList(id, x => { x.items = x.items.filter(i => i && i.key !== rm.dataset.lrm); return x; })) { draw(); renderMain(); toast('Removed', async () => { await updList(id, x => { x.items = old; return x; }); draw(); renderMain(); }); }
        return;
      }
      if (e.target.closest('#lrk')) { const b = $('#lrk', L.body); b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); return; }
      if (e.target.closest('#lsave')) {
        const name = $('#lnm', L.body).value.trim(); if (!name) return toast('Give your list a name');
        if (await updList(id, x => { x.name = name; x.desc = $('#lds', L.body).value.trim(); x.ranked = $('#lrk', L.body).getAttribute('aria-pressed') === 'true'; return x; })) { edit = false; draw(); renderMain(); toast('List saved'); }
        return;
      }
      if (e.target.closest('#ldel')) {
        if (!armed) { armed = true; return draw(); }
        const all = S.profile.lists || [], idx = all.findIndex(x => x.id === id), old = all[idx];
        if (await saveProf({ lists: all.filter(x => x.id !== id) })) {
          L.close(); renderMain();
          toast('List deleted', async () => { const cur = [...(S.profile.lists || [])]; cur.splice(idx, 0, old); await saveProf({ lists: cur }); renderMain(); });
        }
      }
    });
  }

  // ---------- search ----------
  let sTimer = null, sCtrl = null;
  function onSearch(e) {
    S.q = e.target.value;
    clearTimeout(sTimer);
    sTimer = setTimeout(async () => {
      const q = S.q.trim();
      if (sCtrl) sCtrl.abort();
      if (q.length < 2) { S.results = null; S.searching = false; if (S.view === 'add') renderMain(); return; }
      sCtrl = new AbortController(); S.searching = true; renderMain();
      try { S.results = await searchAll(q, S.stype, sCtrl.signal); S.searching = false; }
      catch (err) { if (err.name === 'AbortError') return; S.results = []; S.searching = false; }
      if (S.view === 'add') renderMain(true);
    }, 300);
  }

  // ---------- phone back button ----------
  // While a sheet, the + menu or a non-Home tab is open, keep one extra history step so Back closes it instead of leaving the app.
  let ignorePop = 0, qmClose = null;
  function syncHist() {
    const need = layers.length > 0 || !!qmClose || S.view !== 'home';
    const trap = history.state && history.state.svTrap;
    try {
      if (need && !trap) history.pushState({ svTrap: 1 }, '');
      else if (!need && trap) { ignorePop++; history.back(); }
    } catch (e) {}
  }
  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop--; return; }
    if (qmClose) qmClose();
    else if (layers.length) layers[layers.length - 1].close();
    else if (S.view !== 'home') setView('home');
    syncHist();
  });

  // ---------- sheets ----------
  const layers = [];
  // every screen on top of the app: a full page that pushes in from the right (default),
  // or a small centered card for quick actions. No slide-up sheets.
  function openLayer(title, opt = {}) {
    const card = !!opt.card;
    const el = document.createElement('div');
    el.className = 'layer ' + (card ? 'card' : 'page');
    el.innerHTML = card
      ? `<div class="panel" role="dialog" aria-modal="true"><div class="phead"><h3></h3><button class="x" aria-label="Close">${ICON.x}</button></div><div class="body"></div></div>`
      : `<div class="panel" role="dialog" aria-modal="true"><div class="phead"><button class="x back" aria-label="Back">${ICON.back}</button><h3></h3><span class="pslot"></span></div><div class="body"></div></div>`;
    $('h3', el).textContent = title || '';
    const panel = $('.panel', el);
    const prev = document.activeElement;
    let closed = false;
    const close = swiped => {
      if (closed) return; closed = true;
      if (L.onclose) try { L.onclose(); } catch (e) {}
      const i = layers.indexOf(L); if (i > -1) layers.splice(i, 1);
      if (reduceMotion()) el.remove();
      else if (swiped === true) { el.style.transition = 'opacity 220ms ease'; el.style.opacity = '0'; setTimeout(() => el.remove(), 230); }
      else { el.classList.add('out'); setTimeout(() => el.remove(), card ? 160 : 260); }
      if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch (e) {}
      syncHist();
    };
    const L = { el, body: $('.body', el), close, panel };
    $('.x', el).onclick = () => close();
    el.addEventListener('click', e => { if (e.target === el) close(); });
    // pages: drag from the left edge to go back, like iOS
    if (!card) {
      let x0 = null, y0 = 0, dx = 0, t0 = 0, drag = false;
      panel.addEventListener('touchstart', e => {
        if (e.touches.length !== 1 || e.target.closest('[data-noswipe],.rate,input,textarea')) return;
        const x = e.touches[0].clientX; if (x > 36) return;
        x0 = x; y0 = e.touches[0].clientY; dx = 0; t0 = Date.now(); drag = false;
      }, { passive: true });
      panel.addEventListener('touchmove', e => {
        if (x0 === null) return;
        const d = e.touches[0].clientX - x0, dy = Math.abs(e.touches[0].clientY - y0);
        if (!drag) { if (d > 10 && d > dy) { drag = true; panel.style.transition = 'none'; panel.style.animation = 'none'; } else if (dy > 12) { x0 = null; return; } }
        if (drag) { e.preventDefault(); dx = Math.max(0, d); panel.style.transform = `translateX(${dx}px)`; el.style.setProperty('--dim', (1 - Math.min(dx / innerWidth, 1)).toFixed(3)); }
      }, { passive: false });
      const end = () => {
        if (x0 === null) return; x0 = null; if (!drag) return; drag = false;
        const v = dx / Math.max(1, Date.now() - t0);
        if (dx > innerWidth * .33 || v > .55) { panel.style.transition = 'transform 220ms cubic-bezier(.32,.72,0,1)'; panel.style.transform = 'translateX(100%)'; close(true); }
        else { panel.style.transition = 'transform 260ms cubic-bezier(.32,.72,0,1)'; panel.style.transform = ''; el.style.removeProperty('--dim'); }
      };
      panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
    }
    document.body.appendChild(el); layers.push(L);
    syncHist();
    setTimeout(() => $('.x', el).focus({ preventScroll: true }), 30);
    return L;
  }
  const closeAll = () => [...layers].reverse().forEach(l => l.close());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && layers.length) layers[layers.length - 1].close(); });

  function refreshAll() { renderMain(); layers.forEach(l => l.redraw && l.redraw()); }

  // ---------- airing this week ----------
  let airingRun = 0;
  async function loadAiring(force) {
    const run = ++airingRun;
    const shows = allShows(), keys = [...shows.keys()].filter(k => k.startsWith('tvmaze:')).slice(0, 40);
    if (!keys.length) { S.airing = []; return; }
    const lo = daysAgo(6), hi = daysAhead(7);
    const pick = e => e ? { season: e.season, number: e.number, name: e.name, airdate: e.airdate } : null;
    const lists = await Promise.all(keys.map(async k => {
      const id = k.slice(7);
      let d = force ? null : cache.get('ep' + id, 6 * 3600e3);
      if (!d) {
        try { const s = await tvFetch(`${TVM}/shows/${id}?embed[]=nextepisode&embed[]=previousepisode`); const em = s._embedded || {}; d = { next: pick(em.nextepisode), prev: pick(em.previousepisode) }; cache.set('ep' + id, d); }
        catch (e) { return []; }
      }
      return [d.prev, d.next].filter(ep => ep && ep.airdate && ep.airdate >= lo && ep.airdate <= hi).map(ep => ({ show: shows.get(k), ep }));
    }));
    if (run !== airingRun) return;
    S.airing = lists.flat().sort((a, b) => a.ep.airdate < b.ep.airdate ? -1 : a.ep.airdate > b.ep.airdate ? 1 : 0);
    if (S.view === 'home') renderMain();
  }

  // ---------- hours watched (estimated) ----------
  let hoursRun = 0;
  async function loadHours() {
    const run = ++hoursRun;
    const shows = new Map(); for (const e of S.diary) if (!shows.has(e.show_key)) shows.set(e.show_key, e.show);
    const mins = {};
    await Promise.all([...shows.entries()].slice(0, 120).map(async ([k, s]) => {
      let m = null;
      if (k.startsWith('tvmaze:')) {
        const id = k.slice(7); m = cache.get('rt' + id, 7 * 864e5);
        if (m === null) { try { const eps = await tvFetch(`${TVM}/shows/${id}/episodes`); m = eps.reduce((a, e) => a + (e.runtime || 0), 0); cache.set('rt' + id, m); } catch (e) { m = 0; } }
      } else if (k.startsWith('simkl:')) {
        m = s.mins || cache.get('mrt' + k, 30 * 864e5);
        if (m === null) { try { m = (await simklDetails(s)).show.mins || 0; cache.set('mrt' + k, m); } catch (e) { m = 0; } }
      } else if (k.startsWith('tmdbm:')) {
        m = s.mins || cache.get('mrt' + k, 30 * 864e5);
        if (m === null) { try { m = (await getJSON(`${TMDB}/movie/${s.tmdbId || k.slice(6)}?api_key=${CFG.tmdbKey}`)).runtime || 0; cache.set('mrt' + k, m); } catch (e) { m = 0; } }
      } else m = s.mins || 0;
      mins[k] = m;
    }));
    if (run !== hoursRun) return;
    S.mins = mins;
    if (S.view === 'saved' && S.tab === 'profile') renderMain();
  }

  // ---------- home data for movies (TMDB) and anime (AniList), cached 3 hours ----------
  async function loadMovies(force) {
    const ck = useSimkl() ? 'homeMS' : 'homeM';
    const c = force ? null : cache.get(ck, 3 * 3600e3);
    if (c) S.mv = c;
    else if (useSimkl()) {
      const res = await Promise.allSettled([getJSON(`${SIMKL_DATA}/discover/trending/movies/week_500.json?${sq()}`), getJSON(`${SIMKL_DATA}/discover/trending/movies/today_100.json?${sq()}`)]);
      const list = r => r.status === 'fulfilled' && Array.isArray(r.value) ? r.value.map(fromSimklMovie).filter(m => m.simklId && m.poster) : null;
      const week = list(res[0]) || [];
      const rows = MOVIE_ROWS.map(([id, name]) => ({ id, name, list: week.filter(m => (m.genres || []).includes(name)).slice(0, 15) })).filter(r => r.list.length >= 4);
      S.mv = { week: week.slice(0, 15), day: (list(res[1]) || []).slice(0, 10), rows, err: !week.length, simkl: true };
      if (res.every(r => r.status === 'fulfilled')) cache.set(ck, S.mv);
    } else {
      const key = `api_key=${CFG.tmdbKey}`;
      const res = await Promise.allSettled([getJSON(`${TMDB}/trending/movie/week?${key}`), getJSON(`${TMDB}/trending/movie/day?${key}`), ...MOVIE_ROWS.map(([id]) => getJSON(`${TMDB}/discover/movie?${key}&with_genres=${id}&sort_by=popularity.desc&vote_count.gte=300&include_adult=false`))]);
      const list = r => r.status === 'fulfilled' ? r.value.results.filter(t => t.poster_path).map(fromTmdbMovie) : null;
      const week = list(res[0]);
      S.mv = { week: week || [], day: (list(res[1]) || []).slice(0, 10), rows: MOVIE_ROWS.map(([id, name], i) => ({ id, name, list: (list(res[i + 2]) || []).slice(0, 15) })), err: !week };
      if (res.every(r => r.status === 'fulfilled')) cache.set('homeM', S.mv);
    }
    if ((S.view === 'home' || (S.view === 'add' && S.results === null)) && S.user) renderMain();
  }
  async function loadAnime(force) {
    const c = force ? null : cache.get('homeA', 3 * 3600e3);
    if (c) S.an = c;
    else {
      const d = new Date(), season = ['WINTER', 'SPRING', 'SUMMER', 'FALL'][Math.floor(d.getMonth() / 3)];
      const q = `query($s:MediaSeason,$y:Int){
        trend:Page(perPage:15){media(type:ANIME,sort:TRENDING_DESC,isAdult:false){${ANI_F}}}
        season:Page(perPage:10){media(type:ANIME,season:$s,seasonYear:$y,sort:POPULARITY_DESC,isAdult:false){${ANI_F}}}
        ${ANI_ROWS.map((g, i) => `g${i}:Page(perPage:15){media(type:ANIME,genre:"${g}",sort:POPULARITY_DESC,isAdult:false){${ANI_F}}}`).join(' ')}}`;
      try {
        const r = await aniQL(q, { s: season, y: d.getFullYear() });
        const m = k => ((r[k] && r[k].media) || []).map(fromAni);
        S.an = { trend: m('trend'), season: m('season'), rows: ANI_ROWS.map((name, i) => ({ name, list: m('g' + i) })), err: false };
        cache.set('homeA', S.an);
      } catch (e) { S.an = { trend: [], season: [], rows: [], err: true }; }
    }
    if ((S.view === 'home' || (S.view === 'add' && S.results === null)) && S.user) renderMain();
  }

  // ---------- where to watch (TMDB, data from JustWatch) ----------
  async function providersFor(show) {
    const ck = 'wp:' + show.key, c = cache.get(ck, 864e5); if (c) return c;
    let tid = show.tmdbId || (show.key.startsWith('tmdb:') ? show.key.slice(5) : null);
    if (!tid) {
      let ext = show.ext;
      if ((!ext || (!ext.imdb && !ext.tvdb)) && show.key.startsWith('tvmaze:')) {
        try { const s = await tvFetch(`${TVM}/shows/${show.key.slice(7)}`); ext = { imdb: s.externals && s.externals.imdb, tvdb: s.externals && s.externals.thetvdb }; } catch (e) {}
      }
      for (const [src, val] of [['imdb_id', ext && ext.imdb], ['tvdb_id', ext && ext.tvdb]]) {
        if (!val) continue;
        try { const f = await getJSON(`${TMDB}/find/${enc(val)}?api_key=${CFG.tmdbKey}&external_source=${src}`); if (f.tv_results && f.tv_results.length) { tid = f.tv_results[0].id; break; } } catch (e) {}
      }
    }
    if (!tid) return { none: true };
    const d = await getJSON(`${TMDB}/tv/${tid}/watch/providers?api_key=${CFG.tmdbKey}`);
    const res = provsFrom((d.results || {}).US);
    cache.set(ck, res); return res;
  }
  function provsFrom(us) {
    if (!us) return { none: true };
    const uniq = a => { const seen = new Set(); return a.filter(p => !seen.has(p.provider_id) && seen.add(p.provider_id)).sort((x, y) => (x.display_priority || 99) - (y.display_priority || 99)).map(p => ({ name: p.provider_name, logo: p.logo_path ? IMG + 'w92' + p.logo_path : '' })); };
    const res = { link: us.link || '', stream: uniq([...(us.flatrate || []), ...(us.free || []), ...(us.ads || [])]), buy: uniq([...(us.rent || []), ...(us.buy || [])]) };
    if (!res.stream.length && !res.buy.length) res.none = true;
    return res;
  }
  // ---------- movie + anime details ----------
  async function simklDetails(show) {
    const id = show.simklId || show.key.slice(6), ck = 'sd' + id, c = cache.get(ck, 864e5); if (c) return c;
    const d = await getJSON(`${SIMKL}/movies/${id}?extended=full&${sq()}`);
    const m = fromSimklMovie({ ...d, ids: { simkl: id, ...(d.ids || {}) } });
    if (!m.slug) m.slug = show.slug || '';
    const res = { show: m, wp: { simkl: true, link: simklUrl(m) } };
    cache.set(ck, res); return res;
  }
  async function movieDetails(show) {
    const id = show.tmdbId || show.key.slice(6), ck = 'md' + id, c = cache.get(ck, 864e5); if (c) return c;
    const d = await getJSON(`${TMDB}/movie/${id}?api_key=${CFG.tmdbKey}&append_to_response=watch/providers`);
    const res = { show: fromTmdbMovie(d), wp: provsFrom(((d['watch/providers'] || {}).results || {}).US) };
    cache.set(ck, res); return res;
  }
  async function animeDetails(show) {
    const id = Number(show.aniId || show.key.slice(8)), ck = 'ad' + id, c = cache.get(ck, 6 * 3600e3); if (c) return c;
    const d = await aniQL(`query($id:Int){Media(id:$id,type:ANIME){${ANI_F} externalLinks{site url type icon}}}`, { id });
    const m = fromAni(d.Media);
    const wp = m.links.length ? { stream: m.links, buy: [], link: '', credit: 'Streaming links from AniList.' } : { none: true };
    const aired = m.next ? m.next.ep - 1 : (m.status === 'FINISHED' ? (m.eps || 0) : 0);
    const total = m.eps || (m.next ? m.next.ep : 0);
    const grp = n => Math.floor((n - 1) / 100) + 1; // very long anime: episodes come in blocks of 100
    const eps = m.fmt === 'Anime movie' || total <= 1 ? [] : Array.from({ length: total }, (_, i) => ({ s: grp(i + 1), n: i + 1, t: '', d: '', a: i + 1 <= aired, r: null }));
    const se = eps.length ? { anime: true, total, status: { FINISHED: 'Ended', RELEASING: 'Airing', NOT_YET_RELEASED: 'Upcoming', CANCELLED: 'Cancelled', HIATUS: 'On hiatus' }[m.status] || '', ended: '', next: m.next ? { s: grp(m.next.ep), n: m.next.ep, t: '', d: ymd(new Date(m.next.at * 1000)) } : null, eps } : null;
    const res = { show: m, wp, se }; cache.set(ck, res); return res;
  }
  function wtwHtml(wp) {
    if (wp === undefined) return `<div class="skel" style="height:46px;border-radius:12px;max-width:320px"></div>`;
    if (wp && wp.simkl) return `<p class="note">Streaming info for movies is coming soon.</p><p class="more"><a href="${esc(wp.link)}" target="_blank" rel="noopener">See it on Simkl</a> · Movie info from Simkl.</p>`;
    if (!wp || wp.none) return `<p class="note">No streaming info for the US right now.</p>`;
    const link = safeImg(wp.link) ? wp.link : '';
    const prov = p => { const inner = `${safeImg(p.logo) ? `<img src="${esc(p.logo)}" alt="">` : ''}${esc(p.name)}`; return safeImg(p.url) ? `<a class="prov" href="${esc(p.url)}" target="_blank" rel="noopener">${inner}</a>` : `<span class="prov">${inner}</span>`; };
    return `${wp.stream.length ? `<div class="provs">${wp.stream.slice(0, 6).map(prov).join('')}</div>` : `<p class="note">Not on a streaming plan right now.</p>`}
      ${wp.buy.length ? `<p class="more">Buy or rent on ${esc(wp.buy.slice(0, 3).map(p => p.name).join(', '))}${wp.buy.length > 3 ? ' and more' : ''}.</p>` : ''}
      <p class="more">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">See all options</a> · ` : ''}${esc(wp.credit || 'Streaming data from JustWatch.')}</p>`;
  }

  // ---------- genre colors (so sections are easy to tell apart) ----------
  const GCOL = ['#4cc2ff', '#ff8a1f', '#3ddc97', '#ff6fae', '#b18cff', '#ffd23f', '#5ee0e6', '#ff6b62'];
  const gColor = g => { let h = 0; for (const c of String(g)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return GCOL[h % GCOL.length]; };
  const gChip = (g, attrs = '') => `<span class="gchip" style="--g:${gColor(g)}" ${attrs}>${esc(g)}</span>`;

  // ---------- seasons & episodes (TVmaze) ----------
  async function seasonsFor(show) {
    if (!show.key.startsWith('tvmaze:')) return null;
    const id = show.key.slice(7), ck = 'se' + id, c = cache.get(ck, 6 * 3600e3); if (c) return c;
    const s = await tvFetch(`${TVM}/shows/${id}?embed[]=episodes&embed[]=nextepisode`);
    const em = s._embedded || {}, n = em.nextepisode;
    const eps = (em.episodes || []).map(e => ({ s: e.season, n: e.number, t: e.name || '', d: e.airdate || '', r: e.runtime || null }));
    const res = { status: s.status || '', ended: s.ended || '', next: n ? { s: n.season, n: n.number, t: n.name || '', d: n.airdate || '' } : null, eps };
    if (eps.length < 500) cache.set(ck, res);
    return res;
  }
  function seasonsHtml(se, sel, key) {
    if (se === undefined) return `<div class="skel" style="height:120px;border-radius:14px"></div>`;
    if (!se || !se.eps.length) return `<p class="note">No episode info for this show.</p>`;
    const seasons = [...new Set(se.eps.map(e => e.s))].sort((a, b) => a - b);
    const t0 = today();
    const el = (a, b) => se.anime ? `E${b}` : `S${a} E${b}`;
    const status = se.next
      ? `<span class="stat-pill on">${se.anime ? 'Airing' : 'Returning'}</span><span>Next: <b>${el(se.next.s, se.next.n)}</b>${se.next.d ? ` · ${esc(fmtLong(se.next.d))}` : ''}</span>`
      : (/ended/i.test(se.status) ? `<span class="stat-pill">Ended</span><span>${se.ended ? 'Final episode ' + esc(fmtDate(se.ended)) : se.anime ? se.total + ' episodes' : ''}</span>` : `<span class="stat-pill">${esc(se.status || 'Unknown')}</span><span>No next episode announced</span>`);
    const list = se.eps.filter(e => e.s === sel);
    const mine = S.eps.filter(r => r.show_key === key);
    const myEp = (a, b) => mine.find(r => r.season === a && r.number === b);
    const best = mine.slice().sort((a, b) => b.rating - a.rating || a.season - b.season || a.number - b.number)[0];
    return `<div class="sstatus">${status}</div>
      ${seasons.length > 1 ? `<div class="chips" style="padding:12px 0 4px" role="group" aria-label="Seasons">${seasons.map(n => `<button class="fchip" data-season="${n}" aria-pressed="${n === sel}">${se.anime ? `Eps ${(n - 1) * 100 + 1}–${Math.min(n * 100, se.total)}` : 'Season ' + n}</button>`).join('')}</div>` : '<div style="height:10px"></div>'}
      ${best ? `<p class="best">Your top episode: <b>${el(best.season, best.number)}</b>${best.ep_name ? ' · ' + esc(best.ep_name) : ''} <span class="stars">${starStr(Number(best.rating))}</span></p>` : ''}
      <div class="eplist">${list.map(e => { const up = e.a !== undefined ? !e.a : (!e.d || e.d > t0), r = myEp(e.s, e.n); return `<button class="ep${up ? ' up' : ''}" data-ep="${e.s}:${e.n}" aria-label="${esc(`${se.anime ? '' : 'Season ' + e.s + ' '}episode ${e.n}: ${e.t || ''}. ${r ? 'Your rating ' + r.rating + ' stars' : 'Tap to rate'}`)}"><span class="en">${e.n ?? '·'}</span><span class="et"><b>${esc(e.t || 'Episode ' + e.n)}</b><small>${e.d ? esc(fmtDate(e.d)) : e.a !== undefined ? (e.a ? '' : 'Not out yet') : 'Date not announced'}${e.r ? ' · ' + e.r + 'm' : ''}${up && e.a === undefined ? ' · Upcoming' : ''}</small></span>${r ? `<span class="stars epst">${starStr(Number(r.rating))}</span>` : (up ? '' : `<span class="eprate">Rate</span>`)}</button>`; }).join('')}</div>`;
  }
  const fmtLong = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };

  // summary: first 3 sentences, rest behind More
  function sumHtml(t, open) {
    if (!t) return '';
    const parts = t.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [t];
    if (parts.length <= 3) return `<div class="sumwrap"><p class="sum">${esc(t)}</p></div>`;
    const head = parts.slice(0, 3).join('').trim();
    return `<div class="sumwrap"><p class="sum">${esc(open ? t : head)}</p><button class="linkbtn" id="moreBtn" aria-expanded="${open}">${open ? 'Less' : 'More'}</button></div>`;
  }

  // ---------- show page ----------
  // the tapped poster grows into the show page, then the page slides up under it
  function flightFrom(el) {
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const img = el.querySelector('.poster img');
    if (!img || !img.complete || !img.naturalWidth) return null;
    const r = img.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return null;
    return { src: img.currentSrc || img.src, r };
  }
  function fly(f, L) {
    const target = L.body.querySelector('.sp .poster'); if (!target) return;
    const t = target.getBoundingClientRect(), endTop = t.top;
    const c = document.createElement('img'); c.className = 'flyer'; c.src = f.src; c.alt = '';
    Object.assign(c.style, { left: f.r.left + 'px', top: f.r.top + 'px', width: f.r.width + 'px', height: f.r.height + 'px' });
    document.body.appendChild(c); target.style.visibility = 'hidden';
    const a = c.animate([{ transform: 'none' }, { transform: `translate(${t.left - f.r.left}px,${endTop - f.r.top}px) scale(${t.width / f.r.width},${t.height / f.r.height})` }], { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    const done = () => { target.style.visibility = ''; c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' }).onfinish = () => c.remove(); };
    a.onfinish = done; setTimeout(() => { if (c.isConnected && a.playState !== 'finished') { a.cancel(); target.style.visibility = ''; c.remove(); } }, 900);
  }

  async function openShow(show, fromEl) {
    const L = openLayer('');
    const f = flightFrom(fromEl);
    if (f) L.el.classList.add('flyin');
    let pending = !!(show.key.startsWith('tmdb:') && show.tmdbId);
    const mergeSaved = () => { const saved = S.watch.find(w => w.show_key === show.key) || S.favs.find(x => x.show_key === show.key) || S.diary.find(e => e.show_key === show.key); if (saved && saved.show && !show.summary) show = { ...saved.show, ...show }; };
    if (!pending) mergeSaved();
    let wp, se, sel = null, moreOpen = false;
    const t = typeOf(show), isAni = show.key.startsWith('anilist:');
    const pickSeason = () => { if (!se || !se.eps.length) return null; if (se.next) return se.next.s; const aired = se.eps.filter(e => e.a !== undefined ? e.a : (e.d && e.d <= today())); return (aired.length ? aired[aired.length - 1] : se.eps[se.eps.length - 1]).s; };
    const draw = () => {
      const mine = entriesFor(show.key), w = onWatch(show.key), h = isFav(show.key), rk = rankOf(show);
      const bits = t === 'movie' ? [hm(show.mins)] : t === 'anime' && isAni ? [show.fmt, show.network, show.eps ? show.eps + ' episodes' : ''] : [show.network];
      const epBox = show.key.startsWith('tvmaze:') ? 'Seasons &amp; episodes' : (isAni && se !== null && (se !== undefined || (show.eps || 0) > 1)) ? 'Episodes' : '';
      L.body.innerHTML = `<div class="sp">${posterHtml(show, true)}<div>
          <h2>${esc(show.name)} ${show.year ? `<span>${esc(show.year)}</span>` : ''}</h2>
          <p class="meta2">${typeBadge(show)}${esc(bits.filter(Boolean).join(' · '))}</p>
          ${(show.genres || []).length ? `<div class="gchips">${show.genres.slice(0, 4).map(g => gChip(g)).join('')}</div>` : ''}
          <span class="pill2">${show.rating != null ? `${pubHtml(show.rating)} <span>/ 5 · ${esc(show.src || 'TVmaze')}</span>` : 'No public rating yet'}</span>
        </div></div>
        <div class="acts">
          <button class="btn blue" id="logBtn"${pending ? ' disabled' : ''}>${mine.length ? 'Log again' : 'Log it'}</button>
          <button class="btn ${w ? 'on' : ''}" id="wBtn" aria-pressed="${w}"${pending ? ' disabled' : ''}>${w ? ICON.check : ICON.bookmark} Watchlist</button>
          <button class="btn hrt ${h ? 'on' : ''}" id="hBtn" aria-label="Favorite" aria-pressed="${h}"${pending ? ' disabled' : ''}>${ICON.heart}</button>
        </div>
        <div class="acts2"><button class="btn sm" id="listBtn"${pending ? ' disabled' : ''}>${ICON.listadd}Add to list</button>
          ${rk ? `<button class="btn sm rankpill" id="rankBtn"><b>#${rk.i + 1}</b> of your ${rk.n} ${noun(t, rk.n)}</button>` : mine.length ? `<button class="btn sm" id="rankBtn">${ICON.vs}Rank it</button>` : ''}</div>
        ${sumHtml(show.summary, moreOpen)}
        <div class="wtw"><h4>Where to watch</h4>${wtwHtml(wp)}</div>
        ${epBox ? `<div class="wtw"><h4>${epBox}</h4><div id="seBox">${seasonsHtml(se, sel, show.key)}</div></div>` : ''}
        ${mine.length ? `<div class="mine"><h4>Your entries</h4>${mine.map(e => entryRow(e, false)).join('')}</div>` : ''}`;
      $('#logBtn', L.body).onclick = () => openLog(show, null, draw);
      $('#wBtn', L.body).onclick = async () => { await toggleWatch(show); draw(); };
      $('#hBtn', L.body).onclick = async () => { await toggleFav(show, !isFav(show.key), true); draw(); };
      $('#listBtn', L.body).onclick = () => openAddToList(show, draw);
      const rb = $('#rankBtn', L.body); if (rb) rb.onclick = () => rk ? openRanked(t) : openCompare(show, [], draw);
      L.body.querySelectorAll('[data-entry]').forEach(b => b.onclick = () => openLog(show, S.diary.find(e => e.id === b.dataset.entry), draw));
    };
    L.redraw = draw;
    draw();
    if (f) fly(f, L);
    L.body.addEventListener('click', e => {
      if (e.target.closest('#moreBtn')) { moreOpen = !moreOpen; const p = $('.sumwrap', L.body); if (p) p.outerHTML = sumHtml(show.summary, moreOpen); return; }
      const epb = e.target.closest('[data-ep]');
      if (epb && se) { const [a, n] = epb.dataset.ep.split(':').map(Number); const ep = se.eps.find(x => x.s === a && x.n === n); if (ep) openEpisode(show, ep, () => { const box = $('#seBox', L.body); if (box) box.innerHTML = seasonsHtml(se, sel, show.key); }); return; }
      const b = e.target.closest('[data-season]'); if (!b) return;
      sel = +b.dataset.season; $('#seBox', L.body).innerHTML = seasonsHtml(se, sel, show.key);
    });
    if (pending) {
      show = await resolveTmdb(show); reg.set(show.key, show); mergeSaved(); pending = false;
      if (L.el.isConnected) draw();
    }
    const redraw = () => { if (L.el.isConnected) draw(); };
    if (t === 'movie') (show.key.startsWith('simkl:') ? simklDetails(show) : movieDetails(show)).then(r => { show = { ...show, ...r.show, key: show.key }; wp = r.wp; reg.set(show.key, show); }, () => { wp = null; }).then(redraw);
    else if (isAni) animeDetails(show).then(r => { show = { ...show, ...r.show, key: show.key }; wp = r.wp; se = r.se; sel = pickSeason(); reg.set(show.key, show); }, () => { wp = null; se = null; }).then(redraw);
    else {
      providersFor(show).then(r => { wp = r; }, () => { wp = null; }).then(redraw);
      seasonsFor(show).then(r => { se = r; sel = pickSeason(); }, () => { se = null; }).then(redraw);
    }
  }

  async function toggleWatch(show) {
    try {
      if (onWatch(show.key)) {
        const idx = S.watch.findIndex(w => w.show_key === show.key), old = S.watch[idx];
        await api.delWatch(show.key); S.watch = S.watch.filter(w => w.show_key !== show.key);
        toast('Removed from watchlist', async () => { try { const r = await api.addWatch(S.user.id, old.show); S.watch.splice(Math.min(idx, S.watch.length), 0, r); refreshAll(); } catch (e) { toast('Couldn\'t undo.'); } });
      }
      else { const row = await api.addWatch(S.user.id, slim(show)); S.watch.unshift(row); toast('Added to watchlist'); loadAiring(); }
      renderMain();
    } catch (e) { toast('Couldn\'t save. Try again.'); }
  }
  async function toggleFav(show, want, say) {
    const has = isFav(show.key);
    if (want === has) return;
    try {
      if (has) {
        const idx = S.favs.findIndex(f => f.show_key === show.key), old = S.favs[idx];
        await api.delFav(show.key); S.favs = S.favs.filter(f => f.show_key !== show.key);
        renderMain();
        if (say) toast('Removed from favorites', async () => { try { const r = await api.addFav(S.user.id, old.show); S.favs.splice(Math.min(idx, S.favs.length), 0, r); refreshAll(); } catch (e) { toast('Couldn\'t undo.'); } });
      } else { const row = await api.addFav(S.user.id, slim(show)); S.favs.unshift(row); renderMain(); if (say) toast('Added to favorites'); }
    } catch (e) { toast('Couldn\'t save. Try again.'); }
  }

  // ---------- log / edit entry ----------
  const STAR_D = 'M12 2.8l2.85 5.8 6.4.93-4.63 4.5 1.1 6.37L12 17.4l-5.72 3l1.1-6.37-4.63-4.5 6.4-.93z';
  function starInput(el, value, onChange) {
    const st = n => `<span class="st" data-n="${n}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_D}" class="so"/></svg><span class="fill"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_D}"/></svg></span></span>`;
    el.innerHTML = `<div class="rate" role="slider" aria-label="Rating, drag or use arrow keys" aria-valuemin="0" aria-valuemax="5" tabindex="0">${[1, 2, 3, 4, 5].map(st).join('')}</div><div class="rv"></div>`;
    const rate = $('.rate', el), rv = $('.rv', el);
    const paint = () => {
      rate.querySelectorAll('.st').forEach(s => { const n = +s.dataset.n; $('.fill', s).style.width = value >= n ? '100%' : value >= n - .5 ? '50%' : '0'; s.classList.toggle('on', value >= n - .5); });
      rv.textContent = value ? `${value} star${value === 1 ? '' : 's'}` : 'Drag across the stars or tap one';
      rate.setAttribute('aria-valuenow', value); rate.setAttribute('aria-valuetext', value ? value + ' stars' : 'No rating');
    };
    const set = v => {
      if (v === value) return;
      value = v; paint(); onChange(value);
      try { navigator.vibrate && navigator.vibrate(6); } catch (e) {}
      const s = rate.querySelector(`.st[data-n="${Math.ceil(v)}"]`);
      if (s) { s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop'); }
    };
    const valAt = x => { const r = rate.getBoundingClientRect(); const rel = (x - r.left) / r.width * 5; if (rel <= .1) return 0; return Math.min(5, Math.max(.5, Math.ceil(rel * 2) / 2)); };
    let down = false, x0 = 0, moved = false, startVal = 0;
    rate.addEventListener('pointerdown', e => {
      down = true; moved = false; x0 = e.clientX; startVal = value;
      try { rate.setPointerCapture(e.pointerId); } catch (x) {}
      const v = valAt(e.clientX); if (v !== value) set(v);
      e.preventDefault();
    });
    rate.addEventListener('pointermove', e => { if (!down) return; if (Math.abs(e.clientX - x0) > 4) moved = true; set(valAt(e.clientX)); });
    const up = () => { if (!down) return; down = false; if (!moved && startVal && valAt(x0) === startVal) set(0); };
    rate.addEventListener('pointerup', up); rate.addEventListener('pointercancel', () => { down = false; });
    rate.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(Math.min(5, value + .5));
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') set(Math.max(0, value - .5));
      else return;
      e.preventDefault();
    });
    paint();
  }

  function openLog(show, entry, after) {
    const L = openLayer(entry ? 'Edit entry' : 'Log ' + show.name);
    let rating = entry && entry.rating ? Number(entry.rating) : 0;
    let heart = isFav(show.key);
    let rewatch = entry ? !!entry.rewatch : entriesFor(show.key).length > 0;
    L.body.innerHTML = `<div class="f">
      <label id="rl">Your rating</label><div id="stars"></div>
      <div class="togs">
        <button class="tog hrt" id="tHeart" aria-pressed="${heart}">${ICON.heart} Favorite</button>
        <button class="tog" id="tRe" aria-pressed="${rewatch}">${ICON.redo} Rewatch</button>
      </div>
      <label for="wd">Date watched</label><input id="wd" type="date">
      <label for="rev">Review</label><textarea id="rev" placeholder="What did you think?"></textarea>
      <div class="frow"><button class="btn blue" id="save">${entry ? 'Save changes' : 'Save to diary'}</button></div>
      ${entry ? `<div class="frow"><button class="btn danger" id="del">Delete entry</button></div>` : ''}
    </div>`;
    starInput($('#stars', L.body), rating, v => { rating = v; });
    $('#wd', L.body).value = entry ? entry.watched_on : today();
    $('#wd', L.body).max = today();
    $('#rev', L.body).value = entry && entry.review ? entry.review : '';
    const tH = $('#tHeart', L.body), tR = $('#tRe', L.body);
    tH.onclick = () => { heart = !heart; tH.setAttribute('aria-pressed', heart); };
    tR.onclick = () => { rewatch = !rewatch; tR.setAttribute('aria-pressed', rewatch); };
    const saveBtn = $('#save', L.body);
    saveBtn.onclick = async () => {
      const row = { show_key: show.key, show: slim(show), watched_on: $('#wd', L.body).value || today(), rating: rating || null, review: $('#rev', L.body).value.trim() || null, rewatch, media_type: typeOf(show) };
      saveBtn.disabled = true; saveBtn.textContent = 'Saving...';
      try {
        if (entry) { const r = await api.updDiary(entry.id, row); S.diary = S.diary.map(e => e.id === entry.id ? r : e); }
        else {
          const r = await api.addDiary({ ...row, user_id: S.user.id }); S.diary.push(r);
          if (onWatch(show.key)) { await api.delWatch(show.key); S.watch = S.watch.filter(w => w.show_key !== show.key); }
        }
        sortDiary();
        await toggleFav(show, heart);
        L.close(); renderMain(); if (after) after();
        const willRank = !entry && store.get('autorank', true) && !rankOf(show) && rankList(typeOf(show)).length > 0;
        loadHours();
        if (willRank) setTimeout(() => openCompare(show, [], after), 300);
        else if (!entry && store.get('autorank', true) && !rankOf(show)) { await setRanks(typeOf(show), [show]); toast('Logged. It\'s #1 in your ' + noun(typeOf(show), 2) + ' ranking'); }
        else toast(entry ? 'Entry updated' : 'Logged to your diary');
      } catch (e) { saveBtn.disabled = false; saveBtn.textContent = 'Save'; toast('Couldn\'t save. Try again.'); }
    };
    if (entry) {
      $('#del', L.body).onclick = async () => {
        try {
          await api.delDiary(entry.id); S.diary = S.diary.filter(e => e.id !== entry.id); L.close(); renderMain(); if (after) after();
          toast('Entry deleted', async () => {
            const { id, created_at, ...rest } = entry;
            try { const r = await api.addDiary({ ...rest, user_id: S.user.id }); S.diary.push(r); sortDiary(); refreshAll(); if (after) after(); } catch (e) { toast('Couldn\'t undo.'); }
          });
        } catch (e) { toast('Couldn\'t delete. Try again.'); }
      };
    }
  }

  // ---------- rank an episode ----------
  function openEpisode(show, ep, after) {
    const cur = S.eps.find(r => r.show_key === show.key && r.season === ep.s && r.number === ep.n);
    const el = show.key.startsWith('anilist:') ? `E${ep.n}` : `S${ep.s} E${ep.n}`;
    const L = openLayer(`${el} · Rank episode`);
    let rating = cur ? Number(cur.rating) : 0;
    L.body.innerHTML = `<div class="f"><p class="ephead"></p><p class="hnote" style="margin:2px 0 0"></p>
      <label>Your rating</label><div id="es"></div>
      <label for="en">Note</label><textarea id="en" placeholder="Best moment, why it hit, anything (optional)"></textarea>
      <div class="frow"><button class="btn blue" id="esave">${cur ? 'Save changes' : 'Save ranking'}</button></div>
      ${cur ? '<div class="frow"><button class="btn danger" id="edel">Remove ranking</button></div>' : ''}</div>`;
    $('.ephead', L.body).textContent = ep.t || 'Episode ' + ep.n;
    $('.hnote', L.body).textContent = `${show.name}${ep.d ? ' · ' + fmtDate(ep.d) : ''}${ep.r ? ' · ' + ep.r + 'm' : ''}`;
    starInput($('#es', L.body), rating, v => { rating = v; });
    $('#en', L.body).value = cur && cur.note ? cur.note : '';
    $('#esave', L.body).onclick = async () => {
      if (!rating) { toast('Drag across the stars to rate it'); return; }
      const row = { show_key: show.key, season: ep.s, number: ep.n, ep_name: ep.t || null, show: slim(show), rating, note: $('#en', L.body).value.trim() || null };
      try {
        const r = await api.saveEp(S.user.id, row);
        S.eps = [r, ...S.eps.filter(x => !(x.show_key === show.key && x.season === ep.s && x.number === ep.n))];
        L.close(); if (after) after(); toast(`Ranked ${el} ${starStr(rating)}`);
      } catch (e) { toast('Couldn\'t save. Try again.'); }
    };
    if (cur) $('#edel', L.body).onclick = async () => {
      try {
        await api.delEp(show.key, ep.s, ep.n);
        S.eps = S.eps.filter(x => x !== cur); L.close(); if (after) after();
        toast('Ranking removed', async () => { try { const r = await api.saveEp(S.user.id, cur); S.eps.unshift(r); if (after) after(); } catch (e) {} });
      } catch (e) { toast('Couldn\'t remove. Try again.'); }
    };
  }

  // ---------- top 5 ----------
  async function setTop(i, show) {
    const t = S.pv.top, top = top5Of(t);
    if (show) for (let j = 0; j < 5; j++) if (j !== i && top[j] && top[j].key === show.key) top[j] = null;
    top[i] = show ? slim(show) : null;
    const all = { tv: top5Of('tv'), movie: top5Of('movie'), anime: top5Of('anime'), [t]: top };
    try { S.profile = await api.saveProfile(S.user.id, { top5s: all }); renderMain(); }
    catch (e) { toast('Couldn\'t save. Try again.'); }
  }
  function openSlot(i) {
    const s = top5Of(S.pv.top)[i];
    if (!s) return openPicker(i);
    const L = openLayer('#' + (i + 1) + '  ' + s.name);
    L.body.innerHTML = `<div class="frow" style="margin-top:6px"><button class="btn blue" id="o">Open</button><button class="btn" id="c">Change</button></div><div class="frow"><button class="btn danger" id="r">Remove from top 5</button></div>`;
    $('#o', L.body).onclick = () => { L.close(); openShow(s); };
    $('#c', L.body).onclick = () => { L.close(); openPicker(i); };
    $('#r', L.body).onclick = async () => { L.close(); await setTop(i, null); toast('Removed from top 5', () => setTop(i, s)); };
  }
  function openPicker(i) {
    const t = S.pv.top;
    openFinder(`Pick your #${i + 1} ${TLBL[t] === 'TV' ? 'TV show' : TLBL[t] === 'Movies' ? 'movie' : 'anime'}`, async sh => {
      if (typeOf(sh) !== t) return toast(`That one isn't ${t === 'tv' ? 'a TV show' : t === 'movie' ? 'a movie' : 'an anime'}`);
      await setTop(i, sh); toast('Saved as #' + (i + 1));
    }, true, t);
  }
  // a search sheet that hands back the picked show
  function openFinder(title, onPick, withDiary, ftype = 'all') {
    const L = openLayer(title);
    const mine = [], seen = new Set();
    if (withDiary) for (const e of S.diary) if (!seen.has(e.show_key) && ofType(ftype)(e)) { seen.add(e.show_key); mine.push(e.show); }
    const trend = !withDiary ? trendFor(ftype).slice(0, 6) : [];
    L.body.innerHTML = `<div class="sbox" style="margin:0 0 6px">${ICON.search}<input id="pq" type="search" placeholder="Shows, movies or anime" autocomplete="off" aria-label="Search" enterkeyhint="search"></div>
      <div id="pres"></div>
      <div id="pdef">${mine.length ? `<h4 class="ftitle">From your diary</h4><div class="shelf" style="padding:14px 0 0">${mine.map(s => pc(s)).join('')}</div>` : ''}
      ${trend.length ? `<h4 class="ftitle">Trending this week</h4>${trend.map(s => resRow(s).replace('class="res"', 'class="res" style="padding-left:0;padding-right:0"')).join('')}` : ''}</div>`;
    let t = null, c = null;
    const inp = $('#pq', L.body);
    setTimeout(() => inp.focus({ preventScroll: true }), 80);
    inp.addEventListener('input', ev => {
      clearTimeout(t); const q = ev.target.value.trim();
      $('#pdef', L.body).hidden = q.length >= 2;
      t = setTimeout(async () => {
        if (c) c.abort();
        if (q.length < 2) { $('#pres', L.body).innerHTML = ''; return; }
        c = new AbortController();
        $('#pres', L.body).innerHTML = '<div class="spin"></div>';
        try {
          const r = await searchAll(q, ftype, c.signal);
          $('#pres', L.body).innerHTML = r.length ? r.slice(0, 10).map(s => resRow(s).replace('class="res"', 'class="res" style="padding-left:0;padding-right:0"')).join('') : '<p class="msg">Nothing found.</p>';
        } catch (e) {}
      }, 300);
    });
    L.body.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-show]'); if (!b) return;
      ev.stopPropagation();
      let sh = reg.get(b.dataset.show); if (!sh) return;
      if (sh.tmdbId) sh = await resolveTmdb(sh);
      L.close(); onPick(sh);
    });
  }

  // ---------- quick rate (long-press a poster) ----------
  function openQuickRate(show) {
    const L = openLayer('Quick rate', { card: true });
    let rating = 0;
    L.body.innerHTML = `<div class="qr">${posterHtml(show)}<div><p style="margin:0 0 4px;color:var(--hi);font-weight:800;font-size:18px;line-height:1.25"></p><div id="qs"></div></div></div>
      <div class="frow"><button class="btn blue" id="qsave">Save rating</button><button class="btn" id="qfull">Full log</button></div>`;
    $('.qr p', L.body).textContent = show.name;
    starInput($('#qs', L.body), 0, v => { rating = v; });
    $('#qfull', L.body).onclick = () => { L.close(); openLog(show); };
    $('#qsave', L.body).onclick = async () => {
      if (!rating) { toast('Tap the stars to pick a rating'); return; }
      const t0 = today(), ex = S.diary.find(e => e.show_key === show.key && e.watched_on === t0);
      try {
        let made = null;
        if (ex) { const r = await api.updDiary(ex.id, { rating }); S.diary = S.diary.map(e => e.id === ex.id ? r : e); }
        else {
          made = await api.addDiary({ show_key: show.key, show: slim(show), watched_on: t0, rating, review: null, rewatch: entriesFor(show.key).length > 0, media_type: typeOf(show), user_id: S.user.id });
          S.diary.push(made);
          if (onWatch(show.key)) { await api.delWatch(show.key); S.watch = S.watch.filter(w => w.show_key !== show.key); }
        }
        sortDiary(); L.close(); refreshAll(); loadHours();
        toast(`Rated ${starStr(rating)}`, made ? async () => { try { await api.delDiary(made.id); S.diary = S.diary.filter(e => e.id !== made.id); refreshAll(); } catch (e) {} } : null);
      } catch (e) { toast('Couldn\'t save. Try again.'); }
    };
  }

  // ---------- long-press + menu ----------
  function openQuickMenu() {
    if (qmClose) return;
    const el = document.createElement('div'); el.className = 'qm';
    el.innerHTML = `<div class="box" role="menu"><button role="menuitem" id="qmLog">${ICON.star}Quick log</button><button role="menuitem" id="qmWatch">${ICON.bookmark}Add to watchlist</button></div>`;
    const close = () => { if (!qmClose) return; qmClose = null; document.removeEventListener('keydown', onKey); el.classList.add('out'); setTimeout(() => el.remove(), 160); syncHist(); };
    qmClose = close;
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', e => { if (e.target === el) close(); });
    document.body.appendChild(el); syncHist();
    $('#qmLog', el).onclick = () => { close(); openFinder('Quick log', sh => openLog(sh)); };
    $('#qmWatch', el).onclick = () => { close(); openFinder('Add to watchlist', async sh => { if (onWatch(sh.key)) toast('Already on your watchlist'); else await toggleWatch(sh); }); };
    setTimeout(() => $('#qmLog', el).focus({ preventScroll: true }), 30);
  }

  // ---------- profile picture ----------
  async function onAvatar(file) {
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      const side = Math.min(bmp.width, bmp.height), size = Math.min(400, side);
      const cv = document.createElement('canvas'); cv.width = cv.height = size;
      cv.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .86));
      toast('Uploading...');
      const url = await api.uploadAvatar(S.user.id, blob);
      S.profile = await api.saveProfile(S.user.id, { avatar_url: url });
      renderTop(); renderMain(); toast('Profile picture updated');
    } catch (e) { toast('Couldn\'t upload that picture.'); }
  }
  $('#avatarFile').addEventListener('change', e => { onAvatar(e.target.files[0]); e.target.value = ''; });

  // ---------- settings ----------
  function openSettings() {
    const L = openLayer('Settings');
    L.body.innerHTML = `<div class="f"><label for="dn">Display name</label><input id="dn" type="text" maxlength="40">
      <div class="frow"><button class="btn blue" id="sv">Save name</button></div>
      <label>App</label><div id="installBox"></div>
      <div class="frow" style="margin-top:12px"><button class="btn" id="tipsBtn">Show quick tips</button></div>
      <label for="skId">Simkl client ID (movies)</label><input id="skId" type="text" autocomplete="off" spellcheck="false" placeholder="Paste it from simkl.com/settings/developer" value="${esc(store.get('simklId', ''))}">
      <p class="hnote" style="margin-top:6px">${useSimkl() ? 'Movies come from Simkl.' : 'Until this is filled in, movies come from TMDB.'}</p>
      <label>Rankings</label><div class="togs" style="margin-top:0"><button class="tog" id="arBtn" aria-pressed="${store.get('autorank', true)}">${ICON.vs} Rank things right after I log them</button></div>
      <label id="tsl">Text size</label><div class="sizes" role="group" aria-labelledby="tsl"><button data-size="normal" aria-pressed="${!isLarge()}">Normal</button><button data-size="large" aria-pressed="${isLarge()}">Large</button></div>
      ${api.preview ? `<p class="hnote" style="margin-top:22px">Preview mode is on. Sign-in is skipped and your changes are saved on this device only.</p>
        <div class="frow"><button class="btn" id="ts">View title screen</button></div>
        <div class="frow"><button class="btn danger" id="rs">Reset sample data</button></div>`
      : `<p class="hnote" style="margin-top:22px">Signed in as <span id="who"></span></p><div class="frow"><button class="btn" id="so">Sign out</button></div>`}
      <p class="credit" style="padding:22px 0 0">This product uses the TMDB API but is not endorsed or certified by TMDB. Show info and posters from TVmaze (CC BY-SA) and TMDB. Anime info from AniList. Streaming data from JustWatch.</p></div>`;
    $('#dn', L.body).value = S.profile.display_name || '';
    renderInstall($('#installBox', L.body));
    $('#tipsBtn', L.body).onclick = () => { L.close(); setTimeout(openTips, 220); };
    $('#skId', L.body).onchange = e => { const v = e.target.value.trim(); if (v === store.get('simklId', '')) return; store.set('simklId', v); S.mv = null; S.results = null; loadMovies(true); toast(v ? 'Movies now come from Simkl' : 'Movies back on TMDB'); };
    $('#arBtn', L.body).onclick = e => { const v = !store.get('autorank', true); store.set('autorank', v); e.currentTarget.setAttribute('aria-pressed', v); };
    L.body.querySelectorAll('[data-size]').forEach(b => b.onclick = () => {
      setTextSize(b.dataset.size);
      L.body.querySelectorAll('[data-size]').forEach(x => x.setAttribute('aria-pressed', x === b));
    });
    $('#sv', L.body).onclick = async () => {
      const v = $('#dn', L.body).value.trim(); if (!v) return;
      try { S.profile = await api.saveProfile(S.user.id, { display_name: v }); renderTop(); renderMain(); L.close(); toast('Name saved'); }
      catch (e) { toast('Couldn\'t save. Try again.'); }
    };
    if (api.preview) {
      $('#ts', L.body).onclick = () => { L.close(); showTitle(); };
      const rs = $('#rs', L.body); let armed = false;
      rs.onclick = async () => {
        if (!armed) { armed = true; rs.textContent = 'Tap again to reset'; return; }
        L.close(); await api.reset(); S.user = null; await enterApp({ id: 'preview', email: 'Preview mode' }); toast('Sample data reset');
      };
    } else {
      $('#who', L.body).textContent = S.user.email || '';
      $('#so', L.body).onclick = async () => { L.close(); await api.signOut(); };
    }
  }

  // ---------- install as an app ----------
  let installEvt = null;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  function renderInstall(box) {
    if (standalone()) { box.innerHTML = `<p class="hnote" style="margin:0">ScreenVault is installed on this device.</p>`; return; }
    if (installEvt) {
      box.innerHTML = `<button class="btn wide" id="instBtn">${ICON.down} Install ScreenVault</button>`;
      $('#instBtn', box).onclick = async () => { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; if (r.outcome === 'accepted') toast('Installed'); renderInstall(box); };
      return;
    }
    box.innerHTML = isIOS()
      ? `<p class="hnote" style="margin:0">To install: open this page in Safari, tap the Share button, then <b style="color:var(--hi)">Add to Home Screen</b>.</p>`
      : `<p class="hnote" style="margin:0">To install: open your browser menu and choose <b style="color:var(--hi)">Install app</b> or <b style="color:var(--hi)">Add to Home screen</b>.</p>`;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

  // ---------- text size ----------
  const isLarge = () => document.documentElement.dataset.text === 'large';
  function setTextSize(v) { if (v === 'large') document.documentElement.dataset.text = 'large'; else delete document.documentElement.dataset.text; store.set('text', v); }
  setTextSize(store.get('text', 'normal'));

  // ---------- pull down on Home to refresh ----------
  (() => {
    const m = $('#main'), ind = document.createElement('div');
    ind.className = 'ptr'; ind.setAttribute('aria-hidden', 'true'); ind.innerHTML = logoSvg(34);
    $('#app').appendChild(ind);
    let y0 = null, pull = 0, busy = false;
    const place = () => { ind.style.top = ($('#top').offsetHeight - 46) + 'px'; };
    const show = (y, rot) => { ind.style.transform = `translate(-50%,${y}px) rotate(${rot}deg)`; ind.style.opacity = Math.min(1, y / 40); };
    m.addEventListener('touchstart', e => { if (busy || S.view !== 'home' || m.scrollTop > 0 || layers.length) return; y0 = e.touches[0].clientY; pull = 0; place(); ind.classList.remove('spin2', 'back'); }, { passive: true });
    m.addEventListener('touchmove', e => {
      if (y0 === null) return;
      const d = e.touches[0].clientY - y0;
      if (d <= 0 || m.scrollTop > 0) { if (pull) { pull = 0; show(0, 0); } return; }
      e.preventDefault();
      pull = Math.min(110, d * .5);
      show(pull, pull * 3.2); ind.classList.toggle('ready', pull > 68);
    }, { passive: false });
    const end = async () => {
      if (y0 === null) return; y0 = null;
      if (pull > 68) {
        busy = true; ind.classList.add('back', 'spin2'); show(58, 0);
        try { navigator.vibrate && navigator.vibrate(10); } catch (e) {}
        await Promise.all([S.htype === 'movie' ? loadMovies(true) : S.htype === 'anime' ? loadAnime(true) : loadPopular(true), S.htype === 'all' ? Promise.all([loadMovies(true), loadAnime(true)]) : null, loadAiring(true)]);
        busy = false; ind.classList.remove('spin2'); show(0, 0); toast('Home is up to date');
      } else { ind.classList.add('back'); show(0, 0); }
      pull = 0; ind.classList.remove('ready');
    };
    m.addEventListener('touchend', end); m.addEventListener('touchcancel', end);
  })();

  // ---------- one-time tips ----------
  function openTips() {
    const L = openLayer('Quick tips', { card: true });
    const tips = [[ICON.star, 'Hold any poster', 'to rate it fast without opening it.'], [ICON.plus || ICON.bookmark, 'Hold the blue +', 'for Quick log and Add to watchlist.'], [ICON.down, 'Swipe sheets down', 'or use your back button to close them.'], [ICON.redo, 'Pull down on Home', 'to refresh trending and airing shows.'], [ICON.vs, 'Head-to-head', 'ranking lives in Saved, Lists. Pick between two and your list builds itself.']];
    L.body.innerHTML = `<div class="tips">${tips.map(([ic, a, b]) => `<div class="tip"><span class="tic">${ic}</span><p><b>${a}</b> ${b}</p></div>`).join('')}</div>
      <div class="frow"><button class="btn blue" id="gotit">Got it</button></div>`;
    $('#gotit', L.body).onclick = () => L.close();
    store.set('tips1', true);
  }

  // ---------- global clicks ----------
  $('#nav').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) setView(b.dataset.go); });
  $('#main').addEventListener('input', e => { if (e.target.id === 'dq') { S.df.q = e.target.value; updDiaryList(); } });
  $('#main').addEventListener('change', e => {
    const m = { dy: 'year', dr: 'rating', dg: 'genre' }[e.target.id];
    if (m) { S.df[m] = e.target.value; updDiaryList(); }
  });
  $('#main').addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('hcard')) { e.preventDefault(); const s = reg.get(e.target.dataset.show); if (s) openShow(s); }
  });
  function runSearch(q) { const i = $('#q'); if (!i) return; i.value = q; i.dispatchEvent(new Event('input')); }
  function addRecent(q) { q = q.trim(); if (q.length < 2) return; S.recent = [q, ...S.recent.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8); store.set('recent', S.recent); }
  $('#main').addEventListener('click', e => {
    const ht = e.target.closest('[data-htype]'); if (ht) { if (S.htype !== ht.dataset.htype) { S.htype = ht.dataset.htype; store.set('htype', S.htype); renderMain(true); $('#main').scrollTop = 0; } return; }
    if (e.target.closest('#gear2')) return openSettings();
    const ck = e.target.closest('[data-ptop],[data-prate],[data-pstats]');
    if (ck) {
      const k = ck.dataset.ptop ? 'top' : ck.dataset.prate ? 'rate' : 'stats', v = ck.dataset.ptop || ck.dataset.prate || ck.dataset.pstats;
      if (S.pv[k] !== v) { S.pv[k] = v; store.set('pv-' + k, v); swapCard(ck, k); }
      return;
    }
    const vm = e.target.closest('[data-vm]'); if (vm) { const [k, v] = vm.dataset.vm.split(':'); S.vm[k] = v; store.set('vm-' + k, v); return renderMain(); }
    const shf = e.target.closest('[data-shuffle]');
    if (shf) { pickForMe(shf); return; }
    const fi = e.target.closest('.fi'); if (fi && !fi.classList.contains('cur')) { centerFlow(fi, true); return; }
    const fl = e.target.closest('[data-flog]'); if (fl) { const s = reg.get(fl.dataset.flog); if (s) openLog(s); return; }
    const fo = e.target.closest('[data-fopen]'); if (fo) { const s = reg.get(fo.dataset.fopen); if (s) openShow(s, $('.fi.cur')); return; }
    const rk = e.target.closest('[data-ranked]'); if (rk) return openRanked(rk.dataset.ranked);
    const rm = e.target.closest('[data-rankmore]'); if (rm) return rankMore(rm.dataset.rankmore);
    const tz = e.target.closest('[data-tiers]'); if (tz) return openTierList(tz.dataset.tiers);
    const li = e.target.closest('[data-list]'); if (li) return openList(li.dataset.list);
    if (e.target.closest('#newList,#newList2')) return openNewList();
    if (e.target.closest('#newTier,#newTier2')) return openNewTier();
    const du = e.target.closest('[data-duel]'); if (du) return pickDuel(+du.dataset.duel);
    const cv = e.target.closest('[data-comm]'); if (cv) return voteComm(+cv.dataset.comm);
    if (e.target.closest('#duelMore')) return bonusDuel();
    const so = e.target.closest('[data-sort]'); if (so) { const [k, v] = so.dataset.sort.split(':'); S.sort[k] = v; store.set('sort-' + k, v); return renderMain(); }
    const ge = e.target.closest('[data-gen]'); if (ge) { const i = ge.dataset.gen.indexOf(':'); S.gen[ge.dataset.gen.slice(0, i)] = ge.dataset.gen.slice(i + 1); return renderMain(); }
    if (e.target.closest('#dclear')) { S.df = { q: '', year: 'all', rating: 'all', genre: 'all' }; return renderMain(); }
    const rc = e.target.closest('[data-recent]'); if (rc) return runSearch(rc.dataset.recent);
    if (e.target.closest('#clrRecent')) { S.recent = []; store.set('recent', []); return renderMain(); }
    if (S.view === 'add' && S.q.trim() && e.target.closest('[data-show]')) addRecent(S.q);
    const hb = e.target.closest('[data-hlog],[data-hwatch]');
    if (hb) {
      e.stopPropagation();
      (async () => {
        let sh = reg.get(hb.dataset.hlog || hb.dataset.hwatch); if (!sh) return;
        if (hb.classList.contains('busy')) return;
        hb.classList.add('busy'); hb.setAttribute('aria-busy', 'true');
        sh = await resolveTmdb(sh); reg.set(sh.key, sh);
        hb.classList.remove('busy'); hb.removeAttribute('aria-busy');
        if (hb.dataset.hlog) openLog(sh);
        else if (onWatch(sh.key)) toast('Already on your watchlist');
        else toggleWatch(sh);
      })();
      return;
    }
    const sl = e.target.closest('[data-slot]'); if (sl) return openSlot(+sl.dataset.slot);
    if (e.target.closest('#avBtn')) return $('#avatarFile').click();
    const en = e.target.closest('[data-entry]');
    if (en) { const ent = S.diary.find(x => x.id === en.dataset.entry); if (ent) openLog(ent.show, ent); return; }
    const sh = e.target.closest('[data-show]'); if (sh) { const s = reg.get(sh.dataset.show); if (s) openShow(s, sh); }
  });

  bindLongPress($('#main'), '.pc[data-show],.fi.cur[data-show]', async el => { let sh = reg.get(el.dataset.show); if (!sh) return; if (sh.tmdbId) sh = await resolveTmdb(sh); openQuickRate(sh); });
  bindLongPress($('#nav'), '[data-go=add]', () => openQuickMenu());

  // ---------- title / sign-in ----------
  let signUpMode = false;
  $('#tlogo').innerHTML = logoSvg(112);
  function fillWall() {
    const posters = (S.popular || []).map(s => s.poster).filter(Boolean);
    const cells = Array.from({ length: 36 }, (_, i) => posters.length ? posters[i % posters.length] : '');
    $('#wall').innerHTML = cells.map(u => `<div${u ? ` style="background-image:url('${esc(u)}')"` : ''}></div>`).join('');
  }
  function showTitle(msg) {
    closeAll(); fillWall();
    const t = $('#title'); t.hidden = false;
    [...t.querySelectorAll('.tlogo .ticks,.tlogo .play,.tname,.ttag,.tform')].forEach(el => { el.style.animation = 'none'; void el.getBoundingClientRect(); el.style.animation = ''; });
    $('#loginErr').className = msg ? 'err ok' : 'err'; $('#loginErr').textContent = msg || '';
    $('#loginBtn').textContent = api && api.preview ? 'Enter ScreenVault' : (signUpMode ? 'Create account' : 'Sign in');
    $('#loginForm').classList.toggle('preview', !!(api && api.preview));
    $('#modeBtn').hidden = !!(api && api.preview);
  }
  function hideTitle() { $('#title').hidden = true; }
  $('#modeBtn').onclick = () => {
    signUpMode = !signUpMode;
    $('#loginBtn').textContent = signUpMode ? 'Create account' : 'Sign in';
    $('#modeBtn').textContent = signUpMode ? 'Have an account? Sign in' : 'New here? Create an account';
    $('#pw').autocomplete = signUpMode ? 'new-password' : 'current-password';
    $('#loginErr').textContent = '';
  };
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (api.preview) { hideTitle(); return; }
    const em = $('#em').value.trim(), pw = $('#pw').value, err = $('#loginErr'), btn = $('#loginBtn');
    err.className = 'err';
    if (!em || pw.length < 6) { err.textContent = 'Enter your email and a password of at least 6 characters.'; return; }
    btn.disabled = true;
    try {
      if (signUpMode) {
        const live = await api.signUp(em, pw);
        if (!live) { $('#modeBtn').click(); err.className = 'err ok'; err.textContent = 'Check your email and tap the confirm link, then sign in here.'; }
      } else await api.signIn(em, pw);
    } catch (ex) { err.textContent = ex && ex.message ? ex.message : 'Something went wrong. Try again.'; }
    btn.disabled = false;
  });

  // ---------- boot ----------
  let entering = false;
  async function enterApp(u) {
    if (entering || (S.user && S.user.id === u.id)) return;
    entering = true;
    hideTitle(); $('#app').hidden = false;
    $('#main').innerHTML = '<div class="spin"></div>';
    try {
      const d = await api.loadAll(u);
      Object.assign(S, { user: u, profile: d.profile, diary: d.diary, watch: d.watch, favs: d.favs, eps: d.eps || [] });
      sortDiary();
      S.airing = null; S.mins = null;
      setView(S.view);
      loadAiring(); loadHours();
      if (!store.get('tips1', false)) setTimeout(() => { if (!layers.length && $('#title').hidden) openTips(); }, 900);
    } catch (e) {
      $('#main').innerHTML = `<p class="msg">Couldn't load your vault. Check that setup.sql ran in Supabase, then reload.</p>`;
    }
    entering = false;
  }
  // Home data from TMDB: trending this week (hero), trending today (Top 10), popular per genre (rows). Cached 3 hours.
  async function loadPopular(force) {
    const c = force ? null : cache.get('home3', 3 * 3600e3);
    if (c) { S.popular = c.week; S.top10 = c.day; S.grows = c.rows; }
    else {
      const key = `api_key=${CFG.tmdbKey}`;
      const rowsUrl = id => `${TMDB}/discover/tv?${key}&with_genres=${id}&without_genres=10763,10764,10767&sort_by=popularity.desc&vote_count.gte=150&include_adult=false`;
      const res = await Promise.allSettled([getJSON(`${TMDB}/trending/tv/week?${key}`), getJSON(`${TMDB}/trending/tv/day?${key}`), ...GENRE_ROWS.map(([id]) => getJSON(rowsUrl(id)))]);
      const list = r => r.status === 'fulfilled' ? r.value.results.filter(t => t.poster_path).map(fromTmdb) : null;
      S.popular = list(res[0]); S.top10 = list(res[1]); S.top10 = S.top10 ? S.top10.slice(0, 10) : [];
      S.grows = GENRE_ROWS.map(([id, name], i) => ({ id, name, list: (list(res[i + 2]) || []).slice(0, 15) }));
      if (!S.popular) { S.popErr = true; S.popular = null; }
      else if (res.every(r => r.status === 'fulfilled')) cache.set('home3', { week: S.popular, day: S.top10, rows: S.grows });
    }
    if (!$('#title').hidden) fillWall();
    if ((S.view === 'home' || (S.view === 'add' && S.results === null)) && S.user) renderMain();
  }
  async function boot() {
    try { api = window.__SV_MOCK__ || (CFG.preview ? previewBackend() : sbBackend()); }
    catch (e) { document.body.innerHTML = '<p class="msg">ScreenVault couldn\'t start. Check your connection and reload.</p>'; return; }
    loadPopular(); loadMovies(); loadAnime();
    api.onAuth(u => { if (u) enterApp(u); else if (S.user) { S.user = null; $('#app').hidden = true; showTitle(); } });
    const u = await api.session();
    if (u) enterApp(u); else showTitle();
  }
  boot();
}
