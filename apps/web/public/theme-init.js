/* Pre-paint theme/mode bootstrapper loaded synchronously before first paint (external script for strict CSP). */
try {
  var t = localStorage.getItem('theme');
  var d = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (d) document.documentElement.classList.add('dark');
  var tm = localStorage.getItem('team');
  var bars = {
    none: ['#127688', '#1f6d7c'],
    mystic: ['#1d63c4', '#1b4f9c'],
    valor: ['#cc2f3b', '#a82435'],
    instinct: ['#9a5f00', '#9a6508'],
    rocket: ['#31224a', '#4d1f7a'],
    sakura: ['#c43b78', '#9c2b63'],
    forest: ['#176b49', '#1a5c41'],
    oled: ['#262c36', '#0c111d'],
    sinnoh: ['#142b64', '#090e1f'],
    unova: ['#1b1d28', '#040710'],
    gameboy: ['#306230', '#061a0e'],
    missingno: ['#1a1c26', '#150d22'],
    deoxys: ['#065f46', '#0d2638'],
    caterpie: ['#1b4d16', '#0b2213'],
    holo: ['#181b28', '#07080d'],
    hooh: ['#121c3b', '#070b18']
  };
  var un = [];
  try { un = JSON.parse(localStorage.getItem('unlocked-teams') || '[]'); } catch (e) {}
  if (!Array.isArray(un)) un = [];
  if (localStorage.getItem('team-random-favs') === '1' && !sessionStorage.getItem('team-random-rolled')) {
    var favs = JSON.parse(localStorage.getItem('favorite-teams') || '[]');
    if (!Array.isArray(favs)) favs = [];
    var std = ['none', 'mystic', 'valor', 'instinct', 'sakura', 'forest', 'oled'];
    var open = std.concat(un.filter(function (f) { return f !== 'holo' && bars[f]; }));
    var pool = favs.filter(function (f) { return open.indexOf(f) >= 0; });
    if (!pool.length) pool = open;
    var others = pool.filter(function (f) { return f !== (tm || 'none'); });
    var from = others.length ? others : pool;
    if (from.length) {
      tm = from[Math.floor(Math.random() * from.length)];
      localStorage.setItem('team', tm);
      sessionStorage.setItem('team-random-rolled', '1');
    }
  }
  if (tm && tm !== 'none' && bars[tm]) document.documentElement.dataset.team = tm;
  if (tm === 'deoxys') {
    var df = localStorage.getItem('deoxys-form') || 'auto';
    var p = location.pathname;
    var rf = df === 'normal' || df === 'attack' || df === 'defense' || df === 'speed' ? df
      : p.indexOf('/pvp') === 0 ? 'defense'
      : (p.indexOf('/lists') === 0 || p.indexOf('/s/') === 0) ? 'attack'
      : (p.indexOf('/game') === 0 || p.indexOf('/friends') === 0) ? 'speed'
      : 'normal';
    document.documentElement.dataset.deoxysForm = rf;
  }
  if (tm === 'sinnoh') {
    var sp = localStorage.getItem('sinnoh-pole') || 'auto';
    if (sp === 'snowpoint') sp = 'lakes';
    var p2 = location.pathname;
    var rp = (sp === 'creation' || sp === 'distortion' || sp === 'eclipse' || sp === 'aura' || sp === 'lakes') ? sp
      : (p2.indexOf('/lists') === 0 || p2.indexOf('/s/') === 0) ? 'lakes'
      : p2.indexOf('/game') === 0 ? 'distortion'
      : p2.indexOf('/pvp') === 0 ? 'aura'
      : (p2.indexOf('/friends') === 0 || p2.indexOf('/me') === 0 || p2.indexOf('/about') === 0 || p2.indexOf('/notifications') === 0 || p2.indexOf('/admin') === 0) ? 'eclipse'
      : 'creation';
    document.documentElement.dataset.sinnohPole = rp;
    var spBars = {
      creation: ['#142b64', '#090e1f'],
      distortion: ['#2a1226', '#020203'],
      eclipse: ['#3c1e58', '#080b18'],
      aura: ['#0c2848', '#0b0e16'],
      lakes: ['#0c3b5e', '#051120']
    };
    bars.sinnoh = spBars[rp];
  }
  if (tm === 'unova') {
    var up = localStorage.getItem('unova-pole') || 'auto';
    var p3 = location.pathname;
    var ru = (up === 'tao' || up === 'plasma' || up === 'swords' || up === 'forces' || up === 'mythicals') ? up
      : p3.indexOf('/pvp') === 0 ? 'plasma'
      : (p3.indexOf('/lists') === 0 || p3.indexOf('/s/') === 0) ? 'swords'
      : p3.indexOf('/game') === 0 ? 'forces'
      : (p3.indexOf('/friends') === 0 || p3.indexOf('/me') === 0 || p3.indexOf('/about') === 0 || p3.indexOf('/notifications') === 0 || p3.indexOf('/admin') === 0) ? 'mythicals'
      : 'tao';
    document.documentElement.dataset.unovaPole = ru;
    var us = localStorage.getItem('unova-season') || 'auto';
    var seasons = ['spring', 'summer', 'autumn', 'winter'];
    document.documentElement.dataset.unovaSeason = seasons.indexOf(us) >= 0 ? us : seasons[new Date().getMonth() % 4];
    var upBars = {
      tao: ['#1b1d28', '#040710'],
      plasma: ['#0d2b22', '#060a14'],
      swords: ['#0c3032', '#06121c'],
      forces: ['#14332a', '#070e1c'],
      mythicals: ['#42200a', '#0a0714']
    };
    bars.unova = upBars[ru];
  }
  var pair = bars[tm] || bars.none;
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', d ? pair[1] : pair[0]);
} catch (e) {}
