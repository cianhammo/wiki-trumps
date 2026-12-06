/* Wikipedia Games. Plain JS, no build step.
   The pure game logic lives in Core and is exported for node tests
   (module.exports when loaded with require). The UI below only runs in a browser. */
(function () {
  'use strict';

  /* ================================================================
     Core: pure functions (no DOM, no storage, no clock unless passed)
     ================================================================ */
  var Core = (function () {
    var PROPS = [
      { k: 'views', label: 'Monthly pageviews', short: 'Pageviews' },
      { k: 'langs', label: 'Language editions', short: 'Languages' },
      { k: 'words', label: 'English article length (words)', short: 'Words' },
      { k: 'refs', label: 'References', short: 'References' },
      { k: 'imgs', label: 'Images', short: 'Images' },
      { k: 'inlinks', label: 'Incoming links', short: 'Incoming links' },
      { k: 'editors', label: 'Unique editors', short: 'Editors' },
      { k: 'combined', label: 'Combined length, all languages (est.)', short: 'Combined length' }
    ];
    var PROP_KEYS = PROPS.map(function (p) { return p.k; });
    var BIG_LANGS = ['de', 'fr', 'es', 'ja', 'ru', 'it', 'zh', 'pt'];
    var GAME_NAMES = { guess: 'Guess the Language', trumps: 'Top Trumps', higher: 'Higher or Lower' };
    var CATEGORIES = ['History', 'Politics', 'Music and film', 'Sport', 'Science and tech',
      'Arts and letters', 'Places', 'Events', 'Stories and games', 'Animals', 'Culture and food'];

    function propByKey(k) {
      for (var i = 0; i < PROPS.length; i++) if (PROPS[i].k === k) return PROPS[i];
      return null;
    }

    function isNum(v) { return typeof v === 'number' && isFinite(v); }

    /* ---------- seeded PRNG ---------- */
    function hashStr(s) {
      s = String(s);
      var h = 2166136261 >>> 0;
      for (var i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
      h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 16;
      return h >>> 0;
    }
    function mulberry32(a) {
      return function () {
        a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    function rngFor(seed) { return mulberry32(hashStr(seed)); }
    function shuffle(arr, rng) {
      var a = arr.slice();
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    }

    /* ---------- dates (local parts only, never toISOString) ---------- */
    function pad2(n) { return (n < 10 ? '0' : '') + n; }
    function localDateStr(d) {
      d = d || new Date();
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    function shiftDateStr(s, days) {
      var p = String(s).split('-').map(Number);
      return localDateStr(new Date(p[0], p[1] - 1, p[2] + days));
    }

    /* ---------- seeds ---------- */
    function dailySeed(game, date, extra) {
      return 'daily|' + date + '|' + game + (extra != null ? '|' + extra : '');
    }

    /* ---------- number formatting ---------- */
    function formatNum(n) {
      if (!isNum(n)) return '–';
      var neg = n < 0; n = Math.round(Math.abs(n));
      var s = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return (neg ? '-' : '') + s;
    }
    function compactNum(n) {
      if (!isNum(n)) return '–';
      var a = Math.abs(n), sign = n < 0 ? '-' : '';
      var units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
      for (var i = 0; i < units.length; i++) {
        if (a >= units[i][0]) {
          var v = a / units[i][0];
          var str = v >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
          if (str === '1000' && i > 0) { str = '1'; return sign + str + units[i - 1][1]; }
          return sign + str + units[i][1];
        }
      }
      return sign + String(Math.round(a));
    }
    function formatBytes(b) {
      if (b < 1024) return b + ' B';
      if (b < 1024 * 1024) return Math.round(b / 1024) + ' KB';
      return (b / 1024 / 1024).toFixed(1) + ' MB';
    }

    /* ---------- dataset preparation ---------- */
    function prepareData(raw) {
      if (!raw || !Array.isArray(raw.topics)) throw new Error('topics.json has no topics list');
      var topics = [];
      raw.topics.forEach(function (t) {
        if (!t || typeof t.t !== 'string' || !t.t) return;
        var s = t.s && typeof t.s === 'object' ? t.s : {};
        var stats = {};
        PROP_KEYS.forEach(function (k) { stats[k] = isNum(s[k]) ? s[k] : null; });
        var L = [];
        if (t.L && typeof t.L === 'object') {
          Object.keys(t.L).forEach(function (code, order) {
            var v = t.L[code];
            if (isNum(v) && v > 0 && /^[a-z][a-z0-9-]*$/.test(code)) L.push([code, v, order]);
          });
          // stable: by value desc, then by original key order (first key wins a tie)
          L.sort(function (a, b) { return b[1] - a[1] || a[2] - b[2]; });
          L = L.map(function (e) { return [e[0], e[1]]; });
        }
        topics.push({
          _i: topics.length,
          id: String(t.id || ''),
          t: t.t,
          d: typeof t.d === 'string' ? t.d : '',
          c: typeof t.c === 'string' ? t.c : '',
          img: t.img && typeof t.img === 'object' ? t.img : null,
          sl: t.sl && typeof t.sl === 'object' ? t.sl : {},
          s: stats,
          L: L,
          g: t.g === true
        });
      });
      return {
        version: raw.version || '',
        period: raw.period || '',
        langs: raw.langs && typeof raw.langs === 'object' ? raw.langs : {},
        topics: topics
      };
    }

    /* ---------- Guess the Language ---------- */
    // Options for one topic, or null if it cannot make a fair question.
    function guessOptions(topic, rng) {
      var L = topic.L;
      if (!L || L.length < 4) return null;
      var win = L[0][0], wv = L[0][1];
      var lim = wv / 1.1;
      function ok(e) { return e[0] !== win && e[1] <= lim; }
      var picks = [];
      var bigs = L.filter(function (e) { return BIG_LANGS.indexOf(e[0]) >= 0 && ok(e); });
      if (bigs.length) picks.push(bigs[Math.floor(rng() * bigs.length)][0]);
      var pool = shuffle(L.slice(1, 8).filter(ok).map(function (e) { return e[0]; })
        .filter(function (c) { return picks.indexOf(c) < 0; }), rng);
      while (picks.length < 3 && pool.length) picks.push(pool.shift());
      if (picks.length < 3) {
        var extra = L.slice(8).filter(ok).map(function (e) { return e[0]; })
          .filter(function (c) { return picks.indexOf(c) < 0; });
        while (picks.length < 3 && extra.length) picks.push(extra.shift());
      }
      if (picks.length < 3) return null;
      return { options: shuffle([win].concat(picks), rng), correct: win };
    }
    function zeroRng() { return 0; }

    function buildGuessQuestions(topics, seed, n) {
      n = n || 10;
      var rng = rngFor(seed + '|pick');
      var elig = shuffle(topics.filter(function (t) {
        return t.g && guessOptions(t, zeroRng) !== null;
      }), rng);
      var chosen = [], used = {}, winCount = {}, catCount = {};
      for (var cap = 1; cap <= n && chosen.length < n; cap++) {
        for (var i = 0; i < elig.length && chosen.length < n; i++) {
          var t = elig[i];
          if (used[t._i]) continue;
          var w = t.L[0][0];
          if ((winCount[w] || 0) >= 2) continue;
          if ((catCount[t.c] || 0) >= cap) continue;
          used[t._i] = true;
          winCount[w] = (winCount[w] || 0) + 1;
          catCount[t.c] = (catCount[t.c] || 0) + 1;
          chosen.push(t);
        }
      }
      var orng = rngFor(seed + '|options');
      return chosen.map(function (t) {
        var q = guessOptions(t, orng);
        return { topic: t, options: q.options, correct: q.correct };
      });
    }

    function newGuessGame(topics, seed) {
      return { game: 'guess', seed: seed, questions: buildGuessQuestions(topics, seed, 10), answers: [] };
    }
    function guessAnswer(st, code) {
      var q = st.questions[st.answers.length];
      if (!q || q.options.indexOf(code) < 0) return null;
      var a = { code: code, correct: code === q.correct };
      st.answers.push(a);
      return a;
    }
    function guessDone(st) { return st.answers.length >= st.questions.length; }
    function guessScore(st) { return st.answers.filter(function (a) { return a.correct; }).length; }

    /* ---------- Top Trumps ---------- */
    function compareVals(a, b) {
      if (!isNum(a) || !isNum(b)) return null;
      return a > b ? 'win' : a < b ? 'loss' : 'draw';
    }
    function trumpsAvailable(cycle) {
      var av = PROP_KEYS.filter(function (k) { return cycle.indexOf(k) < 0; });
      return av.length ? av : PROP_KEYS.slice();
    }
    // Lower tier = better pair. 99 = does not qualify.
    // Tier 0: all available values present, different categories. 1: same category.
    // Tier 2/3: some available value missing (that property cannot be picked this round).
    function pairTier(a, b, available) {
      var wins = 0, comparable = 0, allPresent = true;
      for (var i = 0; i < available.length; i++) {
        var k = available[i], r = compareVals(a.s[k], b.s[k]);
        if (r === null) { allPresent = false; continue; }
        comparable++;
        if (r === 'win') wins++;
      }
      if (wins === 0) return 99;
      if (comparable >= 2) {
        if (wins === comparable) return 99;
      } else {
        // Only one pickable property: it must be winnable, and the player card must
        // still not win on every property it can be compared on.
        var w8 = 0, c8 = 0;
        PROP_KEYS.forEach(function (k) {
          var r2 = compareVals(a.s[k], b.s[k]);
          if (r2 !== null) { c8++; if (r2 === 'win') w8++; }
        });
        if (w8 === c8) return 99;
        if (available.length > 1) return 99; // several available but only one comparable: too thin
      }
      var diffCat = a.c !== b.c;
      if (allPresent) return diffCat ? 0 : 1;
      return diffCat ? 2 : 3;
    }
    function pickTrumpsPair(topics, rng, available, usedIdx) {
      var pool = topics.filter(function (t) { return !usedIdx[t._i]; });
      if (pool.length < 2) return null;
      var best = null, bestTier = 99;
      for (var n = 0; n < 6000; n++) {
        var a = pool[Math.floor(rng() * pool.length)];
        var b = pool[Math.floor(rng() * pool.length)];
        if (a === b) continue;
        var tier = pairTier(a, b, available);
        if (tier < bestTier) {
          best = { player: a, opp: b }; bestTier = tier;
          if (tier === 0) break;
        }
      }
      if (bestTier > 0) {
        // Sampling found no ideal pair: scan every ordered pair in a seeded order so a
        // qualifying pair is found whenever one exists. Rare, so the cost is acceptable.
        var order = shuffle(pool, rng);
        outer:
        for (var i = 0; i < order.length; i++) {
          for (var j = 0; j < order.length; j++) {
            if (i === j) continue;
            var t2 = pairTier(order[i], order[j], available);
            if (t2 < bestTier) {
              best = { player: order[i], opp: order[j] }; bestTier = t2;
              if (t2 === 0) break outer;
            }
          }
        }
      }
      if (!best) return null;
      best.tier = bestTier;
      return best;
    }
    function newTrumpsGame(topics, seed) {
      var st = { game: 'trumps', seed: seed, topics: topics, rounds: [], cycle: [], usedIdx: {}, cur: null, n: 10, stuck: false };
      trumpsNextRound(st);
      return st;
    }
    function trumpsNextRound(st) {
      st.cur = null;
      if (st.rounds.length >= st.n) return null;
      var available = trumpsAvailable(st.cycle);
      var rng = rngFor(st.seed + '|r' + st.rounds.length);
      var pair = pickTrumpsPair(st.topics, rng, available, st.usedIdx);
      if (!pair) { st.stuck = true; return null; }
      st.usedIdx[pair.player._i] = true;
      st.usedIdx[pair.opp._i] = true;
      // pickable = available and comparable for this pair
      var pickable = available.filter(function (k) { return compareVals(pair.player.s[k], pair.opp.s[k]) !== null; });
      st.cur = { player: pair.player, opp: pair.opp, available: available, pickable: pickable, tier: pair.tier };
      return st.cur;
    }
    function trumpsPlay(st, k) {
      var c = st.cur;
      if (!c || c.pickable.indexOf(k) < 0) return null;
      var pv = c.player.s[k], ov = c.opp.s[k];
      var r = { player: c.player, opp: c.opp, k: k, pv: pv, ov: ov, outcome: compareVals(pv, ov) };
      st.rounds.push(r);
      st.cycle.push(k);
      // Refill once only one property is left, so no round is a forced single choice.
      if (st.cycle.length >= PROP_KEYS.length - 1) st.cycle = [];
      st.cur = null;
      return r;
    }
    function trumpsDone(st) { return st.rounds.length >= st.n || (st.stuck && !st.cur); }
    function trumpsTally(st) {
      var t = { w: 0, d: 0, l: 0 };
      st.rounds.forEach(function (r) { if (r.outcome === 'win') t.w++; else if (r.outcome === 'draw') t.d++; else t.l++; });
      return t;
    }

    /* ---------- Higher or Lower ---------- */
    function newHigherGame(topics, prop, seed) {
      var deck = shuffle(topics.filter(function (t) { return isNum(t.s[prop]); }), rngFor(seed));
      var st = { game: 'higher', prop: prop, seed: seed, deck: deck, next: 1, cur: deck[0] || null,
        challenger: null, streak: 0, over: false, won: false, history: [] };
      if (!st.cur) { st.over = true; return st; }
      higherAdvance(st);
      if (!st.challenger) { st.over = true; st.won = true; }
      return st;
    }
    // Next challenger: first unseen card whose value differs from the current one.
    // Skipped cards are swapped back so they stay unseen.
    function higherAdvance(st) {
      var cv = st.cur.s[st.prop];
      st.challenger = null;
      for (var k = st.next; k < st.deck.length; k++) {
        if (st.deck[k].s[st.prop] !== cv) {
          var t = st.deck[k]; st.deck[k] = st.deck[st.next]; st.deck[st.next] = t;
          st.challenger = st.deck[st.next];
          st.next++;
          return st.challenger;
        }
      }
      return null;
    }
    function higherGuess(st, dir) {
      if (st.over || !st.challenger || (dir !== 'higher' && dir !== 'lower')) return null;
      var cv = st.cur.s[st.prop], nv = st.challenger.s[st.prop];
      var correct = dir === 'higher' ? nv > cv : nv < cv;
      var r = { cur: st.cur, challenger: st.challenger, dir: dir, cv: cv, nv: nv, correct: correct };
      st.history.push(r);
      if (correct) {
        st.streak++;
        st.cur = st.challenger;
        higherAdvance(st);
        if (!st.challenger) { st.over = true; st.won = true; }
      } else {
        st.over = true;
      }
      return r;
    }

    /* ---------- share text ---------- */
    var SQUARES = { w: '🟩', l: '🟥', d: '⬜' };
    function marksToSquares(marks, cap) {
      cap = cap || 30;
      var s = '';
      var arr = String(marks).split('');
      for (var i = 0; i < Math.min(arr.length, cap); i++) s += SQUARES[arr[i]] || '';
      if (arr.length > cap) s += ' +' + (arr.length - cap);
      return s;
    }
    // r: { game, mode: 'daily'|'unlimited', date, scoreLine, marks: 'wwld...', extra?, url }
    function shareText(r) {
      var lines = [];
      lines.push('Wikipedia Games: ' + GAME_NAMES[r.game] + (r.extra ? ' (' + r.extra + ')' : ''));
      lines.push((r.mode === 'daily' ? r.date : 'Unlimited') + ', ' + r.scoreLine);
      var sq = marksToSquares(r.marks || '');
      if (sq) lines.push(sq);
      if (r.url) lines.push(r.url);
      return lines.join('\n');
    }

    /* ---------- local stats (storage passed in) ---------- */
    var STORE_KEY = 'wikipedia-games:v1';
    function emptyStore() {
      return {
        v: 1,
        played: { guess: 0, trumps: 0, higher: 0 },
        best: { guess: null, trumps: null, higher: {} },
        streak: { guess: { last: null, cur: 0, best: 0 }, trumps: { last: null, cur: 0, best: 0 }, higher: { last: null, cur: 0, best: 0 } },
        daily: {}
      };
    }
    function normStore(o) {
      var e = emptyStore();
      if (!o || typeof o !== 'object' || o.v !== 1) return e;
      ['guess', 'trumps', 'higher'].forEach(function (g) {
        if (o.played && isNum(o.played[g])) e.played[g] = o.played[g];
        if (o.streak && o.streak[g] && typeof o.streak[g] === 'object') {
          var s = o.streak[g];
          e.streak[g] = { last: typeof s.last === 'string' ? s.last : null, cur: isNum(s.cur) ? s.cur : 0, best: isNum(s.best) ? s.best : 0 };
        }
      });
      if (o.best) {
        if (isNum(o.best.guess)) e.best.guess = o.best.guess;
        if (isNum(o.best.trumps)) e.best.trumps = o.best.trumps;
        if (o.best.higher && typeof o.best.higher === 'object') {
          PROP_KEYS.forEach(function (k) { if (isNum(o.best.higher[k])) e.best.higher[k] = o.best.higher[k]; });
        }
      }
      if (o.daily && typeof o.daily === 'object') e.daily = o.daily;
      return e;
    }
    function updateStreak(s, date) {
      if (s.last === date) return s;
      var cur = s.last === shiftDateStr(date, -1) ? s.cur + 1 : 1;
      return { last: date, cur: cur, best: Math.max(s.best || 0, cur) };
    }
    function currentStreak(s, today) {
      if (!s || !s.last) return 0;
      return (s.last === today || s.last === shiftDateStr(today, -1)) ? s.cur : 0;
    }
    function dailyKey(game, date, prop) { return game + '|' + (prop ? prop + '|' : '') + date; }
    function pruneDaily(daily, today, keepDays) {
      var cutoff = shiftDateStr(today, -(keepDays || 40));
      var out = {};
      Object.keys(daily).forEach(function (k) {
        var d = k.slice(k.lastIndexOf('|') + 1);
        if (d >= cutoff) out[k] = daily[k];
      });
      return out;
    }

    /* ---------- misc helpers ---------- */
    function initials(title) {
      var stop = { the: 1, of: 1, a: 1, an: 1, and: 1, de: 1, la: 1, le: 1, von: 1, van: 1, da: 1 };
      var words = String(title).replace(/\(.*?\)/g, ' ').split(/[\s\-–.,:]+/).filter(Boolean);
      var sig = words.filter(function (w) { return !stop[w.toLowerCase()]; });
      if (!sig.length) sig = words;
      var out = sig.slice(0, 2).map(function (w) { return Array.from(w)[0] || ''; }).join('');
      return out.toUpperCase() || '?';
    }
    function categoryIndex(c) {
      var i = CATEGORIES.indexOf(c);
      return i >= 0 ? i : hashStr(c || '') % CATEGORIES.length;
    }
    function wikiUrl(code, title) {
      if (!/^[a-z][a-z0-9-]*$/.test(code) || !title) return null;
      var path = encodeURIComponent(String(title).replace(/ /g, '_'))
        .replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%2C/g, ',');
      return 'https://' + code + '.wikipedia.org/wiki/' + path;
    }
    function commonsUrl(file) {
      if (!file) return null;
      var f = String(file).replace(/^File:/i, '').replace(/ /g, '_');
      return 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(f);
    }
    // Only plain relative paths to own files. No schemes, no protocol-relative, no parent dirs.
    function safeImgSrc(src) {
      if (typeof src !== 'string' || !src) return null;
      if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.indexOf('//') === 0 || src.charAt(0) === '/' ||
          src.indexOf('..') >= 0 || src.indexOf('\\') >= 0) return null;
      return src;
    }

    return {
      PROPS: PROPS, PROP_KEYS: PROP_KEYS, BIG_LANGS: BIG_LANGS, GAME_NAMES: GAME_NAMES, CATEGORIES: CATEGORIES,
      propByKey: propByKey, isNum: isNum,
      hashStr: hashStr, mulberry32: mulberry32, rngFor: rngFor, shuffle: shuffle,
      localDateStr: localDateStr, shiftDateStr: shiftDateStr, dailySeed: dailySeed,
      formatNum: formatNum, compactNum: compactNum, formatBytes: formatBytes,
      prepareData: prepareData,
      guessOptions: guessOptions, buildGuessQuestions: buildGuessQuestions, newGuessGame: newGuessGame,
      guessAnswer: guessAnswer, guessDone: guessDone, guessScore: guessScore,
      compareVals: compareVals, trumpsAvailable: trumpsAvailable, pairTier: pairTier, pickTrumpsPair: pickTrumpsPair,
      newTrumpsGame: newTrumpsGame, trumpsNextRound: trumpsNextRound, trumpsPlay: trumpsPlay,
      trumpsDone: trumpsDone, trumpsTally: trumpsTally,
      newHigherGame: newHigherGame, higherAdvance: higherAdvance, higherGuess: higherGuess,
      marksToSquares: marksToSquares, shareText: shareText,
      STORE_KEY: STORE_KEY, emptyStore: emptyStore, normStore: normStore, updateStreak: updateStreak,
      currentStreak: currentStreak, dailyKey: dailyKey, pruneDaily: pruneDaily,
      initials: initials, categoryIndex: categoryIndex, wikiUrl: wikiUrl, commonsUrl: commonsUrl, safeImgSrc: safeImgSrc
    };
  })();

  if (typeof module === 'object' && module.exports) module.exports = Core;
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  /* ================================================================
     UI
     ================================================================ */
  var C = Core;
  // <html data-solo="trumps"> turns the site into a single-game page.
  var SOLO = document.documentElement.getAttribute('data-solo') || '';
  var GAMES = SOLO ? [SOLO] : ['guess', 'trumps', 'higher'];
  var ROUTES = { '': 1, guess: 1, trumps: 1, higher: 1, about: 1 };
  if (SOLO) { ROUTES = { '': 1, about: 1 }; ROUTES[SOLO] = 1; }
  var SITE_NAME = document.documentElement.getAttribute('data-site-name') || 'Wikipedia Games';
  var HOME_LABEL = SOLO ? 'Menu' : 'All games';
  var App = {
    data: null, topics: [], langs: {}, store: C.emptyStore(),
    pending: null,          // { game, mode } chosen on the home page
    higherMode: 'daily',
    keyHandler: null, timers: [], view: null
  };

  /* ---------- storage ---------- */
  function lsGet() {
    try { return window.localStorage; } catch (e) { return null; }
  }
  function loadStore() {
    var ls = lsGet();
    if (!ls) return C.emptyStore();
    try { return C.normStore(JSON.parse(ls.getItem(C.STORE_KEY) || 'null')); } catch (e) { return C.emptyStore(); }
  }
  function saveStore() {
    try { App.store.daily = C.pruneDaily(App.store.daily, today()); } catch (e) { /* keep */ }
    var ls = lsGet();
    if (!ls) return;
    try { ls.setItem(C.STORE_KEY, JSON.stringify(App.store)); } catch (e) { /* storage full or blocked */ }
  }

  /* ---------- small DOM helpers ---------- */
  function el(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = String(v);
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else if (k === 'css') Object.keys(v).forEach(function (p) { n.style.setProperty(p, v[p]); });
        else n.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) append(n, arguments[i]);
    return n;
  }
  function append(n, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(n, x); }); return; }
    n.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  function extLink(href, text, cls) {
    if (!href) return el('span', { class: cls, text: text });
    return el('a', { href: href, target: '_blank', rel: 'noopener', class: cls, text: text });
  }
  function today() { return C.localDateStr(new Date()); }
  function reducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function narrow() {
    try { return window.matchMedia('(max-width: 520px)').matches; } catch (e) { return false; }
  }
  function later(fn, ms) {
    var id = setTimeout(fn, reducedMotion() ? Math.min(ms, 60) : ms);
    App.timers.push(id);
    return id;
  }
  function clearTimers() { App.timers.forEach(clearTimeout); App.timers = []; }
  function langName(code) {
    var l = App.langs[code];
    return (l && l.name) ? String(l.name) : code;
  }
  function langNative(code) {
    var l = App.langs[code];
    return (l && l.native && l.native !== l.name) ? String(l.native) : '';
  }
  // Same format for both cards on a row: compact only for the big-number properties on phones.
  function fmtProp(k, n) {
    return narrow() && C.isNum(n) && (k === 'views' || k === 'combined' || Math.abs(n) >= 1e6) ? C.compactNum(n) : C.formatNum(n);
  }
  function fmtTight(n) { return narrow() && C.isNum(n) && Math.abs(n) >= 100000 ? C.compactNum(n) : C.formatNum(n); }
  function randomSeed() {
    try {
      var a = new Uint32Array(2); window.crypto.getRandomValues(a);
      return 'u' + a[0].toString(36) + a[1].toString(36);
    } catch (e) { return 'u' + Math.floor(Math.random() * 1e12).toString(36) + Date.now().toString(36); }
  }
  function siteUrl() { return String(location.href).split('#')[0]; }

  /* ---------- count-up ---------- */
  function countUp(node, to, fmt, ms) {
    fmt = fmt || C.formatNum;
    if (!C.isNum(to)) { node.textContent = '–'; return; }
    if (reducedMotion()) { node.textContent = fmt(to); return; }
    ms = ms || 900;
    var start = null;
    function step(ts) {
      if (!node.isConnected) return;
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / ms);
      var e = 1 - Math.pow(1 - p, 3);
      node.textContent = fmt(Math.round(to * e));
      if (p < 1) requestAnimationFrame(step);
    }
    node.textContent = fmt(0);
    requestAnimationFrame(step);
  }

  /* ---------- cards ---------- */
  function placeholder(topic) {
    return el('div', { class: 'ph cat-' + C.categoryIndex(topic.c), 'aria-hidden': 'true' },
      el('span', { class: 'ph-initials', text: C.initials(topic.t) }));
  }
  // Thumbnails ship in packs (img/packs/pNN.json: {id: data URI}) because artifact hosting caps
  // a version at 512 files. Each pack is fetched once, on first use.
  var packCache = {};
  function loadPack(path) {
    if (!packCache[path]) {
      packCache[path] = fetch(path).then(function (r) { return r.ok ? r.json() : {}; })
        .catch(function () { return {}; });
    }
    return packCache[path];
  }
  function cardMedia(topic) {
    var box = el('div', { class: 'card-media' });
    var src = topic.img && C.safeImgSrc(topic.img.src);
    if (src) {
      var img = el('img', { alt: '', decoding: 'async' });
      var fail = function () {
        if (img.parentNode) img.parentNode.replaceChild(placeholder(topic), img);
      };
      img.addEventListener('error', fail);
      var pk = C.safeImgSrc(topic.img.pk);
      if (pk) {
        loadPack(pk).then(function (pack) {
          var d = pack && pack[topic.id];
          if (typeof d === 'string' && /^data:image\/(jpeg|png|gif|webp);base64,[A-Za-z0-9+\/=]+$/.test(d)) img.src = d;
          else fail();
        });
      } else {
        img.src = src;
      }
      box.appendChild(img);
    } else {
      box.appendChild(placeholder(topic));
    }
    return box;
  }
  function credit(topic) {
    var im = topic.img;
    if (!im || !C.safeImgSrc(im.src)) return null;
    var bits = [];
    if (im.by) bits.push(String(im.by));
    if (im.lic) bits.push(String(im.lic));
    var label = 'Image: ' + (bits.join(', ') || 'Wikimedia Commons');
    var href = C.commonsUrl(im.file);
    var p = el('p', { class: 'credit' });
    if (href) {
      var a = extLink(href, label, 'credit-link');
      a.setAttribute('title', label + ' (Wikimedia Commons file page)');
      p.appendChild(a);
    } else {
      p.textContent = label;
    }
    return p;
  }
  // opts: { label, compact, extra (node), cls }
  function card(topic, opts) {
    opts = opts || {};
    var c = el('article', { class: 'card ' + (opts.cls || '') + (opts.compact ? ' card-compact' : '') });
    if (opts.label) c.appendChild(el('p', { class: 'card-label', text: opts.label }));
    c.appendChild(cardMedia(topic));
    var body = el('div', { class: 'card-body' },
      el('h2', { class: 'card-title', text: topic.t }),
      topic.d ? el('p', { class: 'card-desc', text: topic.d }) : null,
      opts.extra || null);
    c.appendChild(body);
    var cr = credit(topic);
    if (cr) c.appendChild(cr);
    return c;
  }

  /* ---------- share box ---------- */
  function shareBox(text) {
    var wrap = el('div', { class: 'share' });
    var status = el('p', { class: 'share-status', role: 'status', 'aria-live': 'polite' });
    var fallback = el('textarea', { class: 'share-fallback', readonly: true, rows: '5', 'aria-label': 'Result text to copy', hidden: true });
    fallback.value = text;
    function showFallback(msg) {
      fallback.hidden = false;
      status.textContent = msg;
      try { fallback.focus(); fallback.select(); } catch (e) { /* ignore */ }
    }
    var copyBtn = el('button', { type: 'button', class: 'btn btn-primary', text: 'Copy result' });
    copyBtn.addEventListener('click', function () {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            status.textContent = 'Copied. Paste it anywhere.';
            copyBtn.textContent = 'Copied';
            setTimeout(function () { copyBtn.textContent = 'Copy result'; }, 2000);
          }, function () { showFallback('Copying is blocked here. Select the text below and copy it.'); });
        } else {
          showFallback('Select the text below and copy it.');
        }
      } catch (e) { showFallback('Copying is blocked here. Select the text below and copy it.'); }
    });
    var row = el('div', { class: 'btn-row' }, copyBtn);
    if (typeof navigator.share === 'function') {
      var shareBtn = el('button', { type: 'button', class: 'btn', text: 'Share' });
      shareBtn.addEventListener('click', function () {
        try {
          var p = navigator.share({ text: text });
          if (p && p.catch) p.catch(function () { /* cancelled or blocked */ });
        } catch (e) { showFallback('Sharing is blocked here. Select the text below and copy it.'); }
      });
      row.appendChild(shareBtn);
    }
    wrap.appendChild(row);
    wrap.appendChild(status);
    wrap.appendChild(fallback);
    return wrap;
  }
  function marksRow(marks, label) {
    var row = el('div', { class: 'marks', role: 'img', 'aria-label': label || 'Results' });
    String(marks).split('').forEach(function (m) { row.appendChild(el('span', { class: 'mark mark-' + m })); });
    return row;
  }

  /* ---------- view scaffolding ---------- */
  function mount(nodes, title) {
    var app = document.getElementById('app');
    app.textContent = '';
    append(app, nodes);
    if (title && title !== SITE_NAME) document.title = title + ' | ' + SITE_NAME;
    else document.title = SITE_NAME;
  }
  function setKeys(fn) { App.keyHandler = fn; }
  document.addEventListener('keydown', function (e) {
    if (!App.keyHandler || e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    App.keyHandler(e);
  });
  function isInteractive(n) {
    if (!n || n === document.body || n === document.documentElement) return false;
    if (n.matches && n.matches('a[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true"]')) return true;
    var ti = n.getAttribute && n.getAttribute('tabindex');
    return ti !== null && ti !== undefined && Number(ti) >= 0;
  }
  function enterAdvances(e, holder) {
    if (e.key !== 'Enter' || isInteractive(document.activeElement)) return false;
    var nb = holder.querySelector('.btn-next');
    if (!nb) return false;
    e.preventDefault();
    nb.click();
    return true;
  }
  function focusHeading() {
    var h = document.querySelector('#app h1, #app .focus-start');
    if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
  }
  function topBar(game, modeLabel, right) {
    return el('div', { class: 'topbar' },
      el('div', { class: 'topbar-left' },
        el('a', { class: 'back', href: '#', 'aria-label': SOLO ? 'Back to menu' : 'Back to all games', text: HOME_LABEL }),
        el('h1', { class: 'game-title', text: C.GAME_NAMES[game] }),
        el('p', { class: 'mode-tag', text: modeLabel })),
      right ? el('div', { class: 'topbar-right' }, right) : null);
  }
  function modeLabel(mode, extra) {
    return (mode === 'daily' ? 'Daily, ' + today() : 'Unlimited') + (extra ? ', ' + extra : '');
  }
  function progressDots(total, results, current) {
    var row = el('ol', { class: 'dots', 'aria-label': 'Progress' });
    for (var i = 0; i < total; i++) {
      var r = results[i];
      var cls = 'dot' + (r ? ' dot-' + r : '') + (i === current ? ' dot-current' : '');
      row.appendChild(el('li', { class: cls, 'aria-label': 'Question ' + (i + 1) + (r === 'w' ? ', right' : r === 'l' ? ', wrong' : r === 'd' ? ', draw' : '') }));
    }
    return row;
  }

  /* ---------- results and stats ---------- */
  function recordFinish(game, mode, summary, prop) {
    var s = App.store;
    s.played[game] = (s.played[game] || 0) + 1;
    if (game === 'higher') {
      var prev = s.best.higher[prop];
      if (!C.isNum(prev) || summary.score > prev) s.best.higher[prop] = summary.score;
    } else if (!C.isNum(s.best[game]) || summary.score > s.best[game]) {
      s.best[game] = summary.score;
    }
    if (mode === 'daily') {
      var d = summary.date;
      s.streak[game] = C.updateStreak(s.streak[game], d);
      var key = C.dailyKey(game, d, prop);
      s.daily[key] = { done: true, choices: (s.daily[key] && s.daily[key].choices) || [], summary: summary };
    }
    saveStore();
  }
  function saveProgress(game, date, prop, choices) {
    var key = C.dailyKey(game, date, prop);
    App.store.daily[key] = { done: false, choices: choices.slice() };
    saveStore();
  }
  function dailyEntry(game, prop) {
    var e = App.store.daily[C.dailyKey(game, today(), prop)];
    return e && typeof e === 'object' ? e : null;
  }

  function resultPanel(game, mode, summary, opts) {
    opts = opts || {};
    var text = C.shareText({ game: game, mode: mode, date: summary.date, scoreLine: summary.scoreLine,
      marks: summary.marks, extra: summary.extra, url: siteUrl() });
    var panel = el('section', { class: 'result reveal', 'aria-label': 'Result' },
      el('p', { class: 'result-kicker', text: mode === 'daily' ? 'Daily result, ' + summary.date : 'Your result' }),
      el('p', { class: 'result-score focus-start', text: summary.scoreLine }),
      summary.note ? el('p', { class: 'result-note', text: summary.note }) : null,
      marksRow(summary.marks, summary.scoreLine),
      shareBox(text));
    var actions = el('div', { class: 'btn-row result-actions' });
    if (opts.again) actions.appendChild(el('button', { type: 'button', class: 'btn', text: opts.againLabel || 'Play unlimited', onclick: opts.again }));
    actions.appendChild(el('a', { class: 'btn btn-ghost', href: '#', text: HOME_LABEL }));
    panel.appendChild(actions);
    if (mode === 'daily') panel.appendChild(el('p', { class: 'muted small', text: 'A new daily set starts at midnight, your local time.' }));
    return panel;
  }

  /* ================================================================
     Home
     ================================================================ */
  var GAME_INFO = {
    guess: { blurb: 'Which language, apart from English, has the longest article on the topic?', art: ['Deutsch', 'Español', '日本語', 'Euskara'] },
    trumps: { blurb: 'Pick the statistic where your card beats theirs. Ten rounds.', art: null },
    higher: { blurb: 'Is the next article higher or lower on the statistic you choose?', art: null }
  };
  function tileArt(game) {
    if (game === 'guess') {
      return el('div', { class: 'art art-guess', 'aria-hidden': 'true' },
        GAME_INFO.guess.art.map(function (w, i) { return el('span', { class: 'art-word w' + i, text: w }); }));
    }
    if (game === 'trumps') {
      return el('div', { class: 'art art-trumps', 'aria-hidden': 'true' },
        el('span', { class: 'art-card c1' }, el('i'), el('i'), el('i')),
        el('span', { class: 'art-card c2' }, el('i'), el('i'), el('i')));
    }
    return el('div', { class: 'art art-higher', 'aria-hidden': 'true' },
      el('span', { class: 'art-bar b1' }), el('span', { class: 'art-bar b2' }), el('span', { class: 'art-q', text: '?' }));
  }
  function statLine(game) {
    var s = App.store, t = today();
    var parts = ['Played ' + (s.played[game] || 0)];
    parts.push('Daily streak ' + C.currentStreak(s.streak[game], t));
    if (game === 'guess' && C.isNum(s.best.guess)) parts.push('Best ' + s.best.guess + '/10');
    if (game === 'trumps' && C.isNum(s.best.trumps)) parts.push('Best ' + s.best.trumps + ' wins');
    if (game === 'higher') {
      var vals = C.PROP_KEYS.map(function (k) { return s.best.higher[k]; }).filter(C.isNum);
      if (vals.length) parts.push('Best streak ' + Math.max.apply(null, vals));
    }
    return parts.join(' · ');
  }
  function startFromHome(game, mode) {
    App.pending = { game: game, mode: mode };
    if (game === 'higher') App.higherMode = mode;
    if (location.hash === '#' + game) route(); else location.hash = game;
  }
  function renderHome() {
    var tiles = GAMES.map(function (g) {
      var done = g !== 'higher' ? dailyEntry(g) : null;
      var dailyBtn;
      if (done && done.done && done.summary) {
        dailyBtn = el('button', { type: 'button', class: 'btn btn-done', onclick: function () { startFromHome(g, 'daily'); } },
          el('span', { text: 'Today: ' + done.summary.scoreLine }));
      } else {
        dailyBtn = el('button', { type: 'button', class: 'btn btn-primary', text: done ? 'Continue daily' : 'Daily', onclick: function () { startFromHome(g, 'daily'); } });
      }
      return el('section', { class: 'tile tile-' + g, 'aria-labelledby': 'tile-' + g },
        tileArt(g),
        el('div', { class: 'tile-body' },
          el('h2', { id: 'tile-' + g, class: 'tile-title', text: C.GAME_NAMES[g] }),
          el('p', { class: 'tile-blurb', text: GAME_INFO[g].blurb }),
          el('div', { class: 'btn-row' }, dailyBtn,
            el('button', { type: 'button', class: 'btn', text: 'Unlimited', onclick: function () { startFromHome(g, 'unlimited'); } })),
          el('p', { class: 'tile-stats', text: statLine(g) })));
    });
    mount([
      el('section', { class: 'intro' },
        el('h1', { class: 'intro-title', text: 'Games on real Wikipedia numbers' }),
        el('p', { class: 'intro-sub', text: (App.topics.length ? App.topics.length + ' topics. ' : '') + 'A new daily set for everyone each day, or play as much as you like.' })),
      el('div', { class: 'tiles' }, tiles)
    ], null);
  }

  /* ================================================================
     Game start screen (when a game is opened without a chosen mode)
     ================================================================ */
  function renderStart(game) {
    var done = dailyEntry(game);
    mount([
      el('div', { class: 'start' },
        SOLO ? null : el('a', { class: 'back', href: '#', text: 'All games' }),
        el('h1', { class: 'view-title', text: C.GAME_NAMES[game] }),
        el('p', { class: 'lead', text: GAME_INFO[game].blurb }),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn btn-primary', text: done && done.done ? 'See today’s result' : done ? 'Continue daily' : 'Daily', onclick: function () { startGame(game, 'daily'); } }),
          el('button', { type: 'button', class: 'btn', text: 'Unlimited', onclick: function () { startGame(game, 'unlimited'); } })),
        el('p', { class: 'tile-stats', text: statLine(game) }))
    ], C.GAME_NAMES[game]);
    focusHeading();
  }
  function startGame(game, mode) {
    if (game === 'guess') return playGuess(mode);
    if (game === 'trumps') return playTrumps(mode);
  }

  /* ================================================================
     Guess the Language
     ================================================================ */
  function guessSummary(st, mode, date) {
    var score = C.guessScore(st);
    return { date: date, score: score, scoreLine: score + '/' + st.questions.length,
      marks: st.answers.map(function (a) { return a.correct ? 'w' : 'l'; }).join('') };
  }
  function playGuess(mode) {
    clearTimers();
    var date = today();
    if (mode === 'daily') {
      var entry = dailyEntry('guess');
      if (entry && entry.done && entry.summary) return showGuessResult(mode, entry.summary);
    }
    var seed = mode === 'daily' ? C.dailySeed('guess', date) : randomSeed();
    var st = C.newGuessGame(App.topics, seed);
    if (!st.questions.length) return mount(el('p', { class: 'error', text: 'Not enough topics for this game.' }), 'Guess the Language');
    if (mode === 'daily' && entry && entry.choices && entry.choices.length) {
      var okReplay = entry.choices.every(function (c) { return C.guessAnswer(st, c) !== null; });
      if (!okReplay) st = C.newGuessGame(App.topics, seed);
      if (C.guessDone(st)) return finishGuess(st, mode, date);
    }
    App.game = { st: st, mode: mode, date: date };
    renderGuessQuestion();
  }
  function renderGuessQuestion() {
    var g = App.game, st = g.st, i = st.answers.length, q = st.questions[i];
    var results = st.answers.map(function (a) { return a.correct ? 'w' : 'l'; });
    var score = C.guessScore(st);
    var opts = el('div', { class: 'options', role: 'group', 'aria-label': 'Choose a language' });
    var buttons = q.options.map(function (code, n) {
      var b = el('button', { type: 'button', class: 'option', 'data-code': code },
        el('span', { class: 'key', 'aria-hidden': 'true', text: String(n + 1) }),
        el('span', { class: 'option-text' },
          el('span', { class: 'option-name', text: langName(code) }),
          langNative(code) ? el('span', { class: 'option-native', text: langNative(code) }) : null));
      b.addEventListener('click', function () { answer(code); });
      opts.appendChild(b);
      return b;
    });
    var after = el('div', { class: 'after', 'aria-live': 'polite' });
    var answered = false;
    function answer(code) {
      if (answered) return;
      answered = true;
      var a = C.guessAnswer(st, code);
      if (!a) return;
      if (g.mode === 'daily') saveProgress('guess', g.date, null, st.answers.map(function (x) { return x.code; }));
      buttons.forEach(function (b) {
        var c = b.getAttribute('data-code');
        b.disabled = true;
        if (c === q.correct) b.classList.add('is-correct');
        else if (c === code) b.classList.add('is-wrong');
        else b.classList.add('is-dim');
      });
      renderGuessReveal(after, q, a);
      dotsHolder.replaceChildren(progressDots(st.questions.length, st.answers.map(function (x) { return x.correct ? 'w' : 'l'; }), -1));
      scoreNode.textContent = 'Score ' + C.guessScore(st);
    }
    var dotsHolder = el('div', { class: 'dots-holder' }, progressDots(st.questions.length, results, i));
    var scoreNode = el('p', { class: 'score', text: 'Score ' + score });
    mount([
      topBar('guess', modeLabel(g.mode), el('div', { class: 'tb-stack' }, scoreNode, el('p', { class: 'muted small', text: 'Question ' + (i + 1) + ' of ' + st.questions.length }))),
      dotsHolder,
      el('div', { class: 'guess-layout' },
        card(q.topic, { cls: 'card-hero' }),
        el('div', { class: 'guess-side' },
          el('p', { class: 'prompt', text: 'Apart from English, which Wikipedia has the longest article on this?' }),
          opts,
          el('p', { class: 'hint', text: 'Keys 1 to 4 pick an answer.' }),
          after))
    ], 'Guess the Language');
    focusHeading();
    setKeys(function (e) {
      if (!answered && /^[1-4]$/.test(e.key)) {
        var code = q.options[Number(e.key) - 1];
        if (code) { e.preventDefault(); answer(code); }
      } else if (answered) {
        enterAdvances(e, after);
      }
    });
  }
  function renderGuessReveal(holder, q, a) {
    var st = App.game.st;
    var vals = {};
    q.topic.L.forEach(function (e) { vals[e[0]] = e[1]; });
    var rows = q.options.slice().sort(function (x, y) { return vals[y] - vals[x]; });
    var max = vals[q.correct] || 1;
    var chart = el('div', { class: 'bars', role: 'list', 'aria-label': 'Article length by language' });
    var fills = [];
    rows.forEach(function (code) {
      var pct = Math.max(2, Math.round((vals[code] / max) * 1000) / 10);
      var fill = el('span', { class: 'bar-fill' + (code === q.correct ? ' is-correct' : code === a.code ? ' is-wrong' : '') });
      fills.push([fill, pct]);
      chart.appendChild(el('div', { class: 'bar-row', role: 'listitem' },
        el('span', { class: 'bar-label', text: langName(code) }),
        el('span', { class: 'bar-track' }, fill),
        el('span', { class: 'bar-value', text: C.formatNum(vals[code]) })));
    });
    var links = el('p', { class: 'links' }, el('span', { class: 'muted', text: 'Read it in: ' }));
    var linkCodes = rows.concat(['en']);
    linkCodes.forEach(function (code, n) {
      var title = code === 'en' ? q.topic.t : (q.topic.sl[code] || null);
      var href = title ? C.wikiUrl(code, title) : null;
      if (!href) return;
      if (n) links.appendChild(document.createTextNode(' · '));
      links.appendChild(extLink(href, code === 'en' ? 'English' : langName(code)));
    });
    var last = st.answers.length >= st.questions.length;
    var next = el('button', { type: 'button', class: 'btn btn-primary btn-next', text: last ? 'See result' : 'Next question' });
    next.addEventListener('click', function () {
      if (last) finishGuess(st, App.game.mode, App.game.date); else renderGuessQuestion();
    });
    holder.replaceChildren(
      el('div', { class: 'reveal' },
        el('p', { class: 'verdict ' + (a.correct ? 'verdict-win' : 'verdict-loss'),
          text: a.correct ? 'Right, it’s ' + langName(q.correct) + '.' : 'Not this time. It’s ' + langName(q.correct) + '.' }),
        chart,
        el('p', { class: 'muted small', text: 'Prose length in English-equivalent characters.' }),
        links,
        el('div', { class: 'btn-row' }, next)));
    // animate bar widths on the next frame
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { fills.forEach(function (f) { f[0].style.setProperty('width', f[1] + '%'); }); });
    });
    try { next.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    if (holder.scrollIntoView && narrow()) later(function () { holder.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' }); }, 50);
  }
  function finishGuess(st, mode, date) {
    var summary = guessSummary(st, mode, date);
    recordFinish('guess', mode, summary);
    showGuessResult(mode, summary, st);
  }
  function showGuessResult(mode, summary, st) {
    setKeys(null);
    var list = null;
    if (st) {
      list = el('ol', { class: 'recap' });
      st.questions.forEach(function (q, i) {
        var a = st.answers[i];
        list.appendChild(el('li', { class: a && a.correct ? 'ok' : 'no' },
          el('span', { class: 'mark mark-' + (a && a.correct ? 'w' : 'l') }),
          el('span', { class: 'recap-t', text: q.topic.t }),
          el('span', { class: 'recap-a', text: langName(q.correct) })));
      });
    }
    mount([
      topBar('guess', modeLabel(mode), null),
      resultPanel('guess', mode, summary, { again: function () { playGuess('unlimited'); }, againLabel: mode === 'daily' ? 'Play unlimited' : 'Play again' }),
      list
    ], 'Guess the Language');
    focusHeading();
  }

  /* ================================================================
     Top Trumps
     ================================================================ */
  function trumpsSummary(st, date) {
    var t = C.trumpsTally(st);
    return { date: date, score: t.w, scoreLine: t.w + '-' + t.d + '-' + t.l, note: t.w + ' won, ' + t.d + ' drawn, ' + t.l + ' lost',
      marks: st.rounds.map(function (r) { return r.outcome === 'win' ? 'w' : r.outcome === 'draw' ? 'd' : 'l'; }).join('') };
  }
  function playTrumps(mode) {
    clearTimers();
    var date = today();
    var entry = mode === 'daily' ? dailyEntry('trumps') : null;
    if (entry && entry.done && entry.summary) return showTrumpsResult(mode, entry.summary);
    var seed = mode === 'daily' ? C.dailySeed('trumps', date) : randomSeed();
    var st = C.newTrumpsGame(App.topics, seed);
    if (!st.cur) return mount(el('p', { class: 'error', text: 'Not enough topics for this game.' }), 'Top Trumps');
    if (entry && entry.choices && entry.choices.length) {
      var ok = true;
      for (var i = 0; i < entry.choices.length; i++) {
        if (!C.trumpsPlay(st, entry.choices[i])) { ok = false; break; }
        C.trumpsNextRound(st);
      }
      if (!ok) st = C.newTrumpsGame(App.topics, seed);
      if (C.trumpsDone(st)) return finishTrumps(st, mode, date);
    }
    App.game = { st: st, mode: mode, date: date };
    renderTrumpsRound();
  }
  function wdl(st) { var t = C.trumpsTally(st); return t.w + '-' + t.d + '-' + t.l; }
  function renderTrumpsRound() {
    var g = App.game, st = g.st, cur = st.cur;
    var roundNo = st.rounds.length + 1;
    var marks = st.rounds.map(function (r) { return r.outcome === 'win' ? 'w' : r.outcome === 'draw' ? 'd' : 'l'; });
    var tallyNode = el('p', { class: 'score', title: 'Won, drawn, lost', text: wdl(st) });
    var table = el('div', { class: 'stat-table', role: 'group', 'aria-label': 'Pick a property' });
    var head = el('div', { class: 'st-row st-head', 'aria-hidden': 'true' },
      el('span', { class: 'st-label', text: 'Property' }),
      el('span', { class: 'st-you st-side' }, el('span', { class: 'st-side-tag', text: 'You' }), el('span', { class: 'st-side-name', text: cur.player.t })),
      el('span', { class: 'st-them st-side' }, el('span', { class: 'st-side-tag', text: 'Them' }), el('span', { class: 'st-side-name', text: cur.opp.t })));
    table.appendChild(head);
    var picked = false;
    var rowNodes = {};
    C.PROPS.forEach(function (p, n) {
      var pickable = cur.pickable.indexOf(p.k) >= 0;
      var usedNow = cur.available.indexOf(p.k) < 0;
      var pv = cur.player.s[p.k];
      var themNode = el('span', { class: 'st-them', text: '?' });
      var youNode = el('span', { class: 'st-you', text: fmtProp(p.k, pv) });
      var labelNode = el('span', { class: 'st-label' },
        pickable ? el('span', { class: 'key', 'aria-hidden': 'true', text: String(n + 1) }) : null,
        el('span', { text: p.label }),
        usedNow ? el('span', { class: 'tag', text: 'used' }) : (!pickable ? el('span', { class: 'tag', text: 'no data' }) : null));
      var row;
      if (pickable) {
        row = el('button', { type: 'button', class: 'st-row st-pick', 'aria-label': p.label + ', your card: ' + C.formatNum(pv) }, labelNode, youNode, themNode);
        row.addEventListener('click', function () { pick(p.k); });
      } else {
        row = el('div', { class: 'st-row st-off' }, labelNode, youNode, themNode);
      }
      rowNodes[p.k] = { row: row, them: themNode, you: youNode };
      table.appendChild(row);
    });
    var after = el('div', { class: 'after', 'aria-live': 'polite' });
    function pick(k) {
      if (picked) return;
      picked = true;
      var r = C.trumpsPlay(st, k);
      if (!r) { picked = false; return; }
      if (g.mode === 'daily') saveProgress('trumps', g.date, null, st.rounds.map(function (x) { return x.k; }));
      // turn the picker into the full stat table
      Object.keys(rowNodes).forEach(function (key) {
        var rn = rowNodes[key];
        if (rn.row.tagName === 'BUTTON') rn.row.disabled = true;
        rn.row.classList.add('st-revealed');
        var res = C.compareVals(cur.player.s[key], cur.opp.s[key]);
        if (res) rn.row.classList.add('res-' + res);
        if (res === 'win') rn.you.classList.add('is-higher');
        if (res === 'loss') rn.them.classList.add('is-higher');
        if (rn.row.tagName === 'BUTTON') {
          rn.row.setAttribute('aria-label', C.propByKey(key).label + ': you ' + C.formatNum(cur.player.s[key]) +
            ', them ' + C.formatNum(cur.opp.s[key]) + (res ? ', ' + (res === 'win' ? 'you win' : res === 'loss' ? 'they win' : 'draw') : '') +
            (key === k ? ', your pick' : ''));
        }
        if (key === k) {
          rn.row.classList.add('st-chosen');
          countUp(rn.them, cur.opp.s[key], function (n) { return fmtProp(key, n); }, 900);
        } else {
          rn.them.textContent = fmtProp(key, cur.opp.s[key]);
          rn.them.classList.add('fade-in');
        }
      });
      later(function () {
        var verdict = r.outcome === 'win' ? 'You win this round.' : r.outcome === 'draw' ? 'A draw. No point, no loss.' : 'They win this round.';
        var detail = C.propByKey(k).label + ': ' + C.formatNum(r.pv) + ' against ' + C.formatNum(r.ov) + '.';
        tallyNode.textContent = wdl(st);
        dotsHolder.replaceChildren(progressDots(st.n, st.rounds.map(function (x) { return x.outcome === 'win' ? 'w' : x.outcome === 'draw' ? 'd' : 'l'; }), -1));
        var last = st.rounds.length >= st.n;
        var next = el('button', { type: 'button', class: 'btn btn-primary btn-next', text: last ? 'See result' : 'Next round' });
        next.addEventListener('click', function () {
          if (last) return finishTrumps(st, g.mode, g.date);
          C.trumpsNextRound(st);
          if (!st.cur) return finishTrumps(st, g.mode, g.date);
          renderTrumpsRound();
        });
        after.replaceChildren(el('div', { class: 'reveal' },
          el('p', { class: 'verdict verdict-' + r.outcome }, el('span', { class: 'verdict-head', text: verdict }), el('span', { class: 'verdict-detail', text: detail })),
          el('p', { class: 'links' }, el('span', { class: 'muted', text: 'On Wikipedia: ' }),
            extLink(C.wikiUrl('en', cur.player.t), cur.player.t), ' · ', extLink(C.wikiUrl('en', cur.opp.t), cur.opp.t)),
          el('div', { class: 'btn-row' }, next)));
        try { next.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        if (after.scrollIntoView) after.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      }, 950);
    }
    var dotsHolder = el('div', { class: 'dots-holder' }, progressDots(st.n, marks, st.rounds.length));
    mount([
      topBar('trumps', modeLabel(g.mode), el('div', { class: 'tb-stack' }, tallyNode, el('p', { class: 'muted small', text: 'Round ' + roundNo + ' of ' + st.n }))),
      dotsHolder,
      el('div', { class: 'trumps-layout' },
        card(cur.player, { label: 'Your card', compact: true, cls: 'card-you' }),
        el('div', { class: 'trumps-mid' },
          el('p', { class: 'prompt', text: 'Pick a property where your card wins.' }),
          table,
          el('p', { class: 'hint', text: 'Keys 1 to 8 pick a property. Draws score nothing but are not losses.' }),
          after),
        card(cur.opp, { label: 'Their card', compact: true, cls: 'card-them' }))
    ], 'Top Trumps');
    focusHeading();
    setKeys(function (e) {
      if (!picked && /^[1-8]$/.test(e.key)) {
        var p = C.PROPS[Number(e.key) - 1];
        if (p && cur.pickable.indexOf(p.k) >= 0) { e.preventDefault(); pick(p.k); }
      } else if (picked) {
        enterAdvances(e, after);
      }
    });
  }
  function finishTrumps(st, mode, date) {
    var summary = trumpsSummary(st, date);
    recordFinish('trumps', mode, summary);
    showTrumpsResult(mode, summary, st);
  }
  function showTrumpsResult(mode, summary, st) {
    setKeys(null);
    var list = null;
    if (st) {
      list = el('ol', { class: 'recap' });
      st.rounds.forEach(function (r) {
        var m = r.outcome === 'win' ? 'w' : r.outcome === 'draw' ? 'd' : 'l';
        list.appendChild(el('li', null,
          el('span', { class: 'mark mark-' + m }),
          el('span', { class: 'recap-t', text: r.player.t + ' vs ' + r.opp.t }),
          el('span', { class: 'recap-a', text: C.propByKey(r.k).short })));
      });
    }
    mount([
      topBar('trumps', modeLabel(mode), null),
      resultPanel('trumps', mode, summary, { again: function () { playTrumps('unlimited'); }, againLabel: mode === 'daily' ? 'Play unlimited' : 'Play again' }),
      list
    ], 'Top Trumps');
    focusHeading();
  }

  /* ================================================================
     Higher or Lower
     ================================================================ */
  function renderHigherPicker() {
    clearTimers();
    setKeys(null);
    var mode = App.higherMode;
    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Mode' });
    ['daily', 'unlimited'].forEach(function (m) {
      seg.appendChild(el('button', { type: 'button', class: 'seg-btn', 'aria-pressed': m === mode ? 'true' : 'false',
        text: m === 'daily' ? 'Daily' : 'Unlimited', onclick: function () { App.higherMode = m; renderHigherPicker(); } }));
    });
    var grid = el('div', { class: 'prop-grid' });
    C.PROPS.forEach(function (p) {
      var best = App.store.best.higher[p.k];
      var entry = dailyEntry('higher', p.k);
      var sub;
      if (mode === 'daily' && entry && entry.done && entry.summary) sub = 'Today: ' + entry.summary.scoreLine;
      else if (C.isNum(best)) sub = 'Best streak ' + best;
      else sub = 'No score yet';
      var count = App.topics.filter(function (t) { return C.isNum(t.s[p.k]); }).length;
      grid.appendChild(el('button', { type: 'button', class: 'prop-btn' + (mode === 'daily' && entry && entry.done ? ' is-done' : ''),
        onclick: function () { playHigher(p.k, mode); } },
        el('span', { class: 'prop-name', text: p.label }),
        el('span', { class: 'prop-sub', text: sub + ' · ' + count + ' cards' })));
    });
    mount([
      el('div', { class: 'start' },
        el('a', { class: 'back', href: '#', text: 'All games' }),
        el('h1', { class: 'view-title', text: 'Higher or Lower' }),
        el('p', { class: 'lead', text: 'Choose a statistic. Each card shows its value; guess whether the next one is higher or lower. One wrong guess ends the run.' }),
        seg,
        el('p', { class: 'muted small', text: mode === 'daily' ? 'Daily: the same sequence for everyone today, one try per statistic.' : 'Unlimited: a fresh shuffle every time.' }),
        grid)
    ], 'Higher or Lower');
    focusHeading();
  }
  function higherSummary(st, date) {
    var p = C.propByKey(st.prop);
    var marks = st.history.map(function (h) { return h.correct ? 'w' : 'l'; }).join('');
    return { date: date, score: st.streak, scoreLine: (st.won ? 'Cleared the deck, ' : 'Streak ') + st.streak, extra: p.label,
      marks: marks, note: st.won ? 'No cards left. You went through the whole deck.' : null };
  }
  function playHigher(prop, mode) {
    clearTimers();
    var date = today();
    var entry = mode === 'daily' ? dailyEntry('higher', prop) : null;
    if (entry && entry.done && entry.summary) return showHigherResult(prop, mode, entry.summary);
    var seed = mode === 'daily' ? C.dailySeed('higher', date, prop) : randomSeed();
    var st = C.newHigherGame(App.topics, prop, seed);
    if (!st.cur || !st.challenger) return higherUnavailable();
    if (entry && entry.choices && entry.choices.length) {
      var ok = entry.choices.every(function (d) { return C.higherGuess(st, d) !== null; });
      if (!ok) st = C.newHigherGame(App.topics, prop, seed);
    }
    if (st.over) return finishHigher(st, mode, date);
    App.game = { st: st, mode: mode, date: date };
    renderHigherRound(false);
  }
  function higherUnavailable() {
    setKeys(null);
    mount(el('div', { class: 'start' },
      el('h1', { class: 'view-title', text: 'Higher or Lower' }),
      el('p', { class: 'error', text: 'Not enough topics with different values for this statistic.' }),
      el('div', { class: 'btn-row' }, el('button', { type: 'button', class: 'btn', text: 'Choose another statistic', onclick: renderHigherPicker }))), 'Higher or Lower');
    focusHeading();
  }
  function renderHigherRound(slide) {
    var g = App.game, st = g.st, p = C.propByKey(st.prop);
    var best = App.store.best.higher[st.prop];
    var curVal = el('p', { class: 'big-val', text: C.formatNum(st.cur.s[st.prop]) });
    var chVal = el('p', { class: 'big-val big-hidden', text: '?' });
    var unit = el('p', { class: 'val-label', text: p.label });
    var unit2 = el('p', { class: 'val-label', text: p.label });
    var curCard = card(st.cur, { compact: true, cls: 'card-cur', extra: el('div', { class: 'val-box' }, curVal, unit) });
    var chCard = card(st.challenger, { compact: true, cls: 'card-ch' + (slide ? ' slide-in' : ''), extra: el('div', { class: 'val-box' }, chVal, unit2) });
    var hiBtn = el('button', { type: 'button', class: 'btn btn-choice btn-higher' }, el('span', { class: 'arrow arrow-up', 'aria-hidden': 'true' }), el('span', { text: 'Higher' }));
    var loBtn = el('button', { type: 'button', class: 'btn btn-choice btn-lower' }, el('span', { class: 'arrow arrow-down', 'aria-hidden': 'true' }), el('span', { text: 'Lower' }));
    var after = el('div', { class: 'after', 'aria-live': 'polite' });
    var scoreNode = el('p', { class: 'score', text: 'Streak ' + st.streak });
    var guessed = false;
    function go(dir) {
      if (guessed) return;
      guessed = true;
      hiBtn.disabled = true; loBtn.disabled = true;
      (dir === 'higher' ? hiBtn : loBtn).classList.add('is-chosen');
      var r = C.higherGuess(st, dir);
      if (!r) return;
      if (g.mode === 'daily') saveProgress('higher', g.date, st.prop, st.history.map(function (h) { return h.dir; }));
      chVal.classList.remove('big-hidden');
      countUp(chVal, r.nv, C.formatNum, 900);
      later(function () {
        chCard.classList.add(r.correct ? 'flash-win' : 'flash-loss');
        scoreNode.textContent = 'Streak ' + st.streak;
        if (r.correct && !st.over) {
          later(function () { renderHigherRound(true); }, 700);
        } else {
          later(function () { finishHigher(st, g.mode, g.date, r); }, 700);
        }
      }, 950);
    }
    hiBtn.addEventListener('click', function () { go('higher'); });
    loBtn.addEventListener('click', function () { go('lower'); });
    mount([
      topBar('higher', modeLabel(g.mode, p.short), el('div', { class: 'tb-stack' }, scoreNode,
        el('p', { class: 'muted small', text: C.isNum(best) ? 'Best ' + best : 'No best yet' }))),
      el('div', { class: 'versus versus-hl' },
        curCard,
        el('span', { class: 'vs', 'aria-hidden': 'true', text: 'vs' }),
        chCard),
      el('p', { class: 'prompt hl-prompt' }, p.label + ': is ', el('strong', { text: st.challenger.t }), ' higher or lower than ', el('strong', { text: st.cur.t }), '?'),
      el('div', { class: 'choice-row' }, hiBtn, loBtn),
      el('p', { class: 'hint', text: 'Keys: H or up arrow for higher, L or down arrow for lower.' }),
      after
    ], 'Higher or Lower');
    if (!slide) focusHeading();
    else { try { hiBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    setKeys(function (e) {
      if (guessed) return;
      var k = e.key;
      if (k === 'h' || k === 'H' || k === 'ArrowUp') { e.preventDefault(); go('higher'); }
      else if (k === 'l' || k === 'L' || k === 'ArrowDown') { e.preventDefault(); go('lower'); }
    });
  }
  function finishHigher(st, mode, date, lastRound) {
    var summary = higherSummary(st, date);
    recordFinish('higher', mode, summary, st.prop);
    showHigherResult(st.prop, mode, summary, st, lastRound);
  }
  function showHigherResult(prop, mode, summary, st, lastRound) {
    setKeys(null);
    var p = C.propByKey(prop);
    var detail = null;
    if (lastRound && !lastRound.correct) {
      detail = el('div', { class: 'versus versus-small' },
        card(lastRound.cur, { compact: true, extra: el('div', { class: 'val-box' }, el('p', { class: 'big-val', text: C.formatNum(lastRound.cv) }), el('p', { class: 'val-label', text: p.label })) }),
        el('span', { class: 'vs', 'aria-hidden': 'true', text: 'vs' }),
        card(lastRound.challenger, { compact: true, cls: 'flash-loss-static', extra: el('div', { class: 'val-box' }, el('p', { class: 'big-val', text: C.formatNum(lastRound.nv) }), el('p', { class: 'val-label', text: p.label })) }));
    }
    var again = function () { playHigher(prop, 'unlimited'); };
    var panel = resultPanel('higher', mode, summary, { again: again, againLabel: mode === 'daily' ? 'Play unlimited' : 'Play again' });
    var acts = panel.querySelector('.result-actions');
    if (acts) acts.insertBefore(el('button', { type: 'button', class: 'btn', text: 'Change statistic', onclick: function () { App.higherMode = mode; renderHigherPicker(); } }), acts.lastChild);
    mount([
      topBar('higher', modeLabel(mode, p.short), null),
      lastRound && !lastRound.correct ? el('p', { class: 'verdict verdict-loss', text: 'Game over. ' + lastRound.challenger.t + ' has ' + C.formatNum(lastRound.nv) + ', ' + (lastRound.nv > lastRound.cv ? 'more' : 'fewer') + ' than ' + lastRound.cur.t + '.' }) : null,
      detail,
      panel
    ], 'Higher or Lower');
    focusHeading();
  }

  /* ================================================================
     About
     ================================================================ */
  function fillAbout() {
    var ver = document.getElementById('about-version');
    if (ver && App.data) {
      ver.textContent = 'Dataset ' + (App.data.version || 'unknown') + (App.data.period ? ', pageviews for ' + App.data.period : '') + ', ' + App.topics.length + ' topics.';
    }
    var list = document.getElementById('credits');
    if (!list || !App.data) return;
    list.textContent = '';
    var withImg = App.topics.filter(function (t) { return t.img && C.safeImgSrc(t.img.src); })
      .sort(function (a, b) { return a.t.localeCompare(b.t); });
    if (!withImg.length) { list.appendChild(el('li', { class: 'muted', text: 'No images in this dataset.' })); return; }
    withImg.forEach(function (t) {
      var im = t.img;
      list.appendChild(el('li', null,
        el('span', { class: 'cr-topic', text: t.t + ': ' }),
        extLink(C.commonsUrl(im.file), String(im.file || 'file')),
        el('span', { class: 'cr-meta', text: ', ' + (im.by ? String(im.by) : 'unknown author') + ', ' + (im.lic ? String(im.lic) : 'licence not given') })));
    });
  }

  /* ================================================================
     Router
     ================================================================ */
  function route() {
    clearTimers();
    setKeys(null);
    var name = String(location.hash || '').replace(/^#/, '');
    if (!ROUTES[name]) name = '';
    if (SOLO && name === '') name = SOLO;
    var app = document.getElementById('app');
    var about = document.getElementById('about');
    App.view = name;
    window.scrollTo(0, 0);
    if (name === 'about') {
      app.hidden = true; about.hidden = false;
      document.title = 'About | ' + SITE_NAME;
      try { about.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      return;
    }
    about.hidden = true; app.hidden = false;
    if (!App.data) return; // still loading; route() runs again once data arrives
    var pending = App.pending; App.pending = null;
    if (name === '') return renderHome();
    if (name === 'higher') {
      if (pending && pending.game === 'higher') App.higherMode = pending.mode;
      return renderHigherPicker();
    }
    if (pending && pending.game === name) return startGame(name, pending.mode);
    return renderStart(name);
  }

  /* ================================================================
     Loading
     ================================================================ */
  function loadData() {
    var bar = document.getElementById('loading-bar');
    var label = document.getElementById('loading-bytes');
    function progress(got, total) {
      if (total) {
        bar.classList.remove('indeterminate');
        bar.style.setProperty('width', Math.min(100, Math.round(got / total * 100)) + '%');
        label.textContent = C.formatBytes(got) + ' of ' + C.formatBytes(total);
      } else {
        bar.classList.add('indeterminate');
        label.textContent = C.formatBytes(got) + ' received';
      }
    }
    return fetch('data/topics.json', { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var total = Number(res.headers.get('Content-Length')) || 0;
      // Content-Length is the compressed size when the server gzips; then the counter can pass it.
      if (!res.body || !res.body.getReader || typeof TextDecoder === 'undefined') {
        progress(0, 0);
        return res.text();
      }
      var reader = res.body.getReader(), chunks = [], got = 0;
      progress(0, total);
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          chunks.push(r.value); got += r.value.length;
          progress(got, total && got <= total ? total : 0);
          return pump();
        });
      }
      return pump().then(function () {
        var all = new Uint8Array(got), off = 0;
        chunks.forEach(function (c) { all.set(c, off); off += c.length; });
        return new TextDecoder('utf-8').decode(all);
      });
    }).then(function (text) {
      var data = C.prepareData(JSON.parse(text));
      App.data = data; App.topics = data.topics; App.langs = data.langs;
      fillAbout();
      route();
    });
  }
  function showLoadError(err) {
    var app = document.getElementById('app');
    app.textContent = '';
    var retry = el('button', { type: 'button', class: 'btn btn-primary', text: 'Try again' });
    retry.addEventListener('click', function () {
      app.textContent = '';
      app.appendChild(el('div', { class: 'loading', id: 'loading', role: 'status', 'aria-live': 'polite' },
        el('p', { class: 'loading-title', text: 'Loading topics' }),
        el('div', { class: 'progress', 'aria-hidden': 'true' }, el('div', { class: 'progress-bar', id: 'loading-bar' })),
        el('p', { class: 'loading-bytes', id: 'loading-bytes', text: 'Starting' })));
      loadData().catch(showLoadError);
    });
    app.appendChild(el('div', { class: 'loading' },
      el('p', { class: 'loading-title', text: 'The topics could not be loaded.' }),
      el('p', { class: 'muted', text: String(err && err.message ? err.message : err) }),
      el('div', { class: 'btn-row' }, retry)));
    var list = document.getElementById('credits');
    if (list) list.replaceChildren(el('li', { class: 'muted', text: 'Credits appear once the topics have loaded.' }));
  }

  App.store = loadStore();
  window.addEventListener('hashchange', route);
  // A link to "#" while already at "#" fires no hashchange (single-game mode starts there), so route by hand.
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href="#"]') : null;
    if (a && (location.hash === '' || location.hash === '#')) { e.preventDefault(); route(); }
  });
  route();
  loadData().catch(showLoadError);
})();
