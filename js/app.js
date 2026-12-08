/*
 * バドミントン施設マップ（多摩）の画面。
 * データは js/data.js（tools/build_data.py が作る）、日程の計算は js/schedule.js、自分の記録は js/store.js。
 */
(function () {
  'use strict';

  var S = window.BMSchedule;
  var ME = window.BMStore;
  var R = window.BMRoutes;
  var CFG = window.BM_CONFIG || {};
  var DATA = window.BM_DATA || { facilities: [], meta: {} };
  var FAC = DATA.facilities || [];
  var META = DATA.meta || {};
  var BY = {};
  FAC.forEach(function (f) { BY[f.id] = f; });

  var CITY_ORDER = ['八王子市', '立川市', '武蔵野市', '三鷹市', '青梅市', '府中市', '昭島市', '調布市', '町田市',
    '小金井市', '小平市', '日野市', '東村山市', '国分寺市', '国立市', '福生市', '狛江市', '東大和市', '清瀬市',
    '東久留米市', '武蔵村山市', '多摩市', '稲城市', '羽村市', 'あきる野市', '西東京市', '瑞穂町', '日の出町', '檜原村', '奥多摩町'];

  // ---------- 小さな道具 ----------
  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(n) { return '<svg aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  function wk(s) { return S.DAY_JA[S.weekday(s)]; }
  function md(s) { var p = S.parts(s); return p.m + '/' + p.d; }
  function shortDate(s) { return md(s) + '（' + wk(s) + '）'; }
  function longDate(s) { var p = S.parts(s); return p.m + '月' + p.d + '日（' + wk(s) + '）'; }
  function jpDate(s) { var p = S.parts(s); return p.y + '年' + p.m + '月' + p.d + '日'; }
  // 「2026年12月5日〜6日」。同じ月なら日だけ、同じ年なら月日だけを後ろに付ける
  function jpRange(a, b) {
    if (!b || b === a) return jpDate(a);
    var p = S.parts(a), q = S.parts(b);
    if (p.y !== q.y) return jpDate(a) + '〜' + jpDate(b);
    return jpDate(a) + '〜' + (p.m !== q.m ? q.m + '月' : '') + q.d + '日';
  }
  function rel(s) { var n = S.diffDays(now.date, s); return n === 0 ? '今日' : n === 1 ? '明日' : null; }
  function yen(n) { return n === 0 ? '無料' : n.toLocaleString('ja-JP') + '円'; }
  function nameOf(f) { return f.shortName || f.name; }
  function cityOf(f) { return f.operatorCity || f.addressCity || ''; }
  function safeUrl(u) { return /^https?:\/\//.test(u || '') ? u : null; }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  function km(f) {
    if (!state.origin || f.lat == null) return null;
    var R = 6371, rad = Math.PI / 180;
    var dLat = (f.lat - state.origin.lat) * rad, dLng = (f.lng - state.origin.lng) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(state.origin.lat * rad) * Math.cos(f.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function kmText(d) { return d == null ? '' : '直線' + (d < 1 ? Math.round(d * 100) * 10 + 'm' : d.toFixed(1) + 'km'); }
  function stationText(f) {
    var st = f.station;
    if (!st || !st.name) return '';
    return st.name + (st.walkMin != null ? ' 徒歩' + st.walkMin + '分' : '');
  }
  function metaLine(f) {
    var parts = [cityOf(f)];
    if (f.addressCity && f.operatorCity && f.addressCity !== f.operatorCity) parts[0] += '（所在地 ' + f.addressCity + '）';
    var st = stationText(f);
    if (st) parts.push(st);
    var d = km(f);
    if (d != null) parts.push(kmText(d));
    return parts.map(esc).join(' · ');
  }

  // ---------- 料金 ----------
  // 枠（x）に区分ごとの料金があればそれを、無ければ施設の料金を使う
  function adultFees(f, x) {
    var fees = (x && x.fees && x.fees.length ? x.fees : (f.openPlay && f.openPlay.fees)) || [];
    return fees.filter(function (y) { return y && typeof y.yen === 'number' && /大人|一般|高校生以上|中学生以上|16歳以上/.test(y.who || ''); });
  }
  // 市内料金の対象の市町村（三鷹市のように、ほかの市の在住者も対象のことがある）
  function localCities(f) {
    var op = f.openPlay || {};
    return op.localCities && op.localCities.length ? op.localCities : [f.operatorCity];
  }
  // その人に当てはまる大人の料金。住んでいる市が分からず市内・市外で違うときは高い方（市外）を使う
  function myFee(f, x) {
    var list = adultFees(f, x);
    if (!list.length) return null;
    var home = state.home;
    var inCity = !!home && localCities(f).indexOf(home) >= 0;
    var local = list.filter(function (y) { return y.area === '市内'; });
    var outer = list.filter(function (y) { return y.area === '市外'; });
    var plain = list.filter(function (y) { return !y.area; });
    if (inCity && local.length) return local[0];
    if (outer.length) return outer[0];
    if (plain.length) return plain[0];
    return list[0];
  }
  function feeParts(f, long, x) {
    var mine = myFee(f, x);
    if (!mine) return null;
    var list = adultFees(f, x);
    var local = list.filter(function (y) { return y.area === '市内'; })[0];
    var outer = list.filter(function (y) { return y.area === '市外'; })[0];
    var cond = f.openPlay && f.openPlay.localNote ? '・条件あり' : '';
    var detail = '';
    if (local && outer && local.yen !== outer.yen) {
      var other = mine === local ? outer : local;
      detail = '（' + (mine.area || '') + (mine === local ? cond : '') + '。' + other.area + yen(other.yen) + (other === local ? cond : '') + '）';
    }
    return { main: '大人' + yen(mine.yen), detail: detail, per: mine.per ? (long ? ' / ' : '・') + mine.per : '' };
  }
  function feeText(f, long, x) {
    var p = feeParts(f, long, x);
    return p ? p.main + p.detail + p.per : null;
  }
  function feeHtml(f, long, x) {
    var p = feeParts(f, long, x);
    return p ? '<strong class="fee-main">' + esc(p.main) + '</strong><small class="fee-detail">' + esc(p.detail + p.per) + '</small>' : '<span class="unk">料金は未確認</span>';
  }
  function soloText(f, detailed) {
    var op = f.openPlay || {};
    if (op.solo === 'yes') return '1人で参加できる';
    if (op.solo === 'no') return '2人以上で利用';
    return detailed ? '公式の記載なし' : '';
  }
  function rowFacts(f, x) {
    var fee = feeText(f, false, x), solo = (f.openPlay || {}).status === 'yes' ? soloText(f) : '';
    return (fee ? '<p class="row-fee">' + feeHtml(f, false, x) + '</p>' : '') +
      (solo ? '<p class="row-solo">' + esc(solo) + '</p>' : '');
  }

  // ---------- 状態 ----------
  var now = S.tokyoNow();
  var narrow = window.matchMedia('(max-width: 899px)');
  var state = {
    view: 'sessions',
    date: now.date,
    band: null,
    q: '',
    toggles: { walkIn: false, nearStation: false, parking: false },
    cities: {},
    maxFee: null,
    minCourts: null,
    openOnly: false,
    bookOnly: false,
    acOnly: false,
    excludePairs: false,
    includeUnknown: false,
    home: ME.getPref('home') || '',
    sort: 'time',
    origin: null,
    sel: null,
    sheet: 'full'
  };

  // ---------- 絞り込み ----------
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
  function hay(f) {
    if (!f._hay) {
      f._hay = norm([f.name, f.shortName, f.kana, f.operatorCity, f.addressCity, f.address,
        f.station && f.station.name, f.station && (f.station.lines || []).join(' '), f.courtsNote].join(' '));
    }
    return f._hay;
  }
  function citySelected() { return Object.keys(state.cities).filter(function (k) { return state.cities[k]; }); }

  // 返す値: 'ok' / 'no'（条件に合わない）/ 'unknown'（情報が未確認で外れた）
  // 条件ごとに、合う（true）・合わない（false）・分からない（null）を出し、合わないものが1つでもあれば外す。
  // 分からないものは、ほかの条件をすべて満たしたときだけ「未確認」として扱う。
  // skipFee: 日程の一覧では料金を枠ごとに比べるので、ここでは見ない
  function check(f, skipFee) {
    var q = norm(state.q);
    if (q && hay(f).indexOf(q) < 0) return 'no';
    var cs = citySelected();
    if (cs.length && cs.indexOf(f.operatorCity) < 0 && cs.indexOf(f.addressCity) < 0) return 'no';
    if (state.openOnly && !(f.openPlay && f.openPlay.status === 'yes')) return 'no';
    if (state.excludePairs && f.openPlay && f.openPlay.solo === 'no') return 'no';
    var res = [];
    function tri(v) { return v === true ? true : v === false ? false : null; }
    if (state.toggles.walkIn) res.push(tri(f.openPlay ? f.openPlay.noReservation : null));
    if (state.toggles.parking) res.push(tri(parkingAvail(f)));
    if (state.bookOnly) res.push(bookTri(f));
    if (state.acOnly) { var ac = acState(f); res.push(ac === true || ac === 'mixed' || ac === 'some' ? true : ac === false ? false : null); }
    if (state.toggles.nearStation) {
      var w = f.station && f.station.walkMin;
      res.push(w == null ? null : w <= 10);
    }
    if (state.maxFee != null && !skipFee) {
      var fee = myFee(f);
      res.push(fee ? fee.yen <= state.maxFee : null);
    }
    if (state.minCourts != null) res.push(f.courtsMax == null ? null : f.courtsMax >= state.minCourts);
    if (res.indexOf(false) >= 0) return 'no';
    if (res.indexOf(null) >= 0) return state.includeUnknown ? 'ok' : 'unknown';
    return 'ok';
  }
  // 日程の一覧で、その枠の料金が上限に合うか: true / false / null（料金が分からない）
  function feeOk(f, x) {
    if (state.maxFee == null) return true;
    var fee = myFee(f, x);
    return fee ? fee.yen <= state.maxFee : null;
  }
  function activeFilterCount() {
    var n = citySelected().length ? 1 : 0;
    if (state.maxFee != null) n++;
    if (state.minCourts != null) n++;
    if (state.openOnly) n++;
    if (state.bookOnly) n++;
    if (state.acOnly) n++;
    if (state.excludePairs) n++;
    if (state.includeUnknown) n++;
    return n;
  }
  function anyFilter() {
    return !!(state.q || state.band || state.toggles.walkIn || state.toggles.nearStation || state.toggles.parking || activeFilterCount());
  }

  // ---------- 日程の一覧 ----------
  function sessionItems(date, opts) {
    opts = opts || {};
    var items = [], unknown = 0, calOnly = [];
    FAC.forEach(function (f) {
      var c = check(f, true);
      if (c === 'no') return;
      var op = f.openPlay || {};
      if (op.status !== 'yes') return;
      var info = S.dayInfo(f, date);
      if (info.closed) return; // 休館と分かっている日は、予定表を読んでいなくても候補に入れない
      // 日程が月の予定表にしか無い施設は、その日の枠が分かっていれば日付の一覧に入れ、
      // その月の予定表をまだ読んでいなければ別にまとめる
      if (op.calendarOnly && !(op.sessions || []).length && !info.sessions.length) {
        var cal = S.calendarFor(op, date);
        if (!(cal && cal.coverage === 'full')) {
          if (c === 'unknown') unknown++; else calOnly.push(f);
        }
        return;
      }
      var mine = [], feeUnknown = false;
      info.sessions.forEach(function (x) {
        if (!S.inBand(x, state.band)) return;
        var ok = feeOk(f, x);
        if (ok === false) return;
        if (ok === null && !state.includeUnknown) { feeUnknown = true; return; }
        var t = S.timing(x, date, now);
        if (opts.upcomingOnly && t === 'past') return;
        mine.push({ f: f, x: x, date: date, t: t });
      });
      // 未確認で外れた数は、この日に枠がある施設だけを数える
      if (c === 'unknown') { if (mine.length) unknown++; return; }
      if (feeUnknown && !mine.length) unknown++;
      items.push.apply(items, mine);
    });
    return { items: items, unknown: unknown, calOnly: calOnly };
  }
  function countFor(date) { return sessionItems(date, { upcomingOnly: true }).items.length; }

  function nextDateWith(from) {
    for (var i = 1; i <= 42; i++) {
      var d = S.addDays(from, i);
      var n = countFor(d);
      if (n) return { date: d, n: n };
    }
    return null;
  }

  var T_ORDER = { live: 0, soon: 1, later: 2, past: 3 };
  function sortSessions(items) {
    var key = state.sort;
    items.sort(function (a, b) {
      var pa = a.t === 'past' ? 1 : 0, pb = b.t === 'past' ? 1 : 0;
      if (pa !== pb) return pa - pb;
      // 「時間内はいつでも」の施設は、時間の決まった枠のあとにまとめる
      var aa = a.x.anytime ? 1 : 0, ab = b.x.anytime ? 1 : 0;
      if (aa !== ab) return aa - ab;
      if (key === 'distance' && state.origin) {
        var da = km(a.f), db = km(b.f);
        if (da != null && db != null && da !== db) return da - db;
      }
      if (key === 'fee') {
        var fa = myFee(a.f, a.x), fb = myFee(b.f, b.x);
        var ya = fa ? fa.yen : 1e9, yb = fb ? fb.yen : 1e9;
        if (ya !== yb) return ya - yb;
      }
      var ta = S.toMin(a.x.start), tb = S.toMin(b.x.start);
      if (ta !== tb) return ta - tb;
      return cmp(nameOf(a.f), nameOf(b.f));
    });
    return items;
  }

  function statusTag(x) {
    if (x.status === 'confirmed') return '<span class="tag strong">予定表で確認</span>';
    return '<span class="schedule-note">原則の日程</span>';
  }
  function timingBadge(t) {
    if (t === 'live') return '<span class="badge live">開催中</span>';
    if (t === 'soon') return '<span class="badge soon">まもなく</span>';
    if (t === 'past') return '<span class="badge done">終了</span>';
    return '';
  }
  function entryTags(f) {
    var op = f.openPlay || {};
    var out = [];
    if (op.noReservation === true) out.push('<span class="tag">事前予約なし</span>');
    else if (op.noReservation === false) out.push('<span class="tag">予約が必要</span>');
    if (op.ticket) out.push('<span class="tag">整理券・抽選あり</span>');
    if (op.eligibility) out.push('<span class="tag">利用条件あり</span>');
    return out.join('');
  }
  function alertTag(f, date) {
    return S.alertsOn(f, date).length ? '<span class="tag strong">お知らせあり</span>' : '';
  }
  function marks(f) {
    var h = '';
    if (ME.isWant(f.id)) h += '<span title="行きたい">' + icon('star-on') + '</span>';
    if (ME.isWent(f.id)) h += '<span title="行った">' + icon('check-on') + '</span>';
    return h ? '<span class="marks">' + h + '</span>' : '';
  }
  // 一覧の小さな写真（名前の右）。施設の写真を正方形に切り抜いて縮めた物で、設定の thumbAerial が true なら、写真の無い施設にも空中写真を出す
  // （img/t/<施設の id>.jpg。tools/build_thumbs.py が作る）。名前が隣にあるので、読み上げでは飛ばす
  function hasPhotoFile(f) { return (f.photos || []).some(function (p) { return p && p.file; }); }
  function thumbHtml(f) {
    if (!hasPhotoFile(f) && (CFG.thumbAerial === false || f.lat == null)) return '';
    return '<img class="thumb" src="img/t/' + esc(f.id) + '.jpg" width="48" height="48" alt="" loading="lazy" decoding="async">';
  }
  function thumbCredit() {
    return CFG.thumbAerial === false
      ? '小さな写真は、施設の写真を切り抜いて縮小したものです（撮影者と利用許諾は各施設の頁）。'
      : '小さな写真は、施設の写真（撮影者と利用許諾は各施設の頁）と' + ext(GSI_LIST, '地理院タイル') + 'の空中写真を、切り抜いて縮小したものです。';
  }

  function renderSessions() {
    var res = sessionItems(state.date);
    var items = sortSessions(res.items);
    var live = items.filter(function (i) { return i.t !== 'past'; });
    var past = items.filter(function (i) { return i.t === 'past'; });
    var band = state.band ? { am: '午前', pm: '午後', night: '夜' }[state.band] : '';
    $('listTitle').innerHTML = '<span class="lt-date">' + esc(longDate(state.date)) + (band ? '・' + band : '') + '</span>' +
      '<span class="lt-count">個人開放 <b class="num">' + live.length + '</b>件' +
      (past.length ? '<span class="muted">（終了 ' + past.length + '）</span>' : '') + '</span>';

    var h = '';
    if (!items.length) {
      h += emptySessions();
    } else {
      // 開始時刻順のときだけ、時刻の縦の線でつなぐ（ほかの並べ方では時刻が前後するので、ふつうの行のまま）
      var rail = state.sort === 'time';
      var timed = live.filter(function (i) { return !i.x.anytime; });
      var any = live.filter(function (i) { return i.x.anytime; });
      h += rail ? railHtml(timed, state.date === now.date) : timed.map(function (i) { return sessionRow(i); }).join('');
      // 見出しは群ごとの箱に入れる（上に貼りつく見出しが、次の群の見出しの裏に残って、2行目がはみ出さないように）
      if (any.length) {
        h += '<div class="grp"><div class="group-label">時間内ならいつでも入れる施設<span class="grp-sub">（大会・教室の時間を除く）</span></div>';
        any.forEach(function (i) { h += sessionRow(i); });
        h += '</div>';
      }
      if (past.length) {
        h += '<div class="grp"><div class="group-label">終わった枠</div>';
        var pastTimed = past.filter(function (i) { return !i.x.anytime; });
        h += rail ? railHtml(pastTimed, false) : pastTimed.map(function (i) { return sessionRow(i); }).join('');
        past.forEach(function (i) { if (i.x.anytime) h += sessionRow(i); });
        h += '</div>';
      }
    }
    if (res.calOnly.length) {
      h += '<details class="calonly"><summary>日程を月ごとの予定表で出している施設 <b class="num">' + res.calOnly.length + '</b></summary>';
      res.calOnly.forEach(function (f) {
        var cal = calendarLink(f, state.date);
        h += '<div class="calrow"><button type="button" data-open="' + esc(f.id) + '" data-key="cal|' + esc(f.id) + '">' + esc(nameOf(f)) + '</button>' +
          (cal ? '<a href="' + esc(cal.url) + '" target="_blank" rel="noopener">予定表</a>' : '') + '</div>';
      });
      h += '</details>';
    }
    h += unknownNote(res.unknown);
    $('list').innerHTML = h;
    return items;
  }

  // 開始時刻ごとに1つの丸を置き、同じ時刻に始まる枠は丸の下に続ける。
  // 今日は、いまの時刻の線を、これから始まる最初の枠の前に引く
  function railHtml(list, showNow) {
    if (!list.length) return '';
    var h = '<div class="tl">', prev = null, nowDone = !showNow;
    list.forEach(function (i) {
      if (!nowDone && S.toMin(i.x.start) > now.minutes) { h += nowLine(); nowDone = true; }
      h += sessionRow(i, { cls: i.x.start === prev ? 'tl-cont' : 'tl-head' });
      prev = i.x.start;
    });
    if (!nowDone) h += nowLine();
    return h + '</div>';
  }
  function nowLine() {
    var hh = Math.floor(now.minutes / 60), mm = now.minutes % 60;
    return '<div class="tl-now" aria-hidden="true"><span class="num">現在 ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm + '</span></div>';
  }

  function rowKey(i) { return i.f.id + '|' + i.date + '|' + i.x.id; }
  function sessionRow(i, opt) {
    opt = opt || {};
    var f = i.f, x = i.x;
    var tags = [];
    if (x.uncertain) tags.push('<span class="tag strong">実施を確認</span>');
    else tags.push(alertTag(f, i.date));
    if (x.lastEntry) tags.push('<span class="tag">受付 ' + esc(x.lastEntry) + 'まで</span>');
    tags.push(entryTags(f));
    if (x.room) tags.push('<span class="tag">' + esc(x.room) + '</span>');
    if (x.status === 'confirmed') tags.push(statusTag(x));
    if (x.changed) tags.push('<span class="tag strong">変更あり</span>');
    if (x.holidayUnknown) tags.push('<span class="tag">祝日の開放は未確認</span>');
    var time = x.anytime
      ? '<span class="row-time any"><b>随時</b><span>' + esc(x.start) + '〜' + esc(x.end) + '</span>'
      : '<span class="row-time"><b>' + esc(x.start) + '</b><span>〜' + esc(x.end) + '</span>';
    var closedEntry = S.entryClosed(x, i.date, now) && S.toMin(x.end) > now.minutes;
    var badge = closedEntry ? '<span class="badge done">受付終了</span>' : x.anytime && i.t !== 'past' ? '' : timingBadge(i.t);
    return '<button type="button" class="row' + (i.t === 'past' ? ' past' : '') + (i.t === 'live' ? ' live' : '') + (state.sel === f.id ? ' sel' : '') + (opt.cls ? ' ' + opt.cls : '') + '" data-id="' + esc(f.id) + '" data-key="' + esc(rowKey(i)) + '" data-open="' + esc(f.id) + '">' +
      time + badge + (x.status === 'confirmed' ? '' : statusTag(x)) + '</span>' +
      '<span class="row-main">' + thumbHtml(f) + '<h3>' + esc(nameOf(f)) + '</h3>' + rowFacts(f, x) + '<p class="meta">' + metaLine(f) + '</p><span class="tags">' + tags.join('') + '</span></span>' +
      '<span class="row-state">' + marks(f) + '</span></button>';
  }

  function emptySessions() {
    var h = '<div class="empty"><p>この日に条件に合う個人開放はありません。</p>';
    var nx = nextDateWith(state.date);
    h += '<div class="btns">';
    if (nx) h += '<button type="button" class="btn primary" data-goto="' + nx.date + '">' + esc(shortDate(nx.date)) + 'は ' + nx.n + '件</button>';
    if (anyFilter()) h += '<button type="button" class="btn" data-clear>条件をすべて解除</button>';
    h += '</div>';
    if (!nx) h += '<p class="muted">6週間先まで探しましたが、条件に合う枠は見つかりませんでした。</p>';
    return h + '</div>';
  }
  function unknownNote(n) {
    if (!n) return '';
    return '<div class="empty"><p class="muted">情報が未確認のため外れた施設が ' + n + '件あります。</p>' +
      '<div class="btns"><button type="button" class="btn" data-include-unknown>未確認の施設も表示</button></div></div>';
  }

  // ---------- 施設の一覧 ----------
  function facilityItems() {
    var list = [], unknown = 0;
    FAC.forEach(function (f) {
      var c = check(f);
      if (c === 'unknown') { unknown++; return; }
      if (c === 'ok') list.push({ f: f, next: S.nextSessions(f, now, 1)[0] || null });
    });
    var key = state.sort;
    list.sort(function (a, b) {
      if (key === 'distance' && state.origin) {
        var da = km(a.f), db = km(b.f);
        if (da == null) return 1; if (db == null) return -1;
        return da - db;
      }
      if (key === 'fee') {
        var fa = myFee(a.f), fb = myFee(b.f);
        return (fa ? fa.yen : 1e9) - (fb ? fb.yen : 1e9) || cmp(nameOf(a.f), nameOf(b.f));
      }
      if (key === 'courts') return (b.f.courtsMax || 0) - (a.f.courtsMax || 0) || cmp(nameOf(a.f), nameOf(b.f));
      if (key === 'city') {
        return (CITY_ORDER.indexOf(cityOf(a.f)) - CITY_ORDER.indexOf(cityOf(b.f))) || cmp(nameOf(a.f), nameOf(b.f));
      }
      // 次の個人開放が早い順。無いものは後ろ
      var ka = a.next ? a.next.date + (a.next.start || '') : '9999';
      var kb = b.next ? b.next.date + (b.next.start || '') : '9999';
      return cmp(ka, kb) || (CITY_ORDER.indexOf(cityOf(a.f)) - CITY_ORDER.indexOf(cityOf(b.f)));
    });
    return { list: list, unknown: unknown };
  }

  function openPlayLine(f, next) {
    var op = f.openPlay || {};
    if (op.status === 'no') return '<p class="next muted">バドミントンの個人開放なし' + (bookTri(f) === true ? '（団体で借りられる）' : '') + '</p>';
    if (op.status !== 'yes') return '<p class="next muted">個人開放は未確認</p>';
    var sum = S.summarize(f);
    var h = '<p class="next"><span class="next-item">個人開放 ' + esc(sum || '') + '</span>';
    if (next) h += '<span class="next-item nowrap">次は <b>' + esc(shortDate(next.date)) + ' ' + esc(next.anytime ? '随時' : next.start) + '</b></span>';
    else if (!op.calendarOnly) h += '<span class="next-item muted">6週間内の枠なし</span>';
    return h + '</p>';
  }

  function renderFacilities() {
    var res = facilityItems();
    $('listTitle').innerHTML = '<span class="lt-count">施設 <b class="num">' + res.list.length + '</b>件</span>';
    var h = '';
    if (!res.list.length) {
      h = '<div class="empty"><p>条件に合う施設はありません。</p><div class="btns">' +
        (anyFilter() ? '<button type="button" class="btn" data-clear>条件をすべて解除</button>' : '') + '</div></div>';
    }
    res.list.forEach(function (it) {
      var f = it.f;
      var tags = [];
      // 今は貸していない施設（工事で休館など）は、一覧でもいちばん前に出す
      if (bookPaused(f)) tags.push('<span class="tag">団体の貸切は休止中</span>');
      if (f.courtsMax) tags.push('<span class="tag">最大' + f.courtsMax + '面</span>');
      if (f.parking && f.parking.available === true) tags.push('<span class="tag">駐車場あり</span>');
      if (isBasic(f) && f.kind) tags.push('<span class="tag">' + esc(f.kind) + '</span>');
      tags.push(entryTags(f));
      h += '<button type="button" class="row fcard' + (state.sel === f.id ? ' sel' : '') + '" data-id="' + esc(f.id) + '" data-key="f|' + esc(f.id) + '" data-open="' + esc(f.id) + '">' +
        '<span class="row-main">' + thumbHtml(f) + '<h3>' + esc(nameOf(f)) + '</h3>' + rowFacts(f) + '<p class="meta">' + metaLine(f) + '</p>' +
        openPlayLine(f, it.next) + '<span class="tags">' + tags.join('') + '</span></span>' +
        '<span class="row-state">' + marks(f) + '</span></button>';
    });
    h += unknownNote(res.unknown);
    $('list').innerHTML = h;
    return res.list;
  }

  // ---------- 並べ方 ----------
  function sortOptions() {
    var o = state.view === 'sessions'
      ? [['time', '開始時刻順'], ['distance', '近い順'], ['fee', '安い順']]
      : [['next', '次の開放順'], ['distance', '近い順'], ['fee', '安い順'], ['courts', '面数が多い順'], ['city', '市町村順']];
    var sel = $('sort');
    sel.innerHTML = o.map(function (x) {
      return '<option value="' + x[0] + '">' + x[1] + '</option>';
    }).join('');
    if (!o.some(function (x) { return x[0] === state.sort; }) || (state.sort === 'distance' && !state.origin)) {
      state.sort = state.view === 'sessions' ? 'time' : 'next';
    }
    sel.value = state.sort;
  }

  // ---------- 日付の帯 ----------
  function renderStrip() {
    var days = CFG.days || 14;
    var h = '';
    for (var i = 0; i < days; i++) {
      var d = S.addDays(now.date, i);
      var n = countFor(d);
      var w = rel(d) || wk(d);
      var hol = S.isHoliday(d);
      var wd = S.weekday(d), p = S.parts(d);
      var wkCls = wd === 'sat' ? ' sat' : wd === 'sun' ? ' sun' : '';
      h += '<button type="button" class="day' + (n ? '' : ' zero') + (hol ? ' hol' : '') + wkCls + (i === 0 ? ' today' : '') + '" role="option" data-date="' + d + '" aria-selected="' + (d === state.date) + '" aria-label="' + esc(longDate(d)) + (hol ? '（祝日）' : '') + ' ' + n + '件">' +
        '<span class="day-w">' + esc(w) + '</span><span class="day-d">' + (i > 0 && p.d === 1 ? '<small class="day-m">' + p.m + '/</small>' : '') + p.d + '</span><span class="day-n">' + (n ? n + '件' : '–') + '</span></button>';
    }
    $('strip').innerHTML = h;
    var cur = $('strip').querySelector('[aria-selected="true"]');
    if (cur && cur.scrollIntoView) {
      var strip = $('strip');
      var left = cur.offsetLeft - strip.clientWidth / 2 + cur.clientWidth / 2;
      strip.scrollTo({ left: Math.max(0, left), behavior: 'auto' });
    }
  }

  // ---------- 全体の描き直し ----------
  var lastItems = [];
  function render() {
    var app = $('app');
    app.classList.toggle('view-facilities', state.view === 'facilities');
    $('tabSessions').setAttribute('aria-selected', state.view === 'sessions');
    $('tabFacilities').setAttribute('aria-selected', state.view === 'facilities');
    document.querySelectorAll('[data-band]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.band === state.band); });
    document.querySelectorAll('[data-toggle]').forEach(function (b) { b.setAttribute('aria-pressed', !!state.toggles[b.dataset.toggle]); });
    var qc = $('qClear');
    if (qc) qc.hidden = !state.q;
    var n = activeFilterCount();
    $('filterCount').hidden = !n;
    $('filterCount').textContent = n;
    renderActiveFilters();
    sortOptions();
    $('homeChoice').textContent = state.home ? (state.home === 'tama-out' ? '多摩地区外' : state.home) : 'お住まい';
    $('homeChoice').classList.toggle('on', !!state.home);
    $('homeChoice').setAttribute('aria-label', '住んでいる市町村: ' + (state.home ? (state.home === 'tama-out' ? '多摩地区の外' : state.home) : '未選択'));
    if (state.view === 'sessions') { renderStrip(); lastItems = renderSessions(); }
    else { lastItems = renderFacilities(); }
    renderFoot();
    updateMarkers();
    refreshPopup();
    syncTabbar();
  }

  function renderActiveFilters() {
    var box = $('activeFilters');
    if (!box) return;
    var pills = [];
    citySelected().forEach(function (c) {
      pills.push('<button type="button" class="af-chip" data-rm-city="' + esc(c) + '" aria-label="' + esc(c) + 'の絞り込みを解除">' + esc(c) + '<span class="af-x" aria-hidden="true">×</span></button>');
    });
    if (state.maxFee != null) pills.push('<button type="button" class="af-chip" data-rm="maxFee" aria-label="料金の絞り込みを解除">' + state.maxFee + '円まで<span class="af-x" aria-hidden="true">×</span></button>');
    if (state.minCourts != null) pills.push('<button type="button" class="af-chip" data-rm="minCourts" aria-label="面数の絞り込みを解除">' + state.minCourts + '面以上<span class="af-x" aria-hidden="true">×</span></button>');
    if (state.excludePairs) pills.push('<button type="button" class="af-chip" data-rm="excludePairs" aria-label="人数の絞り込みを解除">2人以上を除く<span class="af-x" aria-hidden="true">×</span></button>');
    if (state.openOnly) pills.push('<button type="button" class="af-chip" data-rm="openOnly" aria-label="個人開放の絞り込みを解除">個人開放あり<span class="af-x" aria-hidden="true">×</span></button>');
    if (state.bookOnly) pills.push('<button type="button" class="af-chip" data-rm="bookOnly" aria-label="団体予約の絞り込みを解除">団体予約できる<span class="af-x" aria-hidden="true">×</span></button>');
    if (state.acOnly) pills.push('<button type="button" class="af-chip" data-rm="acOnly" aria-label="冷暖房の絞り込みを解除">冷暖房あり<span class="af-x" aria-hidden="true">×</span></button>');
    if (state.includeUnknown) pills.push('<button type="button" class="af-chip" data-rm="includeUnknown" aria-label="未確認を含む設定を解除">未確認を含む<span class="af-x" aria-hidden="true">×</span></button>');
    if (!pills.length) { box.hidden = true; box.innerHTML = ''; return; }
    if (pills.length >= 2) pills.push('<button type="button" class="af-clear" data-rm="modalAll">すべて解除</button>');
    box.innerHTML = pills.join('');
    box.hidden = false;
  }

  function renderFoot() {
    var cities = {};
    FAC.forEach(function (f) { if (f.operatorCity) cities[f.operatorCity] = 1; });
    var checked = META.checked ? jpRange(META.checked, META.checkedTo) : '';
    var html = '<span class="solo-note">1人参加の表示がない施設は、公式に記載がありません。</span><span>掲載 ' + FAC.length + '施設（' + Object.keys(cities).length + '市町村）' + (checked ? ' · ' + esc(checked) + 'に公式ページで確認' : '') + '</span>' +
      '<span class="thumb-credit">' + thumbCredit() + '</span>' +
      '<button type="button" data-about>このサイトについて</button>';
    $('foot').innerHTML = html;
    // 電話では一覧の最後に置く（下に固定すると一覧が狭くなる）
    var inline = document.createElement('div');
    inline.className = 'foot foot-inline';
    inline.innerHTML = html;
    $('list').appendChild(inline);
  }

  // ---------- 地図 ----------
  var map = null, markers = {}, popup = null, youMarker = null, mapReady = false;

  function initMap() {
    if (!window.maplibregl) { mapFail(); return; }
    try {
      map = new maplibregl.Map({
        container: 'map',
        style: CFG.mapStyle,
        center: CFG.center || [139.42, 35.68],
        zoom: CFG.zoom || 10.2,
        minZoom: 8,
        maxZoom: 18,
        attributionControl: { compact: true },
        localIdeographFontFamily: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", sans-serif',
        cooperativeGestures: false
      });
    } catch (e) { mapFail(); return; }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    var failTimer = setTimeout(function () { if (!mapReady) mapFail(); }, 12000);
    map.on('style.load', function () {
      mapReady = true;
      clearTimeout(failTimer);
      relabel();
      fitAll(false);
    });
    map.on('error', function (e) {
      if (!mapReady && e && e.error && /style|Failed to fetch|NetworkError/i.test(String(e.error.message || ''))) {
        clearTimeout(failTimer);
        mapFail();
      }
    });
    FAC.forEach(function (f) {
      if (f.lat == null || f.lng == null) return;
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'pin';
      el.setAttribute('aria-label', nameOf(f));
      el.dataset.id = f.id;
      el.addEventListener('click', function (ev) { ev.stopPropagation(); select(f.id, { fly: narrow.matches, popup: true, scroll: true }); });
      el.addEventListener('mouseenter', function () { hoverRow(f.id, true); });
      el.addEventListener('mouseleave', function () { hoverRow(f.id, false); });
      markers[f.id] = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([f.lng, f.lat]).addTo(map);
    });
    // 最初の一覧は地図より先に描くので、ピンの中身はここで一覧と同じ状態にする
    updateMarkers();
    applyPadding();
  }

  // 地名を日本語だけにする
  function relabel() {
    var style = map.getStyle();
    (style.layers || []).forEach(function (l) {
      if (l.type !== 'symbol') return;
      var tf = map.getLayoutProperty(l.id, 'text-field');
      if (tf && JSON.stringify(tf).indexOf('name') >= 0 && JSON.stringify(tf).indexOf('ref') < 0) {
        map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ja'], ['get', 'name']]);
      }
    });
  }

  function mapFail() {
    if ($('mapwrap').querySelector('.map-fail')) return;
    var d = document.createElement('div');
    d.className = 'map-fail';
    d.innerHTML = '<p>地図を読み込めませんでした。一覧と施設の詳細はそのまま使えます。</p>';
    $('mapwrap').appendChild(d);
  }

  function applyPadding() {
    if (!map) return;
    var pad = { top: 60, right: 20, left: 20, bottom: 20 };
    if (narrow.matches) pad.bottom = state.sheet === 'peek' ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--peek-h')) || 190) + 16 : 20;
    map.setPadding(pad);
  }

  function fitAll(animate) {
    if (!map) return;
    var pts = FAC.filter(function (f) { return f.lat != null && check(f) === 'ok'; });
    if (!pts.length) pts = FAC.filter(function (f) { return f.lat != null; });
    if (!pts.length) return;
    var b = new maplibregl.LngLatBounds();
    pts.forEach(function (f) { b.extend([f.lng, f.lat]); });
    map.fitBounds(b, { padding: 50, maxZoom: 14, duration: animate ? 600 : 0 });
  }

  function updateMarkers() {
    if (!map) return;
    var onDate = {};
    if (state.view === 'sessions') {
      lastItems.forEach(function (i) {
        if (i.t === 'past') return;
        if (!onDate[i.f.id]) onDate[i.f.id] = [];
        onDate[i.f.id].push(i.x.anytime ? '随時' : i.x.start);
      });
    }
    FAC.forEach(function (f) {
      var m = markers[f.id];
      if (!m) return;
      var el = m.getElement();
      // 日程の一覧では料金を枠ごとに比べたので、一覧に枠が出た施設はそのまま出す
      var ok = state.view === 'sessions' && onDate[f.id] ? true : check(f) === 'ok';
      el.style.display = ok ? '' : 'none';
      var on, label = '';
      if (state.view === 'sessions') {
        on = !!onDate[f.id];
        if (on) label = onDate[f.id][0] + (onDate[f.id].length > 1 ? ' 他' : '');
      } else {
        on = !!(f.openPlay && f.openPlay.status === 'yes');
      }
      var html = label ? '<span class="pin-pill">' + esc(label) + '</span>' : '<span class="pin-dot"></span>';
      if (el.innerHTML !== html) el.innerHTML = html;
      el.classList.toggle('on', on);
      el.classList.toggle('dim', state.view === 'sessions' && !on);
      el.classList.toggle('sel', state.sel === f.id);
      el.setAttribute('aria-label', (nameOf(f).indexOf(cityOf(f).replace(/[市町村]$/, '')) >= 0 ? '' : cityOf(f) + ' ') + nameOf(f) + (label ? '（' + (label === '随時' ? '時間内はいつでも' : label + 'から') + '）' : ''));
      el.parentNode && (el.style.zIndex = state.sel === f.id ? 4 : on ? 2 : 1);
    });
  }

  function hoverRow(id, on) {
    document.querySelectorAll('.row[data-id="' + id + '"]').forEach(function (r) { r.classList.toggle('hover', on); });
  }
  function hoverPin(id, on) {
    var m = markers[id];
    if (m) m.getElement().classList.toggle('hover', on);
  }

  function popupHtml(f) {
    var op = f.openPlay || {};
    var rows = [];
    if (state.view === 'sessions') {
      var all = lastItems.filter(function (i) { return i.f.id === f.id; });
      var list = all.filter(function (i) { return i.t !== 'past'; }).map(function (i) { return i.x; });
      if (!list.length && all.length) rows.push(['日時', esc(shortDate(state.date)) + ' ' + (state.date === now.date ? '今日の受付は終わりました' : 'この日の枠は終わりました')]);
      if (list.length) {
        var shown = list.slice(0, 3).map(function (x) { return esc((x.anytime ? '随時 ' : '') + x.start + '〜' + x.end + (x.lastEntry ? '（受付 ' + x.lastEntry + 'まで）' : '')); }).join('、');
        rows.push(['日時', esc(shortDate(state.date)) + ' ' + shown + (list.length > 3 ? ' ほか' + (list.length - 3) + '枠' : '')]);
        rows.push(['日程', list[0].status === 'confirmed' ? '予定表で確認' : '原則の日程（予定表で確認を）']);
        var uncs = list.filter(function (x) { return x.uncertain; }), unc = uncs[0];
        // 一部の枠だけの確認なら、どの枠の話かを添える
        if (unc) rows.push(['確認', esc((uncs.length < list.length ? unc.start + '〜' + unc.end + 'の枠: ' : '') + unc.uncertain)]);
      }
      var al = S.alertsOn(f, state.date);
      if (al.length) rows.push(['お知らせ', esc(al[0].text)]);
    }
    if (op.status === 'yes') rows.push(['曜日', esc(S.summarize(f) || '未確認')]);
    else rows.push(['個人開放', op.status === 'no' ? 'なし' : '未確認']);
    var fee = feeText(f, true);
    if (state.view === 'sessions' && list && list.length) {
      // その日の枠の料金。枠で違うときは幅で出す
      var fs = uniq(list.map(function (x) { return feeText(f, true, x); }));
      if (fs.length === 1) fee = fs[0];
      else if (fs.length > 1) {
        var ys = list.map(function (x) { var m = myFee(f, x); return m ? m.yen : null; }).filter(function (v) { return v != null; });
        fee = '大人' + yen(Math.min.apply(null, ys)) + '〜' + yen(Math.max.apply(null, ys)) + '（枠で異なる）';
      }
    }
    rows.push(['料金', fee ? esc(fee) : '<span class="unk">未確認</span>']);
    var solo = op.status === 'yes' ? soloText(f) : '';
    if (solo) rows.push(['参加', esc(solo)]);
    var th = thumbHtml(f);
    var mk = marks(f);
    return '<div class="pop' + (th ? ' has-thumb' : '') + '">' + th + '<div class="pop-head"><h3>' + esc(nameOf(f)) + '</h3>' + mk + '</div><p class="meta">' + metaLine(f) + '</p>' +
      '<dl>' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>' +
      '<button type="button" class="btn primary" data-open="' + esc(f.id) + '">詳細を見る</button></div>';
  }

  function select(id, opt) {
    opt = opt || {};
    state.sel = id;
    document.querySelectorAll('.row.sel').forEach(function (r) { r.classList.remove('sel'); });
    var row = document.querySelector('.row[data-id="' + id + '"]');
    if (row) {
      row.classList.add('sel');
      if (opt.scroll) {
        if (!narrow.matches) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        else if (state.sheet === 'peek') {
          var list = $('list');
          if (list && list.getBoundingClientRect && row.getBoundingClientRect) {
            var top = list.scrollTop + row.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
            list.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
          }
        }
      }
    }
    updateMarkers();
    var f = BY[id];
    if (!map || !f || f.lat == null) return;
    if (opt.fly) {
      var peekMap = narrow.matches && state.sheet === 'peek';
      map.easeTo({ center: [f.lng, f.lat], zoom: Math.max(map.getZoom(), 12.5), offset: peekMap ? [0, 56] : [0, 0], duration: 500 });
    }
    if (opt.popup) openPopup(f);
  }

  // 吹き出しは、開いている施設を覚えておき、一覧を描き直すたびに同じ枠・料金・受付の状態へ合わせる
  var popupId = null, popupShown = '';
  function openPopup(f) {
    if (popup) popup.remove();
    var html = popupHtml(f);
    var popOpts = { offset: 14, maxWidth: '300px', focusAfterOpen: false };
    if (narrow.matches && state.sheet === 'peek') popOpts.anchor = 'bottom';
    var p = new maplibregl.Popup(popOpts)
      .setLngLat([f.lng, f.lat]).setHTML(html).addTo(map);
    p.on('close', function () { if (popup === p) { popup = null; popupId = null; popupShown = ''; } });
    p.getElement().addEventListener('click', onListClick);
    popup = p; popupId = f.id; popupShown = html;
  }

  function refreshPopup() {
    if (!popup || !popupId) return;
    var id = popupId, f = BY[id], m = markers[id];
    var el = popup.getElement();
    var a = document.activeElement;
    var had = !!(el && a && el.contains(a));
    // 条件に合わなくなってピンが消えたら、吹き出しも閉じる（中にあったフォーカスは一覧の行か見出しへ）
    if (!f || !m || m.getElement().style.display === 'none') {
      popup.remove();
      if (had) (document.querySelector('.row[data-id="' + id + '"]') || $('listTitle')).focus({ preventScroll: true });
      return;
    }
    var html = popupHtml(f);
    if (html === popupShown) return;   // 変わらないときは触らない（読み上げとフォーカスを乱さない）
    var onClose = had && a.classList.contains('maplibregl-popup-close-button');
    popup.setHTML(html);
    popupShown = html;
    if (had) {
      var b = onClose ? el.querySelector('.maplibregl-popup-close-button') : el.querySelector('[data-open]');
      if (b) b.focus({ preventScroll: true });
    }
  }

  // ---------- 現在地 ----------
  var locating = false;
  function locate(quiet) {
    if (locating) return;
    if (!navigator.geolocation) { sortOptions(); if (!quiet) toast('この端末では現在地を使えません'); return; }
    locating = true;
    $('sort').disabled = true;
    $('locate').disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      locating = false;
      $('sort').disabled = false;
      $('locate').disabled = false;
      state.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $('locate').classList.add('on');
      state.sort = 'distance';
      if (map) {
        if (!youMarker) {
          var el = document.createElement('div');
          el.className = 'you-dot';
          el.setAttribute('aria-label', '現在地');
          youMarker = new maplibregl.Marker({ element: el }).setLngLat([state.origin.lng, state.origin.lat]).addTo(map);
        } else youMarker.setLngLat([state.origin.lng, state.origin.lat]);
        map.easeTo({ center: [state.origin.lng, state.origin.lat], zoom: 12, duration: 600 });
      }
      render();
      if (!quiet) toast('現在地から近い順に並べました（距離は直線）');
    }, function () {
      sortOptions();
      locating = false;
      $('sort').disabled = false;
      $('locate').disabled = false;
      if (!quiet) {
        toast('現在地を使えませんでした。並べ方を戻しました');
        fitAll(true);
      }
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  }
  var noteTimer = null;
  function note(text) {
    var n = $('mapNote');
    n.textContent = text;
    n.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { n.hidden = true; }, 6000);
  }
  var toastTimer = null;
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2800);
  }

  // ---------- 施設の詳細 ----------
  var lastFocus = null, lastKey = null;

  // 選んだ日の月の予定表。その月のものが無ければ、月を決めていない一覧のページ
  function calendarLink(f, date) {
    var op = f.openPlay || {};
    var cals = (op.calendars || []).filter(function (c) { return c && safeUrl(c.url); });
    var m = S.monthOf(date || now.date);
    return cals.filter(function (c) { return c.month === m; })[0] || cals.filter(function (c) { return !c.month; })[0] || null;
  }
  // ほかの月の予定表。選んだ日より前の月は参考として出す
  function otherCalendars(f, date) {
    var m = S.monthOf(date || now.date);
    return ((f.openPlay || {}).calendars || []).filter(function (c) { return c && c.month && c.month !== m && safeUrl(c.url); })
      .sort(function (a, b) { return cmp(a.month, b.month); });
  }
  function monthJa(m) { return +String(m).slice(5, 7) + '月'; }
  // その月の予定表を日程に入れたか: 'full' | 'partial' | 'none'
  function calState(f, date) {
    var c = S.calendarFor(f.openPlay || {}, date);
    return c && (c.coverage === 'full' || c.coverage === 'partial') ? c.coverage : 'none';
  }

  // 基本の情報だけの施設のページでは、調べていない項目（未確認）の行を出さない
  var dlHideUnknown = false;
  function dl(rows) {
    if (dlHideUnknown) rows = rows.filter(function (r) { return !(r[1] == null || r[1] === ''); });
    if (!rows.length) return '';
    return '<dl class="spec">' + rows.map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd>' + (r[1] == null || r[1] === '' ? '<span class="unk">未確認</span>' : r[1]) + '</dd>';
    }).join('') + '</dl>';
  }
  function listHtml(arr) {
    if (!arr || !arr.length) return null;
    return '<ul>' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
  }
  function feeRows(f) {
    var fees = (f.openPlay && f.openPlay.fees) || [];
    if (!fees.length) return null;
    return fees.map(function (x) {
      return esc((x.who || '') + (x.area ? '（' + x.area + '）' : '') + ' ' + (typeof x.yen === 'number' ? yen(x.yen) : '未確認') + (x.per ? ' / ' + x.per : ''));
    }).join('<br>') + (f.openPlay.localNote ? '<br><span class="muted">' + esc(f.openPlay.localNote) + '</span>' : '') +
      (f.openPlay.feeNote ? '<br><span class="muted">' + esc(f.openPlay.feeNote) + '</span>' : '');
  }
  function daysLabel(r) {
    var d = (r.days || []).map(function (k) { return S.DAY_JA[k]; }).join('・');
    var head = r.nth && r.nth.length ? '第' + r.nth.join('・') + ' ' : '毎週 ';
    if (!(r.nth && r.nth.length) && (r.days || []).length === 7) { head = ''; d = '毎日'; }
    var extra = [];
    if (r.months && r.months.length) extra.push(r.months.join('・') + '月');
    if (r.validFrom || r.validThrough) extra.push((r.validFrom ? md(r.validFrom) : '') + '〜' + (r.validThrough ? md(r.validThrough) : ''));
    if (r.anytime) extra.push('時間内はいつでも');
    return head + d + (extra.length ? '（' + extra.join('、') + '）' : '');
  }
  function dayLabel(s) { return md(s) + '（' + wk(s) + (S.holidayName(s) ? '・祝' : '') + '）'; }
  function uniq(arr) { return arr.filter(function (v, i) { return v && arr.indexOf(v) === i; }); }

  // 同じ枠を区分に分けたもの（group が同じで、続いているもの）を、1つの時間の幅にまとめる
  function spans(list) {
    var out = [];
    list.forEach(function (x) {
      var last = out[out.length - 1];
      var gap = last ? S.toMin(x.start) - S.toMin(last.end) : null;
      if (last && x.group && last.group === x.group && gap !== null && gap >= 0 && gap <= 20) {
        last.end = x.end;
        last.n++;
        return;
      }
      out.push({ group: x.group, start: x.start, end: x.end, room: x.room || '', n: 1, anytime: x.anytime });
    });
    return out;
  }
  function spanText(sp) {
    return (sp.anytime ? '時間内はいつでも ' : '') + sp.start + '〜' + sp.end + (sp.n > 1 ? '（' + sp.n + '区分）' : '');
  }

  // 選んだ日の1枠
  function slotHtml(f, x, d, show) {
    show = show || { room: true, fee: true };
    var t = S.timing(x, d, now);
    var closedEntry = S.entryClosed(x, d, now) && S.toMin(x.end) > now.minutes;
    var badge = closedEntry ? '<span class="badge done">受付終了</span>' : x.anytime && t !== 'past' ? '' : timingBadge(t);
    var tags = [];
    if (x.uncertain) tags.push('<span class="tag strong">実施を確認</span>');
    if (x.lastEntry) tags.push('<span class="tag">受付 ' + esc(x.lastEntry) + 'まで</span>');
    tags.push(statusTag(x));
    if (x.changed) tags.push('<span class="tag strong">変更あり</span>');
    if (x.holidayUnknown) tags.push('<span class="tag">祝日の開放は未確認</span>');
    return '<li' + (t === 'past' ? ' class="past"' : '') + '><span class="s-time">' + esc(x.start + '〜' + x.end) + '</span>' +
      '<span class="s-main">' + (show.fee ? '<span class="slot-fee">' + feeHtml(f, false, x) + '</span>' : '') + (x.anytime ? '<b>時間内はいつでも</b>' : '') + (show.room && x.room ? '<span>' + esc(x.room) + '</span>' : '') +
      '<span class="tags">' + tags.join('') + '</span></span><span class="s-state">' + badge + '</span></li>';
  }
  function nextOpenDay(f, d) {
    for (var i = 1; i <= 42; i++) {
      var s = S.addDays(d, i);
      var x = S.dayInfo(f, s).sessions[0];
      if (x) return { date: s, start: x.start, anytime: x.anytime };
    }
    return null;
  }

  // 選んだ日の個人開放。詳細の先頭に出す
  function dayQuickHtml(f, d) {
    var op = f.openPlay || {};
    if (op.calendarOnly && calState(f, d) !== 'full') return '';
    var off = S.diffDays(now.date, d);
    var startIdx = off >= 7 ? Math.min(Math.max(0, off - 3), 35) : 0;
    var cells = [];
    for (var i = 0; i < 7; i++) {
      var s = S.addDays(now.date, startIdx + i);
      var info = S.dayInfo(f, s);
      var open = info.closed ? [] : info.sessions.filter(function (x) { return !(s === now.date && S.timing(x, s, now) === 'past'); });
      var cur = s === d, hol = S.isHoliday(s);
      var w = rel(s) || wk(s);
      var mark = open.length ? '<span class="dd-dot" aria-hidden="true"></span>'
        : '<span class="dd-mark" aria-hidden="true">' + (info.closed ? '休' : '–') + '</span>';
      var stText = open.length ? ' 個人開放 ' + open.length + '枠' : info.closed ? ' 休館' : ' 個人開放なし';
      cells.push('<button type="button" class="dd-btn' + (open.length ? ' has' : ' off') + (cur ? ' cur' : '') + (hol ? ' hol' : '') + '" data-day="' + s + '" aria-pressed="' + cur + '" aria-label="' + esc(longDate(s) + stText) + '">' +
        '<span class="dd-w">' + esc(w) + '</span><span class="dd-d num">' + S.parts(s).d + '</span>' + mark + '</button>');
    }
    return '<div class="day-quick" role="group" aria-label="この施設の直近の日程">' + cells.join('') + '</div>';
  }

  function dayTimesHtml(f, d) {
    var op = f.openPlay || {};
    var info = S.dayInfo(f, d);
    var canPrev = d > now.date, canNext = S.diffDays(now.date, d) < 41;
    var step = '<span class="day-step">' +
      (canPrev ? '<button type="button" class="day-step-btn" data-day="' + S.addDays(d, -1) + '" aria-label="前の日">‹</button>' : '') +
      (canNext ? '<button type="button" class="day-step-btn" data-day="' + S.addDays(d, 1) + '" aria-label="次の日">›</button>' : '') +
      '</span>';
    var h = '<div class="day-head-row"><h2 id="dDayHead" tabindex="-1">' + esc((rel(d) ? rel(d) + ' ' : '') + longDate(d)) +
      (info.holiday ? '<small>' + esc(info.holiday) + '</small>' : '') + '</h2>' + step + '</div>' + dayQuickHtml(f, d);
    if (info.closed) {
      var reason = info.closed.reason || '';
      var nc = nextOpenDay(f, d);
      return h + '<p class="day-msg"><b>' + (info.closed.sure === false ? '休館の可能性があります' : '休館です') + '</b>' +
        (reason && !/^休館日?$/.test(reason) ? '<span class="muted">' + esc(reason) + '</span>' : '') + '</p>' +
        (nc ? '<div class="linkrow"><button type="button" class="btn" data-day="' + nc.date + '">次は ' + esc(dayLabel(nc.date) + ' ' + (nc.anytime ? '時間内はいつでも' : nc.start + '〜')) + '</button></div>' : '');
    }
    if (info.sessions.length) {
      // 枠が2つ以上で、場所や料金がどれも同じなら、上に1回だけ書く
      var many = info.sessions.length > 1;
      var room0 = info.sessions[0].room || '', fee0 = feeText(f, false, info.sessions[0]);
      var sameRoom = many && !!room0 && info.sessions.every(function (x) { return (x.room || '') === room0; });
      var sameFee = many && !!fee0 && info.sessions.every(function (x) { return feeText(f, false, x) === fee0; });
      if (sameRoom || sameFee) h += '<p class="day-sub">' + (sameRoom ? esc(room0) : '') + (sameRoom && sameFee ? '・' : '') + (sameFee ? feeHtml(f, false, info.sessions[0]) : '') + '</p>';
      h += '<ul class="slots">' + info.sessions.map(function (x) { return slotHtml(f, x, d, { room: !sameRoom, fee: !sameFee }); }).join('') + '</ul>';
      var unsure = uniq(info.sessions.map(function (x) { return x.uncertain; }));
      if (unsure.length) h += '<div class="alert" role="note"><b>行く前に確かめてください</b>' + unsure.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '</div>';
      var notes = uniq(info.sessions.map(function (x) { return x.note; }));
      if (notes.length) h += '<p class="day-note">' + notes.map(esc).join('<br>') + '</p>';
    }
    if (info.cancelled.length) {
      h += '<ul class="slots off">' + spans(info.cancelled).map(function (sp) {
        return '<li><span class="s-time">' + esc(sp.start + '〜' + sp.end) + '</span><span class="s-main">個人開放なし' +
          (sp.room ? '<span>' + esc(sp.room) + '</span>' : '') + '</span><span></span></li>';
      }).join('') + '</ul>';
      var why = uniq(info.cancelled.map(function (x) { return x.note; }));
      if (why.length) h += '<p class="day-note">' + why.map(esc).join('<br>') + '</p>';
    }
    if (!info.sessions.length) {
      var msg = '';
      if (info.cancelled.length) msg = '';
      else if (op.calendarOnly && calState(f, d) !== 'full') {
        msg = esc('この日の個人開放は、' + monthJa(S.monthOf(d)) + 'の予定表で確かめてください。');
      } else if (info.holiday && op.holidays === 'no') msg = '祝日のため、個人開放はありません。';
      else if (calState(f, d) === 'full') msg = 'この日は個人開放がありません（予定表で確認）。';
      else msg = '原則の日程では、この日の個人開放はありません。';
      if (msg) h += '<p class="day-msg">' + msg + '</p>';
      var nx = nextOpenDay(f, d);
      if (nx) h += '<div class="linkrow"><button type="button" class="btn" data-day="' + nx.date + '">次は ' + esc(dayLabel(nx.date) + ' ' + (nx.anytime ? '時間内はいつでも' : nx.start + '〜')) + '</button></div>';
    }
    return h;
  }

  function calendarInfoHtml(f, d) {
    var op = f.openPlay || {}, cal = calendarLink(f, d), cst = calState(f, d);
    var src = safeUrl(op.source) || safeUrl(f.url), others = otherCalendars(f, d);
    var hasCals = (op.calendars || []).some(function (c) { return c && safeUrl(c.url); });
    var h = cal ? ext(cal.url, esc(cal.label || '個人開放の予定表'), 'calendar-link') : src ? ext(src, '公式ページ', 'calendar-link') : '';
    if (!hasCals) h += (h ? '<br>' : '') + '<span class="muted">月ごとの予定表は、公式ページで確かめてください</span>';
    else h += (h ? '<br>' : '') + '<span class="muted">' + esc(monthJa(S.monthOf(d)) + (cst === 'full' ? 'の予定表にある休み・変更を、この日程に反映しています'
      : cst === 'partial' ? 'の予定表の休み・変更は、一部だけこの日程に反映しています。行く前に予定表で確かめてください' : 'の休み・変更は、この日程に反映していません。行く前に予定表で確かめてください')) + '</span>';
    if (others.length) h += '<br><span class="muted">ほかの月 </span>' + others.map(function (c) {
      return ext(c.url, esc(monthJa(c.month) + 'の予定表' + (c.month < S.monthOf(d) ? '（参考）' : '')), 'calendar-link');
    }).join('、');
    return h;
  }
  function dayBlockHtml(f, d) {
    var op = f.openPlay || {};
    if (op.status !== 'yes') return '<p class="day-msg">' +
      (op.status === 'no' ? 'バドミントンの個人開放はありません。' : '個人開放があるかは未確認です。') + '</p>' +
      (op.statusNote ? '<p class="notice">' + esc(op.statusNote) + '</p>' : '') +
      (f.publicNote ? '<p class="notice">' + esc(f.publicNote) + '</p>' : '');
    var h = dayTimesHtml(f, d);
    // 枠ごとの額は時間のすぐ隣へ。枠が無い日は施設の料金を参考として出す。
    var sessions = S.dayInfo(f, d).sessions;
    if (!sessions.length) h += '<p class="summary-fee"><span class="muted">個人開放の料金 </span>' + feeHtml(f, true) + '</p>';
    h += '<p class="summary-solo"><span class="muted">1人での参加 </span>' + esc(soloText(f, true)) + '</p>';
    h += '<div class="day-calendar">' + calendarInfoHtml(f, d) + '</div>';
    h += '<div class="linkrow">' + shareButtonHtml(f, sessions.length > 0) + '</div>';
    return h;
  }
  function shareButtonHtml(f, hasSessions) {
    return '<button type="button" class="btn" id="shareDay" data-share="' + esc(f.id) + '">' + icon('share') +
      (hasSessions ? 'この日を送る' : 'この施設を送る') + '</button>';
  }

  // 今日から6週間の日程を日ごとに。休館が続く日は1行にまとめる
  function upcomingDays(f) {
    var out = [];
    for (var i = 0; i < 42; i++) {
      var s = S.addDays(now.date, i);
      var info = S.dayInfo(f, s);
      if (info.closed) {
        // 原則の枠がある日の休館と、臨時・年末年始の休館を出す（予定表だけの施設のふだんの休館日は出さない）
        if (!(info.ruleCount || info.closed.temporary || /年末年始/.test(info.closed.reason || ''))) continue;
        var prev = out[out.length - 1];
        if (prev && prev.kind === 'closed' && prev.text === info.closed.reason && S.addDays(prev.to, 1) === s) { prev.to = s; continue; }
        out.push({ kind: 'closed', date: s, to: s, text: info.closed.reason });
        continue;
      }
      var open = info.sessions.filter(function (x) { return !(i === 0 && S.timing(x, s, now) === 'past'); });
      if (open.length) out.push({ kind: 'open', date: s, list: open, off: info.cancelled });
      else if (info.cancelled.length) out.push({ kind: 'cancel', date: s, list: info.cancelled });
    }
    return out;
  }
  var UP_FIRST = 10;
  function upcomingHtml(days, d) {
    if (!days.length) return '';
    function hit(l) { return l.date === d || (l.to && l.date <= d && d <= l.to); }
    function row(l, cls, body, tag) {
      var cur = hit(l), pick = l.date <= d && d <= (l.to || l.date) ? d : l.date;
      var dateText = esc((rel(l.date) ? rel(l.date) + ' ' : '') + dayLabel(l.date)) + (l.to && l.to !== l.date ? '<br>〜' + esc(dayLabel(l.to)) : '');
      return '<li class="' + [cls, cur ? 'cur' : ''].filter(Boolean).join(' ') + '"><button type="button" class="u-row" data-day="' + pick + '"' + (cur ? ' aria-current="date"' : '') + '>' +
        '<span class="u-date">' + dateText + '</span><span>' + body + '</span><span>' + (tag || '') + '</span></button></li>';
    }
    function li(l) {
      if (l.kind === 'closed') {
        var head = /休館/.test(l.text || '') ? '' : '休館';
        return row(l, 'off', esc(head) + (l.text ? (head ? ' ' : '') + '<span class="muted">' + esc(l.text) + '</span>' : ''));
      }
      if (l.kind === 'cancel') {
        var why = uniq(l.list.map(function (x) { return x.note; }));
        return row(l, 'off', '個人開放なし <span class="muted">' + esc(spans(l.list).map(spanText).join('、')) + '</span>' +
          (why.length ? '<br><span class="muted">' + esc(why.join(' / ')) + '</span>' : ''));
      }
      var rooms = uniq(l.list.map(function (x) { return x.room; }));
      var tag = l.list.some(function (x) { return x.uncertain; }) ? '<span class="tag strong">実施を確認</span>'
        : l.list.every(function (x) { return x.status === 'confirmed'; }) ? '<span class="tag strong">予定表で確認</span>' : '<span class="schedule-note">原則</span>';
      return row(l, '', esc(spans(l.list).map(spanText).join('、')) +
        (rooms.length === 1 ? ' <span class="muted">' + esc(rooms[0]) + '</span>' : '') +
        (l.off && l.off.length ? '<br><span class="muted">個人開放なし ' + esc(spans(l.off).map(spanText).join('、')) + '</span>' : '') +
        (l.list.some(function (x) { return x.holidayUnknown; }) ? '<br><span class="muted">祝日の開放は未確認</span>' : ''), tag);
    }
    var first = days.slice(0, UP_FIRST), rest = days.slice(UP_FIRST);
    var h = '<ul class="upcoming">' + first.map(li).join('') + '</ul>';
    if (rest.length) {
      var last = rest[rest.length - 1];
      var inRest = rest.some(hit);
      h += '<details class="more"' + (inRest ? ' open' : '') + '><summary>続きを見る（' + esc(md(rest[0].date) + '〜' + md(last.to || last.date)) + '）</summary>' +
        '<ul class="upcoming">' + rest.map(li).join('') + '</ul></details>';
    }
    return h;
  }
  function coveredMonths(op) {
    return (op.calendars || []).filter(function (c) { return c && c.coverage === 'full' && c.month; })
      .map(function (c) { return monthJa(c.month); });
  }

  // 共有のリンクの日付として使えるか（形が正しく、実在し、今日から1年以内）
  function okDate(s) {
    return R.validDate(s, now.date);
  }

  // 詳細を開く。opts.refresh は開いている詳細を描き直す（読んでいる位置を保つ）
  // ---------- 施設の詳細: 写真・空中写真・室・予約 ----------
  var SYS = DATA.systems || {};
  var GSI_TILE = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/';
  var GSI_LIST = 'https://maps.gsi.go.jp/development/ichiran.html';
  function det(f) { return f.detail || {}; }
  // 基本の情報だけの施設（場所・バドミントンができること・予約の窓口まで。料金と日程は調べていない）
  function isBasic(f) { return f.tier === 'basic'; }
  function sysIdOf(f) { var b = det(f).booking || {}; return b.system && SYS[b.system] ? b.system : null; }
  // 予約システムの入れ替わりの途中で、ある利用月からは新しいシステムで申し込む施設（booking.nextSystem）
  // from: 新しいシステムで申し込む分（「2027年4月に使う分から」）、until: 今のシステムで申し込む分（「2027年3月に使う分まで」）
  function nextSysOf(f) {
    var n = (det(f).booking || {}).nextSystem;
    return n && n.id && SYS[n.id] && n.from && n.until ? { id: n.id, from: n.from, until: n.until, note: n.note || '', sy: SYS[n.id] } : null;
  }
  function guideButtons(f, sid) {
    var sy = sid ? SYS[sid] : null, nx = nextSysOf(f);
    if (!sy && !nx) return '';
    return '<div class="linkrow">' + (sy ? '<button type="button" class="btn" data-guide="' + esc(sid) + '">' + esc(sy.city) + 'の施設の予約のしかた' + (nx ? '（' + esc(nx.until) + '）' : '') + '</button>' : '') +
      (nx ? '<button type="button" class="btn" data-guide="' + esc(nx.id) + '">' + esc(nx.sy.city) + 'の新しい予約システムの予約のしかた（' + esc(nx.from) + '）</button>' : '') + '</div>';
  }
  // 空き状況を見るのにログインが要るか（sys: 予約システムから申し込む施設か）
  function loginLine(login, sys) {
    return login === false ? '空き状況は、ログインしなくても見られます。' + (sys ? 'この予約システムから申し込むときは、利用者登録とログインが要ります。' : '')
      : login === true ? '空き状況を見るにも、利用者登録とログインが要ります。'
        : '<span class="unk">空き状況を見るのにログインが要るかは、確かめていません。</span>';
  }
  // 予約システムが止まる期間（systems.<id>.outage）。期間が終わったら出さない
  function outageHtml(sy) {
    var o = sy && sy.outage;
    if (!o || !o.text || (o.to && now.date > o.to)) return '';
    var t = String(o.text), i = t.indexOf('。');
    if (i < 0 || i === t.length - 1) return '<p class="small outage"><b>' + noteHtml(t) + '</b></p>';
    return '<p class="small outage"><b>' + noteHtml(t.slice(0, i + 1)) + '</b>' + noteHtml(t.slice(i + 1)) + '</p>';
  }
  function num(n) { return Number(n).toLocaleString('ja-JP'); }
  function mdJa(s) { var p = S.parts(s); return p.m + '月' + p.d + '日'; }
  function ext(u, label, cls) {
    return safeUrl(u) ? '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(u) + '" target="_blank" rel="noopener">' + label + '</a>' : '';
  }

  // 空中写真（国土地理院の地理院タイル）。描いたあとに箱の大きさを測って、見える分のタイルだけ読む
  function aerialHtml(f, cls) {
    if (f.lat == null) return '';
    var gsi = 'https://maps.gsi.go.jp/#18/' + f.lat + '/' + f.lng + '/&base=std&ls=seamlessphoto&disp=1&vs=c1g1j0h0k0l0u0t0z0r0s0m0f1';
    return '<figure class="aerial' + (cls ? ' ' + cls : '') + '" data-lat="' + f.lat + '" data-lng="' + f.lng + '">' +
      '<a class="aerial-map" href="' + esc(gsi) + '" target="_blank" rel="noopener" aria-label="空中写真を地理院地図で大きく見る">' +
      '<span class="aerial-tiles"></span><span class="aerial-pin" aria-hidden="true"></span></a>' +
      '<figcaption>空中写真（ピンは地図の位置）　出典 ' + ext(GSI_LIST, '地理院タイル') + '</figcaption></figure>';
  }
  function fillAerial(root) {
    root.querySelectorAll('.aerial').forEach(function (fig) {
      var box = fig.querySelector('.aerial-tiles');
      if (box && !box.firstChild) drawTiles(fig, box, 18);
    });
  }
  function drawTiles(fig, box, z) {
    var lat = +fig.dataset.lat, lng = +fig.dataset.lng;
    var w = box.clientWidth || 360, h = box.clientHeight || 240;
    var n = Math.pow(2, z), r = lat * Math.PI / 180;
    var px = (lng + 180) / 360 * n * 256;
    var py = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n * 256;
    var x0 = Math.floor((px - w / 2) / 256), x1 = Math.floor((px + w / 2) / 256);
    var y0 = Math.floor((py - h / 2) / 256), y1 = Math.floor((py + h / 2) / 256);
    var failed = false;
    for (var ty = y0; ty <= y1; ty++) {
      for (var tx = x0; tx <= x1; tx++) {
        var img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.draggable = false;
        img.style.left = Math.round(tx * 256 - px + w / 2) + 'px';
        img.style.top = Math.round(ty * 256 - py + h / 2) + 'px';
        // 細かい写真が無い所は、1段粗い写真で描き直す
        img.onerror = function () {
          if (failed || z <= 16) return;
          failed = true;
          box.innerHTML = '';
          drawTiles(fig, box, z - 1);
        };
        img.src = GSI_TILE + z + '/' + tx + '/' + ty + '.jpg';
        box.appendChild(img);
      }
    }
  }

  // 注記の名前をリンクにする。表示用の分割でも字句と句読点を保つ。
  function noteHtml(t) {
    t = String(t == null ? '' : t);
    var out = '', last = 0, re = /https?:\/\/[^\s（）()「」、。，]+/g, m;
    while ((m = re.exec(t))) {
      var u = m[0].replace(/[.,;:]+$/, ''), prefix = t.slice(last, m.index);
      var label = /([^。、「」（）()\s]+ページ)（$/.exec(prefix);
      if (label && t.charAt(m.index + u.length) === '）') {
        out += esc(prefix.slice(0, label.index)) + ext(u, esc(label[1]));
        last = m.index + u.length + 1;
      } else {
        out += esc(prefix) + (ext(u, /\.pdf([?#]|$)/i.test(u) ? 'PDF' : t.charAt(m.index - 1) === '（' ? '開く' : '公式ページ') || esc(u));
        last = m.index + u.length;
      }
      re.lastIndex = last;
    }
    return out + esc(t.slice(last));
  }
  function rulesHtml(t) {
    var text = String(t == null ? '' : t);
    var lines = [], start = 0, closes = [], pairs = { '（': '）', '「': '」', '(': ')', '『': '』' };
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (pairs[ch]) closes.push(pairs[ch]);
      else if (closes.length && ch === closes[closes.length - 1]) closes.pop();
      if (ch === '。' && !closes.length) { lines.push(text.slice(start, i + 1)); start = i + 1; }
    }
    if (start < text.length) lines.push(text.slice(start));
    return lines.map(function (line) { return '<span class="rule-line">' + noteHtml(line) + '</span>'; }).join('');
  }
  function viewStepsHtml(steps) {
    return '<details class="view-steps"><summary>空き状況を見る手順</summary><ol class="steps">' +
      steps.map(function (step) { return '<li>' + esc(step) + '</li>'; }).join('') + '</ol></details>';
  }
  // 写真（自由な利用許諾の写真だけ）。無ければ空中写真
  function licenseJa(s) {
    return s === 'Public domain' ? 'パブリックドメイン' : s;
  }
  function heroHtml(f) {
    var ph = (f.photos || []).filter(function (p) { return p && p.file; });
    if (!ph.length) return aerialHtml(f, 'hero');
    var navs = ph.length > 1 ? '<button type="button" class="p-nav prev" data-photo="-1" aria-label="前の写真">' + icon('back') + '</button>' +
      '<button type="button" class="p-nav next" data-photo="1" aria-label="次の写真">' + icon('back') + '</button>' : '';
    return '<div class="hero hero-wrap"><div class="photos" tabindex="0" role="group" aria-label="施設の写真 ' + ph.length + '枚">' + ph.map(function (p, i) {
      var c = p.credit || {};
      return '<figure class="photo"><img src="' + esc(p.file) + '" width="' + (p.w || 1200) + '" height="' + (p.h || 800) + '" alt="' + esc(p.alt || nameOf(f)) + '"' +
        (i ? ' loading="lazy"' : '') + ' decoding="async">' +
        (ph.length > 1 ? '<span class="p-count">' + (i + 1) + ' / ' + ph.length + '</span>' : '') +
        '<figcaption>' + (p.caption ? esc(p.caption) + '<br>' : '') +
        '<span class="credit">写真 ' + esc(c.author) + '・' + (safeUrl(c.licenseUrl) ? ext(c.licenseUrl, esc(licenseJa(c.license))) : esc(licenseJa(c.license))) + '・縮小して掲載 ' +
        ext(c.page, '元の写真') + '</span></figcaption></figure>';
    }).join('') + '</div>' + navs + '</div>';
  }

  // 冷暖房: 組み立て（build_data.py）が、利用停止中でない室から求めた値。
  // true・false・'mixed'（ある室と無い室）・'some'（ある室と分からない室）・null
  function acState(f) {
    var v = f.acSummary;
    return v === true || v === false || v === 'mixed' || v === 'some' ? v : null;
  }
  function parkingText(f) {
    var p = det(f).parking || {};
    if (p.available === false) return '駐車場なし';
    if (p.spaces) return '駐車場 ' + p.spaces + '台';
    if (p.available === true) return '駐車場あり';
    var o = f.parking || {};
    return o.available === true ? '駐車場あり' : o.available === false ? '駐車場なし' : null;
  }
  function parkingAvail(f) {
    var p = det(f).parking || {};
    if (p.available === true || p.available === false) return p.available;
    if (p.spaces) return true;
    var o = f.parking || {};
    return o.available === true || o.available === false ? o.available : null;
  }
  // 団体で今予約して借りられるか（組み立てで求めた値。受付を止めている施設は false）
  function bookTri(f) { return f.bookNow === true ? true : f.bookNow === false ? false : null; }
  function bookPaused(f) { var b = det(f).booking; return !!(b && b.suspended); }
  function factsHtml(f) {
    var op = f.openPlay || {}, out = [];
    if (op.status === 'yes') out.push(['個人開放あり', ' strong']);
    if (bookPaused(f)) out.push(['団体の貸切は休止中', '']);
    else if (bookTri(f) === true) out.push(['団体で予約できる', '']);
    if (f.courtsMax) out.push(['バドミントン 最大' + f.courtsMax + '面', '']);
    var ac = acState(f);
    if (ac === true) out.push(['冷暖房あり', '']);
    else if (ac === false) out.push(['冷暖房なし', '']);
    else if (ac === 'mixed') out.push(['冷暖房は室による', '']);
    else if (ac === 'some') out.push(['冷暖房のある室あり', '']);
    var pk = parkingText(f);
    if (pk) out.push([pk, '']);
    return out.length ? '<ul class="facts">' + out.map(function (x) { return '<li class="tag' + x[1] + '">' + esc(x[0]) + '</li>'; }).join('') + '</ul>' : '';
  }
  // コートの数を小さな絵で（並べ方は実際の配置ではない）
  function courtsHtml(n) {
    var k = Math.min(n, 16), s = '';
    for (var i = 0; i < k; i++) s += '<span class="ct"></span>';
    return '<div class="courts" role="img" aria-label="バドミントン' + n + '面">' + s + (n > k ? '<span class="muted">…</span>' : '') +
      '<b>バドミントン ' + n + '面</b></div>';
  }
  // 料金（市外が「市内の1.5倍」のように書いてあるときは、割り切れる額だけ計算して添える）
  function feeOutside(u) {
    var t = u.feeOutside;
    if (!t) return null;
    // 料金が1つだけのときに計算する（「午前1,500円・午後2,000円」のように複数あるときは、文のまま出す）
    var m = /市内(?:料金)?の([0-9.]+)倍/.exec(t), all = String(u.fee || '').match(/[0-9,]+円/g) || [], base = all.length === 1 ? /([0-9,]+)円/.exec(all[0]) : null;
    if (m && base) {
      var v = Number(base[1].replace(/,/g, '')) * Number(m[1]);
      if (v % 100 === 0) return esc(num(v) + '円') + '<br><span class="muted">' + esc(t) + '</span>';
    }
    return esc(t);
  }
  function feeOutsideValue(u) {
    var t = u.feeOutside || '';
    var m = /市内(?:料金)?の([0-9.]+)倍/.exec(t), all = String(u.fee || '').match(/[0-9,]+円/g) || [], base = all.length === 1 ? /([0-9,]+)円/.exec(all[0]) : null;
    if (!m || !base) return null;
    var v = Number(base[1].replace(/,/g, '')) * Number(m[1]);
    return v % 100 === 0 ? num(v) + '円' : null;
  }
  // 「市内」「町内」「村内」: 市外の料金が書いてあるときだけ、区別の言葉を付ける
  function areaWords(f) {
    var c = String(f.operatorCity || ''), k = c.charAt(c.length - 1);
    k = k === '町' || k === '村' ? k : '市';
    return [k + '内', k + '外'];
  }
  // 借りる単位の表。室ごとにまとめ、2つ以上の単位で同じ時間割は室の頭に1回だけ出す。
  // 市外の決まり（「市内料金の2倍」など）が室の中で同じなら、室の下に1回だけ出す（額を計算できる単位は額を添える）
  function unitsHtml(units, f) {
    var aw = areaWords(f), groups = [], at = {};
    units.forEach(function (u) {
      var k = u.room || '';
      if (!(k in at)) { at[k] = groups.length; groups.push([]); }
      groups[at[k]].push(u);
    });
    return groups.map(function (list) { return unitGroupHtml(list, aw); }).join('');
  }
  function slotsHtml(slots) {
    return slots.map(function (x) { return '<span class="slot">' + esc(x) + '</span>'; }).join(' ');
  }
  function unitGroupHtml(list, aw) {
    var count = {}, common = null, best = 1;
    list.forEach(function (u) {
      if (!(u.slots || []).length) return;
      var k = JSON.stringify(u.slots);
      count[k] = (count[k] || 0) + 1;
      if (count[k] > best) { best = count[k]; common = k; }
    });
    var rules = list.map(function (u) { return u.feeOutside || ''; });
    var oneRule = list.length > 1 && rules[0] && rules.every(function (r) { return r === rules[0]; }) ? rules[0] : null;
    var h = '<div class="ugroup"><h4 class="u-room">' + esc(list[0].room || '') + '</h4>';
    // どの単位にも時間割が無い室は、「未確認」を室の頭に1回だけ出す
    var none = list.length > 1 && list.every(function (u) { return !(u.slots || []).length; });
    if (common) h += '<p class="u-line"><span class="u-lbl">時間</span><span class="u-val">' + slotsHtml(JSON.parse(common)) + '</span></p>';
    else if (none) h += '<p class="u-line"><span class="u-lbl">時間</span><span class="u-val"><span class="unk">未確認</span></span></p>';
    h += '<table class="ufees"><tbody>' + list.map(function (u) {
      var slots = u.slots || [], own = slots.length ? JSON.stringify(slots) !== common : !!common;
      var fo = null;
      if (u.feeOutside) {
        if (oneRule) { var v = feeOutsideValue(u); fo = v ? esc(v) : null; } else fo = feeOutside(u);
      }
      var name = (u.unit ? esc(u.unit) : (list.length > 1 ? '—' : '')) + (u.courts ? '<span class="u-courts">バドミントン' + u.courts + '面</span>' : '');
      var cell = '', hasTime = !none && (own || !common);
      if (hasTime) cell += '<p class="u-line"><span class="u-lbl">時間</span><span class="u-val">' + (slots.length ? slotsHtml(slots) : '<span class="unk">未確認</span>') + '</span></p>';
      // 時間を行に出さないときは、料金の見出しも付けない（単位と額だけを並べる）
      cell += '<p class="u-line">' + (hasTime ? '<span class="u-lbl">料金</span>' : '') + '<span class="u-val">' + (u.fee ? (u.feeOutside ? aw[0] + ' ' : '') + esc(u.fee) : '<span class="unk">未確認</span>') +
        (fo ? '<br>' + aw[1] + ' ' + fo : '') + (u.note ? '<br><span class="muted">' + noteHtml(u.note) + '</span>' : '') + '</span></p>';
      return '<tr>' + (name ? '<th scope="row">' + name + '</th>' : '') + '<td' + (name ? '' : ' colspan="2"') + '>' + cell + '</td></tr>';
    }).join('') + '</tbody></table>';
    if (oneRule) h += '<p class="u-rule">' + esc(aw[1]) + 'の料金: ' + esc(oneRule) + '</p>';
    return h + '</div>';
  }
  // 申し込める時期。決まりが構造で書いてあり、中止・休止の注記が無いときだけ今日から計算する。公式の文はいつも並べる
  function whenHtml(win, texts, notes) {
    var out = [];
    var stop = /中止|休止|停止/.test((notes || []).join(' '));
    if (win && !stop) {
      (win.lottery || []).forEach(function (r) {
        var w = S.lotteryWindow(r, now), um = monthJa(w.useMonth.slice(0, 7));
        out.push('<li><b>' + esc((r.who ? r.who + 'の' : '') + '抽選') + '</b>' + (w.state === 'open'
          ? esc(um + 'の分を受け付けています（' + mdJa(w.to) + 'まで' + (w.result ? '、結果は' + mdJa(w.result) : '') + '）')
          : esc(um + 'の分は ' + mdJa(w.from) + '〜' + mdJa(w.to) + 'に申し込み' + (w.result ? '（結果は' + mdJa(w.result) + '）' : ''))) + '</li>');
      });
      (win.firstCome || []).forEach(function (r) {
        var w = S.firstComeWindow(r, now);
        out.push('<li><b>' + esc((r.who ? r.who + 'の' : '') + '先着の予約') + '</b>' +
          esc(mdJa(w.until) + 'の分まで受け付けています（その先は' + mdJa(w.nextOpen) + (w.nextOpenTime ? ' ' + w.nextOpenTime : '') + 'から）') + '</li>');
      });
    }
    var h = out.length ? '<ul class="when">' + out.join('') + '</ul><p class="muted small">今日（' + esc(mdJa(now.date)) + '）から、下の決まりで計算しました。</p>' : '';
    var rows = texts.filter(function (t) { return t[1]; });
    if (rows.length) h += dl(rows.map(function (t) { return [t[0], rulesHtml(t[1])]; }));
    return h;
  }
  function symbolsHtml(sym) {
    if (!sym || !sym.length) return '';
    return '<p class="legend">' + sym.map(function (x) { return '<span><b>' + esc(x.mark) + '</b>' + esc(x.label) + '</span>'; }).join('') + '</p>';
  }
  function availHtml(f, sid) {
    var d = det(f), av = d.availability || {}, sy = sid ? SYS[sid] : null;
    var url = safeUrl(av.url) || (sy && safeUrl(sy.url));
    var login = av.loginRequired != null ? av.loginRequired : sy ? sy.loginToView : null;
    var steps = (av.steps && av.steps.length ? av.steps : null) || (sy && sy.howToView) || null;
    var nx = nextSysOf(f);
    var h = '<div class="avail">';
    // 入れ替わりの途中は、使う日で今のシステムと新しいシステムに分け、ボタン・ログイン・見る手順をそれぞれの下に置く
    h += '<p class="avail-sys">' + (nx ? '<span class="avail-when">' + esc(nx.until) + '</span>' : '') + (sy ? esc(sy.name) : '予約の窓口') + '</p>';
    if (url) h += '<a class="btn primary wide" href="' + esc(url) + '" target="_blank" rel="noopener">' + icon('out') + '空き状況を見る（公式）</a>';
    // 予約システムのない窓口（協議会のページなど）では、申し込みの登録とログインの文を出さない。
    // 見る画面の URL も無いときは、ログインの文そのものを出さない（注記が窓口を説明する）
    if (url || sy) {
      h += '<p class="small">' + loginLine(login, !!sy) + '</p>';
    } else if (!av.note) {
      h += '<p class="small unk">空き状況を見る画面は、まだ確かめていません。施設の案内で確かめてください。</p>';
    }
    if (steps && steps.length) h += viewStepsHtml(steps);
    else if (url) h += '<p class="small muted">画面での操作の手順は、まだ確かめていません。</p>';
    if (sy) h += symbolsHtml(sy.symbols);
    h += outageHtml(sy);
    if (av.note) h += '<p class="muted small">' + noteHtml(av.note) + '</p>';
    if (nx) {
      var ns = nx.sy;
      h += '<div class="avail-next"><p class="avail-sys"><span class="avail-when">' + esc(nx.from) + '</span>' + esc(ns.name) + '</p>';
      if (safeUrl(ns.url)) h += '<a class="btn sub wide" href="' + esc(ns.url) + '" target="_blank" rel="noopener">' + icon('out') + '空き状況を見る（新しいシステム・公式）</a>';
      if (nx.note) h += '<p class="small">' + noteHtml(nx.note) + '</p>';
      h += '<p class="small">' + loginLine(ns.loginToView, true) + '</p>';
      h += ns.howToView && ns.howToView.length ? viewStepsHtml(ns.howToView)
        : '<p class="small muted">画面での操作の手順は、まだ確かめていません。</p>';
      h += symbolsHtml(ns.symbols) + outageHtml(ns) + '</div>';
    }
    h += '<p class="muted small">' + (url ? (sy ? '空きは、予約システムの画面がいちばん新しい情報です。' : '空きは、公式の画面がいちばん新しい情報です。') : '') + 'この地図には空きを写していません。</p>';
    return h + '</div>';
  }
  function bookingHtml(f) {
    var d = det(f), b = d.booking, g = f.groupUse || {};
    var h = '<section class="d-sec" id="dBook"><h2>予約して借りる</h2>';
    if (!b) {
      // 詳細を調べていない施設は、前からの「団体で借りる」の記載
      if (g.status === 'yes' || g.how || g.fee) {
        h += dl([
          ['借り方', g.how ? esc(g.how) : null],
          ['料金', g.fee ? esc(g.fee) : null],
          ['申込み', safeUrl(g.url) ? ext(g.url, '申込みの案内を開く') : null]
        ]);
      } else if (g.status === 'no') h += '<p class="lead">団体での貸し出しは確認できませんでした。</p>';
      else h += '<p class="small unk">未確認</p>';
      return h + '</section>';
    }
    var sid = sysIdOf(f), sy = sid ? SYS[sid] : null;
    if (b.canBook === 'no') {
      h += '<p class="lead">団体で予約して借りることはできません。</p>' + (b.note ? '<p class="notice">' + rulesHtml(b.note) + '</p>' : '');
      return h + '</section>';
    }
    if (b.suspended) h += '<div class="alert"><b>今は借りられません</b><p>' + rulesHtml(b.suspended) + '</p></div>';
    // 制度として団体で借りられるかが分からない施設（案内どうしがはっきりしない）は、先にそう書く
    if (b.canBook === 'unknown') h += '<p class="small unk">団体で予約して借りられるかは、公式の案内でははっきりしません。下の案内を見て、施設に確かめてください。</p>';
    h += availHtml(f, sid);
    if (isBasic(f)) {
      h += '<h3 class="d-h3">手続き</h3>' + dl([
        ['対象団体', b.who ? rulesHtml(b.who) : '<span class="unk">施設の案内で確かめてください</span>'],
        ['利用者登録', b.register ? rulesHtml(b.register) : null],
        ['申し込める時期・料金', safeUrl(b.source || f.url) ? ext(b.source || f.url, '施設の案内を開く', 'cell-link') : '<span class="unk">未確認</span>']
      ]);
      if (b.note) h += '<p class="notice">' + rulesHtml(b.note) + '</p>';
      return h + guideButtons(f, sid) + '</section>';
    }
    var notes = [b.note].concat((b.units || []).map(function (u) { return u.note; }));
    var when = whenHtml(b.windows || (sy && sy.windows), [
      ['申込期間', b.period],
      ['抽選', b.lottery || (sy && sy.lottery)],
      ['先着', b.firstCome || (sy && sy.firstCome)]
    ], notes);
    var nx = nextSysOf(f);
    // 入れ替わりの途中は、ここに並べる決まりが今のシステムで申し込む分のものだと先に書く（新しいシステムの決まりを今の値で埋めない）
    var scope = nx ? '<p class="notice small">申し込める時期と手続きは、' + esc(nx.until) + '（' + esc(sy ? sy.name : '今の予約システム') + 'で申し込む分）の決まりです。' +
      esc(nx.from) + 'は、新しい予約システムの予約のしかたで確かめてください。</p>' : '';
    // 決まりが1つも無いときは、中身のない見出しを出さない
    if (when) { h += '<h3 class="d-h3">申し込める時期</h3>' + scope + when; scope = ''; }
    if ((b.units || []).length) h += '<h3 class="d-h3">借りる単位と料金</h3>' + unitsHtml(b.units, f);
    var steps = [
      // 文の中の URL はリンクにする（noteHtml は URL 以外をエスケープする）
      ['対象団体', b.who ? rulesHtml(b.who) : null],
      ['利用者登録', b.register ? rulesHtml(b.register) : sy && sy.register ? rulesHtml(sy.register) : null],
      ['支払い', b.payment ? rulesHtml(b.payment) : sy && sy.payment ? rulesHtml(sy.payment) : null],
      ['取消し', b.cancel ? rulesHtml(b.cancel) : sy && sy.cancel ? rulesHtml(sy.cancel) : null],
      ['予約の上限', b.limit ? rulesHtml(b.limit) : null],
      ['新しいシステムの登録', nx ? (nx.sy.register ? rulesHtml(nx.sy.register) : '<span class="unk">新しい予約システムの予約のしかたで確かめてください</span>') : null]
    ].filter(function (r) { return r[1] || (r[0] !== '予約の上限' && r[0] !== '新しいシステムの登録'); });
    // 手続きが1つも分からないときは「未確認」を並べず、表ごと出さない（分かることは下の注記）
    if (steps.some(function (r) { return r[1]; })) h += '<h3 class="d-h3">手続き</h3>' + scope + dl(steps);
    if (b.note) h += '<p class="notice">' + rulesHtml(b.note) + '</p>';
    return h + guideButtons(f, sid) + '</section>';
  }
  function specHtml(f) {
    var d = det(f), rooms = d.rooms || [], e = d.equipment || {}, am = d.amenities || {}, p = d.parking || {};
    var o = f.amenities || {}, op = f.parking || {};
    var h = '<section class="d-sec" id="dSpec"><h2>施設</h2>';
    rooms.forEach(function (r) {
      h += '<div class="room"><h3 class="d-h3">' + esc(r.name) + (r.suspended === true ? ' <span class="tag">利用停止中</span>' : '') + '</h3>' + (r.badmintonCourts ? courtsHtml(r.badmintonCourts) : '');
      var rows = [['広さ', r.areaM2 ? esc(num(r.areaM2) + '㎡' + (r.size ? '（' + r.size + '）' : '')) : r.size ? esc(r.size) : null],
        ['冷暖房', (r.ac === true ? 'あり' : r.ac === false ? 'なし' : r.acNote ? '' : null) == null ? null
          : esc(r.ac === true ? 'あり' : r.ac === false ? 'なし' : '') + (r.acNote ? (r.ac != null ? '<br>' : '') + '<span class="muted">' + esc(r.acNote) + '</span>' : '')]];
      if (r.ceilingM) rows.push(['天井の高さ', esc(r.ceilingM + 'm')]);
      if (r.floor) rows.push([/階/.test(r.floor) ? '所在階' : '床', esc(r.floor)]);
      if (r.uses) rows.push(['できること', esc(r.uses)]);
      if (r.note) rows.push(['補足', noteHtml(r.note)]);
      h += dl(rows) + '</div>';
    });
    if (!rooms.length) {
      h += dl([
        ['コート', f.courtsMax ? '最大' + f.courtsMax + '面' + (f.courtsNote ? '<br><span class="muted">' + esc(f.courtsNote) + '</span>' : '') + '<br><span class="muted">その日に開放する面数とは限りません</span>'
          : f.courtsNote ? esc(f.courtsNote) : null],
        ['冷暖房', o.ac === true ? 'あり' : o.ac === false ? 'なし' : null]
      ]);
    }
    function yn(v, old) { var x = v != null ? v : old; return x === true ? 'あり' : x === false ? 'なし' : null; }
    var eq = [];
    if (e.nets || e.posts) eq.push(['ネット・支柱', esc([e.nets, e.posts].filter(Boolean).join('、'))]);
    if (e.shuttles) eq.push(['シャトル', esc(e.shuttles)]);
    if (e.rackets) eq.push(['ラケット', esc(e.rackets)]);
    if (e.note) eq.push(['用具の補足', noteHtml(e.note)]);
    var seats = am.seats != null && am.seats !== '' ? esc(String(am.seats)) : null;
    var eqh = dl(eq.concat([
      ['更衣室', yn(am.lockerRoom)],
      ['シャワー', yn(am.showers, o.shower)],
      ['ロッカー', yn(am.lockers, o.lockers)]
    ]).concat(seats ? [['観覧席', seats]] : []).concat(am.note ? [['補足', noteHtml(am.note)]] : []).concat([
      ['駐車場', p.available != null || p.spaces ? esc((p.available === false ? 'なし' : p.spaces ? p.spaces + '台' : 'あり') + (p.fee ? '（' + p.fee + '）' : '')) + (p.note ? '<br><span class="muted">' + noteHtml(p.note) + '</span>' : '')
        : op.available != null ? (op.available ? 'あり' : 'なし') + (op.note ? '<br><span class="muted">' + noteHtml(op.note) + '</span>' : '') : null],
      ['開館時間', f.hours ? esc(f.hours) : null],
      ['休館日', f.closed ? esc(f.closed) + (f.closures || []).filter(function (c) { return c && !c.regular && (!c.to || c.to >= now.date); }).map(function (c) {
        return '<br><span class="muted">臨時: ' + esc((c.from ? md(c.from) : '') + (c.to && c.to !== c.from ? '〜' + md(c.to) : '')) + ' ' + esc(c.note || '') + '</span>';
      }).join('') : null]
    ]));
    if (eqh) h += '<h3 class="d-h3">設備</h3>' + eqh;
    if (safeUrl(d.photosPage)) h += '<div class="linkrow">' + ext(d.photosPage, icon('out') + '公式ページの写真を見る', 'btn') + '</div>';
    return h + '</section>';
  }
  // 詳細の出典（室・予約などのブロックごとの URL）を、前からの出典に重ならないように足す
  function detailSources(f, have) {
    var d = det(f), out = [];
    var label = { rooms: '室の広さ・面数の案内', equipment: '用具の案内', amenities: '設備の案内', parking: '駐車場の案内', booking: '予約と料金の案内', availability: '空き状況の見方の案内' };
    function add(u, l) { if (safeUrl(u) && have.indexOf(u) < 0) { have.push(u); out.push({ url: u, label: l }); } }
    (d.rooms || []).forEach(function (r) { add(r.source, label.rooms); });
    ['booking', 'availability', 'equipment', 'amenities', 'parking'].forEach(function (k) { if (d[k]) add(d[k].source, label[k]); });
    return out;
  }

  function openDetail(id, date, opts) {
    opts = opts || {};
    var f = BY[id];
    if (!f) return;
    var page = $('detail');
    var same = !page.hidden && page.dataset.id === id;
    var keep = opts.refresh && same && !opts.top ? page.scrollTop : null;
    var hadFocus = page.contains(document.activeElement);
    if (!opts.refresh && !lastFocus) lastFocus = document.activeElement;
    var d = okDate(date) ? date : (state.date >= now.date ? state.date : now.date);
    // 同じ施設・同じ日の作り直し（行きたい・行ったの操作など）では、「続きを見る」の開閉をそのまま保つ。
    // 選んだ日に合わせて自動で開くのは、初めて開いたときと日を選んだときだけ
    var moreWas = null;
    if (opts.refresh && same && page.dataset.date === d) {
      var mw = page.querySelector('details.more');
      if (mw) moreWas = mw.open;
    }
    var op = f.openPlay || {};
    var g = f.groupUse || {};
    dlHideUnknown = isBasic(f);
    var cal = calendarLink(f, d);
    var cst = calState(f, d);
    var mJa = monthJa(S.monthOf(d));
    var src = safeUrl(op.source) || safeUrl(f.url);
    var mapBtn = f.lat != null ? '<button type="button" class="head-map" data-show-map="' + esc(f.id) + '">' + icon('map') + '<span>地図で見る</span></button>' : '';
    var h = '<div class="page-head"><button type="button" class="back" data-close-page>' + icon('back') + '一覧へ</button>' +
      '<span class="head-title" aria-hidden="true">' + esc(nameOf(f)) + '</span>' + mapBtn + '</div><div class="page-body">';
    var hasPhoto = (f.photos || []).some(function (p) { return p && p.file; });
    h += '<h2 class="d-title">' + esc(nameOf(f)) + '</h2>';
    if (f.shortName && f.shortName !== f.name) h += '<p class="d-official">正式名 ' + esc(f.name) + '</p>';
    h += '<p class="d-sub">' + metaLine(f) + (f.kind ? ' · ' + esc(f.kind) : '') + '</p>';
    h += '<section class="d-sec day-sec" id="dDay">' + dayBlockHtml(f, d) + '</section>';
    // 工事・使用制限などのお知らせ（今日から6週間に重なるもの）
    var horizon = S.addDays(now.date, 41);
    var alerts = (f.alerts || []).filter(function (a) { return a && a.text && (!a.to || a.to >= now.date) && (!a.from || a.from <= horizon); });
    if (alerts.length) {
      h += '<div class="alert" role="note"><b>お知らせ</b>' + alerts.map(function (a) { return '<p>' + esc(a.text) + '</p>'; }).join('') + '</div>';
    }
    // 自分の印
    var w = ME.isWant(f.id), v = ME.isWent(f.id);
    h += '<div class="d-actions">' +
      '<button type="button" class="act' + (w ? ' on' : '') + '" data-want="' + esc(f.id) + '" aria-pressed="' + w + '">' + icon(w ? 'star-on' : 'star') + '行きたい</button>' +
      '<button type="button" class="act' + (v ? ' on' : '') + '" data-went="' + esc(f.id) + '" aria-pressed="' + v + '">' + icon(v ? 'check-on' : 'check') + '行った</button>' +
      '<button type="button" class="act" data-log="' + esc(f.id) + '">' + icon('note') + '練習を記録</button></div>';

    if (isBasic(f)) h += '<p class="notice">' + (f.kind ? esc(f.kind) + 'です。' : '') + 'この施設は、場所・バドミントンができること・予約の窓口までを載せています。料金と申し込める時期は、施設の案内で確かめてください。</p>';
    h += heroHtml(f);
    h += factsHtml(f);
    // このページの中の節へ飛ぶ（ページの #f= は変えない）
    var jumps = [];
    if (op.status === 'yes') jumps.push(['dDay', '個人開放']);
    jumps.push(['dBook', '予約']);
    jumps.push(['dSpec', '施設']);
    jumps.push(['dAccess', 'アクセス']);
    h += '<nav class="jump" aria-label="このページの節">' + jumps.map(function (j) {
      return '<button type="button" class="jtab" data-jump="' + j[0] + '">' + esc(j[1]) + '</button>';
    }).join('') + '</nav>';

    // 行く前の確認
    h += '<section class="d-sec"><h2>行く前の確認</h2>';
    if (op.status === 'yes') {
      var pre = [];
      pre.push(['参加のしかた', op.entry ? rulesHtml(op.entry) : null]);
      if (op.ticket) pre.push(['整理券・抽選', rulesHtml(op.ticket)]);
      if (op.eligibility) pre.push(['利用できる人', rulesHtml(op.eligibility)]);
      pre.push(['1人での参加', op.solo === 'yes' ? '1人でも参加できると公式に記載あり'
        : op.solo === 'no' ? '<b>1人だけでは利用できません</b>' + (op.soloNote ? '<br><span class="muted">' + esc(op.soloNote) + '</span>' : '')
          : '<span class="unk">公式の記載なし（相手の紹介や組み合わせは保証されません）</span>']);
      pre.push(['持ち物', listHtml(op.bring)]);
      if (op.rental) pre.push(['貸出', esc(op.rental)]);
      pre.push(['料金', feeRows(f)]);
      if (f.tel) pre.push(['電話', '<a href="tel:' + esc(f.tel.replace(/[^\d+]/g, '')) + '">' + esc(f.tel) + '</a>']);
      if (f.publicNote) pre.push(['補足', esc(f.publicNote)]);
      h += dl(pre);
      h += '<p class="notice">大会・教室などで個人開放が無い日があります。<b>行く日の予定表</b>を公式ページで確かめてください。</p>';
    } else if (op.status === 'no') {
      h += '<p class="lead">バドミントンの個人開放はありません。' + (bookTri(f) === true ? '団体でコートを借りることはできます。' : '') + '</p>';
    } else {
      h += '<p class="lead">バドミントンの個人開放があるかは、まだ確認できていません。</p>';
      if (f.tel) h += dl([['電話', '<a href="tel:' + esc(f.tel.replace(/[^\d+]/g, '')) + '">' + esc(f.tel) + '</a>']]);
    }
    if (op.status !== 'yes') h += '<div class="linkrow">' + shareButtonHtml(f, false) + '</div>';
    h += '</section>';

    // 個人開放の日程（6週間）
    if (op.status === 'yes') {
      var days = upcomingDays(f);
      var openDays = days.filter(function (l) { return l.kind === 'open'; }).length;
      h += '<section class="d-sec"><h2>個人開放の日程<small>今日から6週間' + (openDays ? '・' + openDays + '日' : '') + '</small></h2>';
      h += '<div id="dUp">' + upcomingHtml(days, d) + '</div>';
      if (op.calendarOnly) {
        var cm = coveredMonths(op);
        h += '<p class="lead">日程は月ごとの予定表で公開されています。' +
          (cm.length ? cm.join('・') + 'の予定表の日程を、上に載せています。ほかの月は予定表で確かめてください。' : '日ごとの日程は、予定表で確かめてください。') +
          (cal ? ' <a class="nowrap" href="' + esc(cal.url) + '" target="_blank" rel="noopener">予定表を開く</a>' : '') + '</p>';
      } else if (!openDays) {
        h += '<p class="lead muted">6週間先までに、原則の日程から出せる枠はありません。</p>';
      }
      if ((op.sessions || []).length) {
        var sn = op.sessions.map(function (r) { return r.note || ''; });
        var oneNote = sn[0] && sn.every(function (x) { return x === sn[0]; }) ? sn[0] : null;
        h += '<table class="rules sess"><thead><tr><th>原則の曜日</th><th>時間</th><th>場所</th></tr></thead><tbody>' +
          op.sessions.map(function (r) {
            var sub = !oneNote && r.note;
            return '<tr' + (sub ? ' class="has-sub"' : '') + '><td>' + esc(daysLabel(r)) + '</td><td class="t">' + esc((r.start || '') + '〜' + (r.end || '')) + '</td><td class="p">' + esc(r.room || '') + '</td></tr>' +
              (sub ? '<tr class="sub"><td colspan="3"><span class="muted">' + noteHtml(r.note) + '</span></td></tr>' : '');
          }).join('') + '</tbody></table>' + (oneNote ? '<p class="muted small">' + noteHtml(oneNote) + '</p>' : '');
      }
      var ex = [];
      if (op.holidays === 'no') ex.push('祝日は個人開放なし');
      else if (op.holidays === 'unknown') ex.push('祝日の開放は未確認');
      if (f.closed) ex.push('休館日: ' + f.closed);
      (op.rules || []).forEach(function (r) { ex.push(r); });
      if (op.capacity) ex.push('定員: ' + op.capacity);
      if (ex.length) h += '<p class="notice">' + ex.map(rulesHtml).join('<br>') + '</p>';
      h += '</section>';
    }

    // 予約して借りる・施設（室・設備）
    h += bookingHtml(f);
    h += specHtml(f);

    // アクセス
    var gm = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((f.lat != null ? f.lat + ',' + f.lng : f.address || f.name));
    var gr = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent((f.lat != null ? f.lat + ',' + f.lng : f.address || f.name));
    var am2 = 'https://maps.apple.com/?q=' + encodeURIComponent(nameOf(f)) + (f.lat != null ? '&ll=' + f.lat + ',' + f.lng : '&address=' + encodeURIComponent(f.address || ''));
    h += '<section class="d-sec" id="dAccess"><h2>アクセス</h2>' + (hasPhoto ? aerialHtml(f, 'inset') : '') + dl([
      ['住所', f.address ? esc(f.address) : null],
      ['最寄り駅', f.station && f.station.name ? esc(stationText(f)) + (f.station.lines && f.station.lines.length ? '<br><span class="muted">' + esc(f.station.lines.join('・')) + '</span>' : '') : null],
      ['バス', f.busNote ? esc(f.busNote) : null]
    ]) + '<div class="linkrow">' +
      (f.lat != null ? '<a class="btn" href="' + esc(gr) + '" target="_blank" rel="noopener">' + icon('route') + '経路（Google マップ）</a>' : '') +
      '<a class="btn" href="' + esc(gm) + '" target="_blank" rel="noopener">Google マップ</a>' +
      '<a class="btn" href="' + esc(am2) + '" target="_blank" rel="noopener">Apple マップ</a></div>' +
      (f.lat == null ? '<p class="notice">地図上の位置は確認中です。</p>' : '') + '</section>';

    // 出典
    var srcs = (f.sources || []).filter(function (s) { return safeUrl(s.url); });
    h += '<section class="d-sec"><h2>情報の出典</h2>';
    if (safeUrl(f.url)) h += '<p class="lead"><a class="cell-link" href="' + esc(f.url) + '" target="_blank" rel="noopener">施設の公式ページ</a></p>';
    var have = srcs.map(function (s) { return s.url; }).concat([f.url]);
    h += '<ul class="sources">' + srcs.concat(detailSources(f, have)).map(function (s) {
      return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label || s.url) + '</a>' +
        (s.updated ? ' <span class="muted">ページの更新 ' + esc(s.updated) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
    // 写真と空中写真の出典
    var credits = (f.photos || []).filter(function (p) { return p && p.file && p.credit; }).map(function (p) {
      var c = p.credit;
      return '<li>写真 ' + esc(c.author) + '「' + ext(c.page, esc(c.title || '元の写真')) + '」' +
        (safeUrl(c.licenseUrl) ? ext(c.licenseUrl, esc(licenseJa(c.license))) : esc(licenseJa(c.license))) + '（Wikimedia Commons。縮小して掲載）</li>';
    });
    if (f.lat != null) credits.push('<li>空中写真 ' + ext(GSI_LIST, '国土地理院（地理院タイル）') + '</li>');
    if (credits.length) h += '<ul class="sources credits">' + credits.join('') + '</ul>';
    var chk = (op.checked || f.checked);
    if (chk) {
      var age = S.diffDays(chk, now.date);
      h += '<p class="notice">' + esc(jpDate(chk)) + 'に公式ページの記載を確かめました（' + (isBasic(f) ? '場所・バドミントンができること・予約の窓口' : '原則の日程・料金・参加のしかた') + '）。' +
        (age > 60 ? '<br><b>確かめてから2か月以上たっています。</b>' : '') +
        (op.status === 'yes' ? ' ' + esc(mJa + (cst === 'full' ? 'の予定表にある休み・変更を、日程に反映しています。' : cst === 'partial' ? 'の予定表の休み・変更は、一部だけ日程に反映しています。' : 'の休み・変更は、日程に反映していません。')) : '') + '</p>';
    }
    h += '<div class="linkrow"><button type="button" class="btn" data-report="' + esc(f.id) + '">情報の修正を送る</button></div></section>';

    // 自分の記録
    var logs = ME.logsFor(f.id);
    h += '<section class="d-sec"><h2>自分の記録<small>この端末だけに保存</small></h2>';
    if (logs.length) {
      h += '<ul class="logs">' + logs.map(function (l) {
        return '<li><span><b>' + esc(shortDate(l.date)) + '</b> ' + esc((l.start || '') + (l.end ? '〜' + l.end : '')) + '</span>' +
          '<button type="button" class="del" data-del-log="' + esc(l.id) + '">消す</button>' +
          (l.memo ? '<span class="l-memo">' + esc(l.memo) + '</span>' : '') + '</li>';
      }).join('') + '</ul>';
    } else {
      h += '<p class="lead muted">まだ記録はありません。</p>';
    }
    h += '<div class="linkrow"><button type="button" class="btn" data-log="' + esc(f.id) + '">' + icon('note') + '練習を記録</button></div></section>';
    h += '</div>';
    dlHideUnknown = false;

    page.innerHTML = h;
    if (moreWas != null) restoreMore(moreWas);
    page.hidden = false;
    fillAerial(page);
    page.dataset.id = f.id;
    page.dataset.date = d;
    setInert();
    page.scrollTop = keep != null ? keep : 0;
    spyJump();
    var target = opts.focus ? page.querySelector(opts.focus) || (opts.refresh ? $('dDayHead') : null) : null;
    if (target) target.focus({ preventScroll: keep != null });
    else if (!opts.refresh || hadFocus) {
      var back = page.querySelector('[data-close-page]');
      if (back) back.focus({ preventScroll: true });
    }
    if (!opts.refresh) select(f.id, { fly: !narrow.matches, popup: false });
  }

  // 節へ飛ぶタブ: 今いる節（貼りついたタブの下の線を越えた最後の節）に下線を付ける
  var spyFrame = 0;
  function spyJump() {
    spyFrame = 0;
    var page = $('detail');
    var pHead = page.hidden ? null : page.querySelector('.page-head');
    var dTitle = page.hidden ? null : page.querySelector('.d-title');
    if (pHead && dTitle && pHead.getBoundingClientRect && dTitle.getBoundingClientRect) {
      pHead.classList.toggle('scrolled', dTitle.getBoundingClientRect().bottom <= pHead.getBoundingClientRect().bottom + 4);
    }
    var nav = page.hidden ? null : page.querySelector('.jump');
    if (!nav) return;
    var line = nav.getBoundingClientRect().bottom + 12, cur = null;
    var tabs = nav.querySelectorAll('[data-jump]');
    tabs.forEach(function (b) {
      var sec = $(b.dataset.jump);
      if (sec && sec.getBoundingClientRect().top <= line) cur = b;
    });
    tabs.forEach(function (b) {
      if (b === cur) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  // 詳細の中で日を選ぶ。一覧の日付も合わせ、リンクの日付も替える
  function pickDay(day) {
    var page = $('detail');
    if (page.hidden || !okDate(day)) return;
    var id = page.dataset.id;
    state.date = day;
    render();
    var hash = 'f=' + encodeURIComponent(id) + '&d=' + day;
    history.replaceState(history.state, '', '?openExternalBrowser=1#' + hash);
    routed = hash;
    openDetail(id, day, { refresh: true, top: true, focus: '#dDayHead' });
  }

  // 時刻が進んだときに、開いている詳細を直す。読んでいる位置と操作の場所は動かさない
  function refreshDetail(dayChanged) {
    var page = $('detail');
    if (page.hidden) return;
    var id = page.dataset.id, d = page.dataset.date || now.date;
    if (d < now.date) {
      // 選んでいた日が過ぎたら今日にし、リンクの日付も合わせる
      d = now.date;
      if (/(^|&)d=/.test(location.hash)) {
        var hash = 'f=' + encodeURIComponent(id) + '&d=' + d;
        history.replaceState(history.state, '', '?openExternalBrowser=1#' + hash);
        routed = hash;
      }
    }
    var a = document.activeElement;
    var key = page.contains(a) ? focusKey(a) : null;
    var more = page.querySelector('details.more');
    var moreOpen = more ? more.open : null;
    if (dayChanged || d !== page.dataset.date) {
      // 日が変わったら全体を作り直す。読んでいる位置・操作の場所・「続きを見る」の開閉は保つ
      openDetail(id, d, { refresh: true, focus: key && key !== '[data-close-page]' ? key : null });
      restoreMore(moreOpen);
      return;
    }
    var f = BY[id];
    var box = $('dDay'), up = $('dUp');
    if (box) {
      var inBox = box.contains(a);
      if (!inBox || key) {
        box.innerHTML = dayBlockHtml(f, d);
        if (inBox) refocus(box, key);
      }
    }
    if (up) {
      var inUp = up.contains(a);
      if (!inUp || key) {
        up.innerHTML = upcomingHtml(upcomingDays(f), d);
        restoreMore(moreOpen);
        if (inUp) refocus(up, key);
      }
    }
  }
  // 描き直したあとに同じ操作の場所を探すための印（id か、選ぶ日の data-day）
  function focusKey(el) {
    if (!el || el === document.body) return null;
    if (el.id) return '#' + el.id;
    if (el.dataset && el.dataset.day) return '[data-day="' + el.dataset.day + '"]';
    if (el.hasAttribute && el.hasAttribute('data-close-page')) return '[data-close-page]';
    if (el.tagName === 'SUMMARY' && el.parentNode && el.parentNode.classList.contains('more')) return 'details.more > summary';
    return null;
  }
  function refocus(root, key) {
    var el = (key && root.querySelector(key)) || $('dDayHead');
    if (el) el.focus({ preventScroll: true });
  }
  // 毎分の更新と日の変わり目では、利用者が開いた・閉じた状態をそのまま戻す。
  // 選んだ日が後ろにあるときに自動で開くのは、初めて開いたときと、利用者が日を選んだときだけ
  function restoreMore(open) {
    var m = $('detail').querySelector('details.more');
    if (m && open != null) m.open = open;
  }

  // 詳細・自分の記録を開いている間は、後ろの検索・一覧（電話では地図も）を操作できなくする
  function setInert() {
    var open = !$('detail').hidden || !$('me').hidden || !$('guide').hidden;
    $('top').inert = open;
    $('sheet').inert = open;
    $('mapwrap').inert = (open && narrow.matches) || !$('guide').hidden;
    // 予約のしかたは詳細の上に重ねて開くので、その間は下の詳細も操作できなくする
    $('detail').inert = !$('guide').hidden;
    syncTabbar();
  }

  function closeDetail() {
    var page = $('detail');
    if (page.hidden) return;
    var id = page.dataset.id;
    page.hidden = true;
    page.innerHTML = '';
    setInert();
    // 戻る先: 開いた枠の行 → 開いた場所 → その施設の行 → 一覧の見出し（共有のリンクで開いたとき）
    var key = lastKey && window.CSS && CSS.escape ? CSS.escape(lastKey) : lastKey;
    var prev = lastFocus && lastFocus !== document.body && document.contains(lastFocus) ? lastFocus : null;
    var target = (key && document.querySelector('[data-key="' + key + '"]')) || prev ||
      (id && document.querySelector('.row[data-id="' + id + '"]')) || $('listTitle');
    lastFocus = null;
    lastKey = null;
    if (target && target.focus) target.focus({ preventScroll: false });
  }

  function homeScreenHtml() {
    return '<p>iPhone では、Safari の「共有 → ホーム画面に追加」で置けます。</p>' +
      '<p>Safari の記録は、ホーム画面のアプリに引き継がれないことがあります。Safari で「控えを保存」し、ホーム画面のアプリで「控えから戻す」を使ってください。</p>';
  }

  // ---------- 自分の記録 ----------
  function openMe() {
    var m = ME.get();
    var want = Object.keys(m.want).filter(function (id) { return BY[id]; });
    var went = Object.keys(m.went).filter(function (id) { return BY[id]; });
    var logs = m.logs.slice().sort(function (a, b) { return cmp(b.date, a.date); });
    var month = now.date.slice(0, 7);
    var thisMonth = logs.filter(function (l) { return (l.date || '').slice(0, 7) === month; }).length;
    var h = '<div class="page-head"><button type="button" class="back" data-close-page>' + icon('back') + '一覧へ</button></div><div class="page-body">';
    h += '<h2 class="d-title" tabindex="-1">自分の記録</h2><p class="d-sub">この端末のブラウザにだけ保存しています。ほかの人には見えません。</p>';
    if (!ME.persistent()) h += '<p class="notice">このブラウザでは保存ができません。閉じると記録は消えます。</p>';
    h += '<div class="stat"><div><b>' + went.length + '<small> / ' + FAC.length + '</small></b><span>行った施設</span></div><div><b>' + logs.length + '</b><span>練習の記録</span></div><div><b>' + thisMonth + '</b><span>今月の練習</span></div></div>';
    function flist(ids) {
      if (!ids.length) return '<p class="lead muted">まだありません。</p>';
      return '<ul class="flist">' + ids.map(function (id) {
        var f = BY[id], nx = S.nextSessions(f, now, 1)[0], th = thumbHtml(f);
        return '<li><button type="button" class="' + (th ? 'has-thumb' : '') + '" data-open="' + esc(id) + '">' + th + '<b>' + esc(nameOf(f)) + '</b><span>' + esc(cityOf(f)) +
          (nx ? ' · 次の個人開放 ' + esc(shortDate(nx.date) + ' ' + nx.start) : '') + '</span></button></li>';
      }).join('') + '</ul>';
    }
    h += '<section class="d-sec"><h2>行きたい<small>' + want.length + '</small></h2>' + flist(want) + '</section>';
    h += '<section class="d-sec"><h2>行った<small>' + went.length + '</small></h2>' + flist(went) + '</section>';
    h += '<section class="d-sec"><h2>練習の記録<small>' + logs.length + '</small></h2>';
    if (logs.length) {
      // 日ごとにまとめる（新しい日から）。日の中は始めた時刻の順に、時刻の縦の線でつなぐ
      var days = [];
      logs.forEach(function (l) {
        var last = days[days.length - 1];
        if (last && last.date === l.date) last.list.push(l); else days.push({ date: l.date, list: [l] });
      });
      h += days.map(function (g) {
        var ok = /^\d{4}-\d{2}-\d{2}$/.test(g.date || '');
        var label = !ok ? (g.date || '日付なし') : (S.parts(g.date).y !== S.parts(now.date).y ? S.parts(g.date).y + '年' : '') + longDate(g.date);
        g.list.sort(function (a, b) { return cmp(a.start || '', b.start || ''); });
        return '<h3 class="j-date">' + esc(label) + '</h3><ul class="logs journal">' + g.list.map(function (l) {
          var f = BY[l.facilityId], th = f ? thumbHtml(f) : '';
          var span = l.end ? '〜' + l.end + playTime(l.start, l.end) : '';
          return '<li' + (th ? ' class="has-thumb"' : '') + '><span class="j-time num">' + esc(l.start || '') + '</span><span class="j-main">' + th +
            (f ? '<button type="button" class="j-fac" data-open="' + esc(f.id) + '">' + esc(nameOf(f)) + '</button>' : '<b>（掲載外の施設）</b>') +
            (span ? '<span class="j-span num">' + esc(span) + '</span>' : '') +
            (l.memo ? '<span class="l-memo">' + esc(l.memo) + '</span>' : '') + '</span>' +
            '<button type="button" class="del" data-del-log="' + esc(l.id) + '">消す</button></li>';
        }).join('') + '</ul>';
      }).join('');
    } else {
      h += '<p class="lead muted">下のボタンや、施設の詳細の「練習を記録」から残せます。</p>';
    }
    h += '<div class="linkrow"><button type="button" class="btn" data-log-any>' + icon('note') + '練習を記録</button></div>';
    h += '</section>';
    h += '<section class="d-sec"><h2>控え</h2><p class="lead">機種を変えるときや、ブラウザのデータを消す前に、控えのファイルを保存してください。</p>' +
      '<div class="linkrow"><button type="button" class="btn" id="exportMe">控えを保存</button>' +
      '<label class="btn">控えから戻す<input type="file" id="importMe" accept="application/json,.json" hidden></label></div></section>';
    h += '<section class="d-sec home-screen"><h2>ホーム画面に追加</h2>' + homeScreenHtml() + '</section>';
    h += '</div>';
    var page = $('me');
    if (!lastFocus) lastFocus = document.activeElement;
    page.innerHTML = h;
    page.hidden = false;
    page.scrollTop = 0;
    setInert();
    $('exportMe').onclick = exportMe;
    $('importMe').onchange = importMe;
    // 電話では「一覧へ」を出さない（下のタブで戻る）ので、頁の題へ
    var back = page.querySelector('[data-close-page]'), title = page.querySelector('.d-title');
    if (back && back.offsetParent) back.focus({ preventScroll: true });
    else if (title && title.focus) title.focus({ preventScroll: true });
    else if (back) back.focus({ preventScroll: true });
  }
  // 練習した長さ（「 · 2時間30分」）。時刻が読めないときは付けない
  function playTime(a, b) {
    var m = (S.toMin(b) || 0) - (S.toMin(a) || 0);
    if (!S.toMin(a) || !S.toMin(b) || m <= 0) return '';
    return ' · ' + (m >= 60 ? Math.floor(m / 60) + '時間' : '') + (m % 60 ? (m % 60) + '分' : '');
  }
  function closeMe() {
    var page = $('me');
    if (page.hidden) return;
    page.hidden = true;
    page.innerHTML = '';
    setInert();
    var t = lastFocus; lastFocus = null;
    if (t && t.focus && document.contains(t)) t.focus();
  }
  // ---------- 予約のしかた（予約システムごと。#g= だけなら市町村の一覧） ----------
  var guideFrom = null;
  function cityRank(c) { var i = CITY_ORDER.indexOf(c); return i < 0 ? 99 : i; }
  // 新しいシステムのページにも、ある利用月からそのシステムで申し込む施設を並べる
  function sysFacilities(sid) { return FAC.filter(function (f) { var nx = nextSysOf(f); return sysIdOf(f) === sid || (nx && nx.id === sid); }); }
  function guideAvailHtml(sy) {
    var h = '<p class="lead">' + loginLine(sy.loginToView, true) + '</p>' + outageHtml(sy);
    if (sy.howToView && sy.howToView.length) h += viewStepsHtml(sy.howToView);
    else h += '<p class="small muted">画面での操作の手順は、まだ確かめていません。</p>';
    h += symbolsHtml(sy.symbols);
    if (safeUrl(sy.url)) h += '<div class="linkrow">' + ext(sy.url, icon('out') + '空き状況を見る（公式）', 'btn sub') + '</div>';
    if (safeUrl(sy.manualUrl)) h += '<p class="small">' + ext(sy.manualUrl, '予約システムの操作の手引き（公式）') + (sy.manualNote ? '<br><span class="muted">' + esc(sy.manualNote) + '</span>' : '') + '</p>';
    return h + '<p class="muted small">空きは、予約システムの画面がいちばん新しい情報です。この地図には空きを写していません。</p>';
  }
  function openGuide(sid) {
    var page = $('guide');
    var h = '<div class="page-head"><button type="button" class="back" data-close-page>' + icon('back') + '戻る</button></div><div class="page-body">';
    if (!sid) {
      var ids = Object.keys(SYS).sort(function (a, b) { return cityRank(SYS[a].city) - cityRank(SYS[b].city) || cmp(a, b); });
      if (!ids.length) return false;
      h += '<h2 class="d-title">施設の予約のしかた</h2><p class="d-sub">団体で体育館を借りるときの、市町村ごとの予約システムと決まりです。</p>';
      h += '<ul class="flist">' + ids.map(function (k) {
        var sy = SYS[k], n = sysFacilities(k).length;
        return '<li><button type="button" data-guide="' + esc(k) + '"><b>' + esc(sy.city) + '</b><span>' + esc(sy.name) + (n ? ' · この地図の施設 ' + n : '') + '</span></button></li>';
      }).join('') + '</ul>';
    } else {
      var sy = SYS[sid];
      if (!sy) return false;
      var facs = sysFacilities(sid);
      h += '<h2 class="d-title">' + esc(sy.city) + 'の施設の予約のしかた</h2><p class="d-sub">' + esc(sy.name) + '</p>';
      if (safeUrl(sy.url)) h += '<div class="linkrow">' + ext(sy.url, icon('out') + '予約システムを開く', 'btn primary') + '</div>';
      // 予約システムの入れ替わり（施設の nextSystem から）。使う日でどちらのシステムかを書き、もう一方の予約のしかたへ
      var moves = [];
      FAC.forEach(function (f) {
        var nx = nextSysOf(f), cur = sysIdOf(f);
        if (!nx || !cur || (cur !== sid && nx.id !== sid)) return;
        if (!moves.some(function (m) { return m.cur === cur && m.nx.id === nx.id && m.nx.from === nx.from; })) moves.push({ cur: cur, nx: nx });
      });
      moves.forEach(function (m) {
        var old = SYS[m.cur], mine = m.cur === sid;
        h += '<p class="notice">' + esc(mine ? m.nx.until + 'は、この予約システムで申し込みます。' + m.nx.from + 'は、' + m.nx.sy.name + 'で申し込みます。'
          : m.nx.from + 'は、この予約システムで申し込みます。' + m.nx.until + 'は、' + old.name + 'で申し込みます。') + '</p>' +
          '<div class="linkrow"><button type="button" class="btn" data-guide="' + esc(mine ? m.nx.id : m.cur) + '">' + (mine ? '新しい予約システムの予約のしかた' : '今の予約システムの予約のしかた') + '</button></div>';
      });
      var flow = [['利用者登録', sy.register], ['抽選', sy.lottery], ['先着の予約', sy.firstCome], ['支払い', sy.payment], ['取消し', sy.cancel]];
      var full = facs.filter(function (f) { return !isBasic(f); }), nBasic = facs.length - full.length;
      var scope = nBasic ? '<p class="notice">' + (full.length ? 'この流れは、' + esc(full.map(nameOf).join('・')) + 'の案内で確かめた決まりです。' : '') +
        'この地図のほかの' + nBasic + '施設は、決まりが違うことがあるので、施設ごとの案内で確かめてください。</p>' : '';
      h += '<section class="d-sec"><h2>予約の流れ</h2>' + scope + '<ol class="flow">' + flow.map(function (x) {
        return '<li><b>' + esc(x[0]) + '</b><p>' + (x[1] ? rulesHtml(x[1]) : '<span class="unk">公式の案内では確かめていません</span>') + '</p></li>';
      }).join('') + '</ol>' + (sy.windows ? whenHtml(sy.windows, [], [sy.note]) : '') +
        (sy.note ? '<p class="notice">' + noteHtml(sy.note) + '</p>' : '') +
        '<p class="muted small">施設ごとに決まりが違うことがあります。施設のページの「予約して借りる」も見てください。</p></section>';
      h += '<section class="d-sec"><h2>空き状況の見方</h2>' + guideAvailHtml(sy) + '</section>';
      h += '<section class="d-sec"><h2>この地図の施設<small>' + facs.length + '</small></h2>' + (facs.length ? '<ul class="flist">' + facs.map(function (f) {
        return '<li><button type="button" data-open="' + esc(f.id) + '"><b>' + esc(nameOf(f)) + '</b><span>' + esc(cityOf(f)) +
          (isBasic(f) && f.kind ? ' · ' + esc(f.kind) : '') + ((f.openPlay || {}).status === 'yes' ? ' · 個人開放あり' : '') + (f.courtsMax ? ' · 最大' + f.courtsMax + '面' : '') + '</span></button></li>';
      }).join('') + '</ul>' : '<p class="lead muted">この地図に載せている施設はありません。</p>') + '</section>';
      var srcs = (sy.sources || []).filter(function (x) { return safeUrl(x.url); });
      h += '<section class="d-sec"><h2>情報の出典</h2><ul class="sources">' + srcs.map(function (x) {
        return '<li>' + ext(x.url, esc(x.label || x.url)) + '</li>';
      }).join('') + (safeUrl(sy.termsUrl) ? '<li>' + ext(sy.termsUrl, '予約システムの利用規約') + '</li>' : '') + '</ul>' +
        (sy.checked ? '<p class="notice">' + esc(jpDate(sy.checked)) + 'に公式の案内を確かめました。</p>' : '') + '</section>';
      h += '<div class="linkrow"><button type="button" class="btn" data-guide="">ほかの市町村の予約のしかた</button></div>';
    }
    h += '</div>';
    page.innerHTML = h;
    page.hidden = false;
    page.scrollTop = 0;
    setInert();
    var back = page.querySelector('[data-close-page]');
    if (back) back.focus({ preventScroll: true });
    return true;
  }
  function closeGuide() {
    var page = $('guide');
    if (page.hidden) return;
    page.hidden = true;
    page.innerHTML = '';
    setInert();
    var t = guideFrom; guideFrom = null;
    if (t && t.focus && document.contains(t)) t.focus({ preventScroll: true });
  }

  function exportMe() {
    var blob = new Blob([ME.exportJSON()], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'badminton-map-record-' + now.date + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function importMe(ev) {
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;
    file.text().then(function (t) {
      ME.importJSON(t);
      state.home = ME.getPref('home') || '';
      toast('控えから戻しました');
      openMe();
      render();
    }).catch(function () { toast('このファイルは読み込めませんでした'); });
  }

  // ---------- 対話の箱 ----------
  function syncLogTime(id, dateStr, form) {
    var f = BY[id];
    if (!f || !dateStr || !form.start || !form.end) return;
    var s = S.sessionsOn(f, dateStr)[0];
    form.start.value = s ? s.start : '';
    form.end.value = s ? s.end : '';
  }
  function buildLogFacOptions() {
    var m = ME.get();
    var marked = FAC.filter(function (f) { return m.went[f.id] || m.want[f.id]; });
    var sorted = FAC.slice().sort(function (a, b) {
      return (CITY_ORDER.indexOf(cityOf(a)) - CITY_ORDER.indexOf(cityOf(b))) || cmp(nameOf(a), nameOf(b));
    });
    function opt(f) { return '<option value="' + esc(f.id) + '">' + esc(cityOf(f) + ' · ' + nameOf(f)) + '</option>'; }
    if (!marked.length) return sorted.map(opt).join('');
    return '<optgroup label="行った・行きたい施設">' + marked.map(opt).join('') + '</optgroup>' +
      '<optgroup label="すべての施設">' + sorted.map(opt).join('') + '</optgroup>';
  }
  function openLog(id) {
    var form = $('logForm');
    if (form.reset) form.reset();
    var dv = state.date <= now.date ? state.date : now.date;
    if (form.date) form.date.value = dv;
    var facLabel = $('logFacility'), facField = $('logFacField'), facSel = $('logFacSelect');
    if (id && BY[id]) {
      var f = BY[id];
      form.dataset.id = id;
      facLabel.textContent = nameOf(f);
      facLabel.hidden = false;
      if (facField) facField.hidden = true;
      var s = S.sessionsOn(f, dv)[0];
      if (s && form.start && form.end) { form.start.value = s.start; form.end.value = s.end; }
    } else if (facField && facSel) {
      facLabel.hidden = true;
      facField.hidden = false;
      facSel.innerHTML = buildLogFacOptions();
      var firstId = facSel.value || (FAC[0] && FAC[0].id) || '';
      form.dataset.id = firstId;
      syncLogTime(firstId, dv, form);
    }
    $('dlgLog').showModal();
  }
  function openReport(id) {
    var f = BY[id];
    var form = $('reportForm');
    form.reset();
    form.dataset.id = id;
    $('reportFacility').textContent = nameOf(f);
    $('reportOut').hidden = true;
    $('reportSubmit').textContent = '文面を作る';
    $('dlgReport').showModal();
  }
  function openFilters() {
    var cities = {};
    FAC.forEach(function (f) { if (f.operatorCity) cities[f.operatorCity] = (cities[f.operatorCity] || 0) + 1; });
    var keys = Object.keys(cities).sort(function (a, b) { return CITY_ORDER.indexOf(a) - CITY_ORDER.indexOf(b); });
    $('cityChecks').innerHTML = keys.map(function (c) {
      return '<label><input type="checkbox" name="city" value="' + esc(c) + '"' + (state.cities[c] ? ' checked' : '') + '><span>' + esc(c) + '<span class="cnt">' + cities[c] + '</span></span></label>';
    }).join('');
    var fees = [[null, '指定なし'], [200, '200円まで'], [300, '300円まで'], [500, '500円まで']];
    $('feeRadios').innerHTML = fees.map(function (x) {
      return '<label><input type="radio" name="fee" value="' + (x[0] == null ? '' : x[0]) + '"' + (state.maxFee === x[0] ? ' checked' : '') + '><span>' + x[1] + '</span></label>';
    }).join('') + '<p class="hint" style="flex-basis:100%">市内・市外で料金が違う施設は、住んでいる市町村を選ぶとその料金で比べます。選ばないときは市外の料金です。</p>' +
      '<label class="field" style="flex-basis:100%">住んでいる市町村<select name="home"><option value="">選ばない（市外の料金）</option>' +
      CITY_ORDER.map(function (c) { return '<option' + (state.home === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '<option value="tama-out"' + (state.home === 'tama-out' ? ' selected' : '') + '>多摩地区の外</option></select></label>';
    var courts = [[null, '指定なし'], [4, '4面以上'], [6, '6面以上'], [8, '8面以上']];
    $('courtRadios').innerHTML = courts.map(function (x) {
      return '<label><input type="radio" name="courts" value="' + (x[0] == null ? '' : x[0]) + '"' + (state.minCourts === x[0] ? ' checked' : '') + '><span>' + x[1] + '</span></label>';
    }).join('') + '<p class="hint" style="flex-basis:100%">施設の最大の面数です。個人開放の日に全部の面を使えるとは限りません。</p>';
    var form = $('filtersForm');
    form.openOnly.checked = state.openOnly;
    form.bookOnly.checked = state.bookOnly;
    form.acOnly.checked = state.acOnly;
    form.excludePairs.checked = state.excludePairs;
    if (!form.includeUnknown) {
      var lab = document.createElement('label');
      lab.className = 'check';
      lab.innerHTML = '<input type="checkbox" name="includeUnknown"> 情報が未確認の施設も含める';
      form.openOnly.closest('fieldset').appendChild(lab);
    }
    form.includeUnknown.checked = state.includeUnknown;
    updateFilterPreview();
    $('dlgFilters').showModal();
  }
  function updateFilterPreview() {
    var form = $('filtersForm'), btn = $('applyFiltersBtn');
    if (!form || !btn || !form.querySelectorAll) return;
    var snap = {
      cities: state.cities, maxFee: state.maxFee, minCourts: state.minCourts,
      openOnly: state.openOnly, bookOnly: state.bookOnly, acOnly: state.acOnly,
      excludePairs: state.excludePairs, includeUnknown: state.includeUnknown, home: state.home
    };
    var cities = {};
    form.querySelectorAll('input[name="city"]:checked').forEach(function (i) { cities[i.value] = true; });
    var fee = form.querySelector('input[name="fee"]:checked');
    var c = form.querySelector('input[name="courts"]:checked');
    state.cities = cities;
    state.maxFee = fee && fee.value ? +fee.value : null;
    state.minCourts = c && c.value ? +c.value : null;
    state.openOnly = !!(form.openOnly && form.openOnly.checked);
    state.bookOnly = !!(form.bookOnly && form.bookOnly.checked);
    state.acOnly = !!(form.acOnly && form.acOnly.checked);
    state.excludePairs = !!(form.excludePairs && form.excludePairs.checked);
    state.includeUnknown = !!(form.includeUnknown && form.includeUnknown.checked);
    if (form.home && form.home.value !== undefined) state.home = form.home.value;
    var n = state.view === 'sessions'
      ? sessionItems(state.date, { upcomingOnly: true }).items.length
      : facilityItems().list.length;
    Object.assign(state, snap);
    btn.textContent = 'この条件で探す（' + n + '件）';
  }
  function applyFilters() {
    var form = $('filtersForm');
    state.cities = {};
    form.querySelectorAll('input[name="city"]:checked').forEach(function (i) { state.cities[i.value] = true; });
    var fee = form.querySelector('input[name="fee"]:checked');
    state.maxFee = fee && fee.value ? +fee.value : null;
    var c = form.querySelector('input[name="courts"]:checked');
    state.minCourts = c && c.value ? +c.value : null;
    state.openOnly = form.openOnly.checked;
    state.bookOnly = form.bookOnly.checked;
    state.acOnly = form.acOnly.checked;
    state.excludePairs = form.excludePairs.checked;
    state.includeUnknown = form.includeUnknown.checked;
    state.home = form.home.value;
    ME.setPref('home', state.home);
    render();
    if (citySelected().length) fitAll(true);
  }
  function clearModalFilters() {
    state.cities = {}; state.maxFee = null; state.minCourts = null;
    state.openOnly = false; state.bookOnly = false; state.acOnly = false;
    state.excludePairs = false; state.includeUnknown = false;
  }
  function clearAll() {
    state.q = ''; $('q').value = '';
    state.band = null;
    state.toggles = { walkIn: false, nearStation: false, parking: false };
    clearModalFilters();
    render();
  }
  function onActiveFilterClick(e) {
    var b = e.target.closest('[data-rm-city],[data-rm]');
    if (!b) return;
    if (b.dataset.rmCity) {
      delete state.cities[b.dataset.rmCity];
      render();
      fitAll(true);
      return;
    }
    var k = b.dataset.rm;
    if (k === 'modalAll') { clearModalFilters(); render(); fitAll(true); return; }
    if (k === 'maxFee') state.maxFee = null;
    else if (k === 'minCourts') state.minCourts = null;
    else if (k in state) state[k] = false;
    render();
  }

  function openAbout() {
    var cities = {};
    FAC.forEach(function (f) { if (f.operatorCity) cities[f.operatorCity] = 1; });
    var n = Object.keys(cities).length;
    $('aboutBody').innerHTML =
      '<p>多摩地区の公共の体育館で、バドミントンができる日時・料金・場所を、市町村の公式ページから集めて並べています。</p>' +
      '<h3>載せている施設</h3><p>' + FAC.length + '施設（' + n + '市町村）。市町村の主な体育館で、多摩地区のすべての体育館ではありません。学校の体育館の開放は載せていません。個人開放が無い施設や、個人開放があるか分からない施設も、場所が分かるように載せています。</p>' +
      '<h3>日程の見方</h3><ul><li><b>原則の日程</b>: 公式ページの「毎週金曜 16:30〜21:30」のような決まりから出した日時です。大会・教室で休みになる日があります。</li>' +
      '<li><b>予定表で確認</b>: その月の予定表にある休み・変更を反映した日時です。</li>' +
      '<li><b>随時</b>: 決まった時間内なら、いつ入ってもよい施設です。大会・教室などの時間は使えません。</li>' +
      '<li><b>件数</b>: 個人開放の枠の数です。入れ替え制の施設は、区分ごとに1件と数えます。</li>' +
      '<li><b>実施を確認</b>: 工事や案内の食い違いで、開放があるか分からない枠です。行く前に施設に確かめてください。</li>' +
      '<li><b>受付 ○時まで</b>: 入場や券の発売の締め切りです。過ぎると「受付終了」と出ます。</li>' +
      '<li>どの日程も、当日の入場や空きは保証しません。行く前に施設の予定表を確かめてください。</li>' +
      '<li>祝日と年末年始は、施設ごとの決まりに合わせて外しています。決まりが分からない日は「未確認」と出します。</li></ul>' +
      '<h3>料金</h3><p>大人の個人開放の料金を出しています。時間帯で違う施設は、枠ごとの料金です。市内・市外で違う施設は、住んでいる市町村を選ぶと、その料金で比べます。選ばないときは市外の料金です。市内料金にほかの市の人も入る施設や、カードなどが要る施設は「条件あり」と出します。</p>' +
      '<h3>距離</h3><p>現在地からの直線距離です。道のりや時間ではありません。</p>' +
      '<h3>自分の記録</h3><p>行きたい・行った・練習の記録は、この端末のブラウザにだけ保存します。送信はしません。</p>' +
      '<h3>ホーム画面に追加</h3>' + homeScreenHtml() +
      '<h3>情報の確認日</h3><p>' + (META.checked ? esc(jpRange(META.checked, META.checkedTo)) : '—') + '。誤りを見つけたら、施設の詳細の「情報の修正を送る」から知らせてください。</p>' +
      '<h3>地図</h3><p>地図は OpenFreeMap（© OpenMapTiles、© OpenStreetMap contributors）、位置は国土地理院の住所検索で求めています。</p>' +
      '<h3>写真</h3><p>施設の写真は、Wikimedia Commons にある、自由に使える利用許諾の写真です。撮影者と利用許諾は、各施設の頁に出しています。写真の無い施設は、' +
      ext(GSI_LIST, '地理院タイル') + '（全国最新写真（シームレス））の空中写真を出しています。' +
      (CFG.thumbAerial === false ? '一覧の小さな写真は、施設の写真を正方形に切り抜いて縮小したものです。' : '一覧の小さな写真は、これらを正方形に切り抜いて縮小したものです。') + '</p>';
    $('dlgAbout').showModal();
  }

  // ---------- 電話のシート ----------
  function setSheet(mode) {
    state.sheet = mode;
    $('sheet').classList.toggle('full', mode === 'full');
    $('toList').hidden = mode === 'full';
    $('toMap').hidden = mode !== 'full';
    applyPadding();
    syncTabbar();
    if (map && mode === 'peek') setTimeout(function () { map.resize(); }, 300);
  }

  // 電話の下のタブ（机の幅では上の「日程・施設」と「記録」を使う）。いまの表示に印を付ける
  function syncTabbar() {
    var cur = !$('me').hidden ? 'me' : (narrow.matches && state.sheet === 'peek') ? 'map' : state.view;
    document.querySelectorAll('#tabbar [data-tab]').forEach(function (b) {
      if (b.dataset.tab === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    // 詳細と予約のしかたを開いている間は、タブを隠す（戻るは画面の上の「一覧へ」）
    if (document.body) document.body.classList.toggle('pushed', !$('detail').hidden || !$('guide').hidden);
  }
  function onTab(tab, btn) {
    var paged = !$('me').hidden || !$('detail').hidden || !$('guide').hidden;
    var smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (tab === 'me') {
      if ($('me').hidden) { lastFocus = btn || null; lastKey = null; go('me'); }
      else $('me').scrollTo({ top: 0, behavior: smooth });
      return;
    }
    var same = !paged && (tab === 'map' ? state.sheet === 'peek' : state.view === tab && state.sheet === 'full');
    if (paged) { lastFocus = btn || null; lastKey = null; closePage(); }
    if (tab === 'map') { setSheet('peek'); return; }
    // いま出している一覧のタブをもう一度押したら、一覧の先頭へ
    if (same) { $('list').scrollTo({ top: 0, behavior: smooth }); return; }
    if (state.view !== tab) { state.view = tab; state.sort = tab === 'sessions' ? 'time' : (state.origin ? 'distance' : 'next'); render(); $('list').scrollTop = 0; }
    setSheet('full');
  }
  function initSheet() {
    var handle = $('sheetHandle'), sheet = $('sheet');
    var startY = 0, base = 0, dragging = false, moved = false;
    function peekOffset() { return sheet.getBoundingClientRect().height - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--peek-h')); }
    handle.addEventListener('pointerdown', function (e) {
      if (!narrow.matches) return;
      dragging = true; moved = false;
      startY = e.clientY;
      base = state.sheet === 'full' ? 0 : peekOffset();
      sheet.classList.add('dragging');
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dy = e.clientY - startY;
      if (Math.abs(dy) > 4) moved = true;
      var y = Math.min(Math.max(0, base + dy), peekOffset());
      sheet.style.transform = 'translateY(' + y + 'px)';
    });
    function end(e) {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove('dragging');
      sheet.style.transform = '';
      if (!moved) { setSheet(state.sheet === 'full' ? 'peek' : 'full'); return; }
      var dy = e.clientY - startY;
      setSheet(dy > 60 ? 'peek' : dy < -60 ? 'full' : state.sheet);
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSheet(state.sheet === 'full' ? 'peek' : 'full'); }
    });
    $('toList').addEventListener('click', function () { setSheet('full'); });
    $('toMap').addEventListener('click', function () { setSheet('peek'); });
    var ro = new ResizeObserver(function () {
      document.documentElement.style.setProperty('--top-h', $('top').getBoundingClientRect().height + 'px');
    });
    ro.observe($('top'));
  }

  // ---------- 操作 ----------
  function onListClick(e) {
    var t = e.target.closest('[data-open],[data-goto],[data-clear],[data-include-unknown],[data-about]');
    if (!t) return;
    if (t.hasAttribute('data-about')) { openAbout(); return; }
    if (t.hasAttribute('data-goto')) { state.date = t.dataset.goto; render(); return; }
    if (t.hasAttribute('data-clear')) { clearAll(); return; }
    if (t.hasAttribute('data-include-unknown')) { state.includeUnknown = true; render(); return; }
    if (t.dataset.open) {
      // 地図の吹き出しから別の施設を開くときは、詳細を差し替える（「一覧へ」で一覧に戻れるように）
      var swap = !$('detail').hidden;
      if (swap) { lastFocus = null; lastKey = null; } else { lastFocus = t; lastKey = t.dataset.key || null; }
      if (popup) popup.remove();
      go('f=' + encodeURIComponent(t.dataset.open) + (state.view === 'sessions' ? '&d=' + state.date : ''), swap);
    }
  }

  function onPageClick(e) {
    var t = e.target.closest('button,[data-open]');
    if (!t) return;
    if (t.hasAttribute('data-close-page')) { closePage(); return; }
    if (t.dataset.showMap) { showOnMap(t.dataset.showMap); return; }
    if (t.hasAttribute('data-log-any')) { openLog(null); return; }
    if (t.dataset.photo) {
      // 端まで来たら反対の端へ
      var ps = t.parentNode.querySelector('.photos'), pw = ps.clientWidth, pn = ps.children.length;
      var pi = (Math.round(ps.scrollLeft / pw) + Number(t.dataset.photo) + pn) % pn;
      ps.scrollTo({ left: pi * pw, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    if (t.dataset.jump) {
      var sec = $(t.dataset.jump);
      if (sec) sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (t.dataset.guide != null) { guideFrom = t; go('g=' + encodeURIComponent(t.dataset.guide)); return; }
    if (t.dataset.open) { lastFocus = t; lastKey = null; go('f=' + encodeURIComponent(t.dataset.open)); return; }
    if (t.dataset.day) { pickDay(t.dataset.day); return; }
    var dd = $('detail').dataset.date;
    if (t.dataset.want) { ME.toggleWant(t.dataset.want); openDetail(t.dataset.want, dd, { refresh: true, focus: '[data-want="' + t.dataset.want + '"]' }); render(); toast(ME.isWant(t.dataset.want) ? '行きたいに入れました' : '行きたいから外しました'); return; }
    if (t.dataset.went) { ME.toggleWent(t.dataset.went); openDetail(t.dataset.went, dd, { refresh: true, focus: '[data-went="' + t.dataset.went + '"]' }); render(); toast(ME.isWent(t.dataset.went) ? '行ったに入れました' : '行ったから外しました'); return; }
    if (t.dataset.log) { openLog(t.dataset.log); return; }
    if (t.dataset.report) { openReport(t.dataset.report); return; }
    if (t.dataset.delLog) {
      ME.removeLog(t.dataset.delLog);
      if (!$('detail').hidden) openDetail($('detail').dataset.id, dd, { refresh: true });
      if (!$('me').hidden) openMe();
      toast('記録を消しました');
      return;
    }
    if (t.dataset.share) {
      shareDay(BY[t.dataset.share], dd || state.date);
    }
  }
  function sharePayload(f, d) {
    var info = S.dayInfo(f, d), op = f.openPlay || {};
    var hasSessions = op.status === 'yes' && info.sessions.length > 0;
    var url = R.externalUrl(location, 'f=' + encodeURIComponent(f.id) + (hasSessions ? '&d=' + d : ''));
    if (!hasSessions) return { title: nameOf(f), text: [nameOf(f), cityOf(f), url].filter(Boolean).join('\n'), url: url };
    var lines = [jpDate(d) + '（' + wk(d) + '） ' + nameOf(f)];
    var fee0 = feeText(f, true, info.sessions[0]) || '料金は未確認';
    var sameFee = info.sessions.every(function (x) { return (feeText(f, true, x) || '料金は未確認') === fee0; });
    // 日程の区分ごとにまとめ、確認済みと原則の日程を混同しない。
    var statuses = uniq(info.sessions.map(function (x) { return x.status === 'confirmed' ? '予定表で確認' : '原則の日程'; }));
    statuses.forEach(function (status) {
      lines.push('（' + status + '）');
      info.sessions.forEach(function (x) {
        if ((x.status === 'confirmed' ? '予定表で確認' : '原則の日程') !== status) return;
        lines.push((x.anytime ? '時間内はいつでも ' : '') + x.start + '〜' + x.end +
          (sameFee ? '' : ' ' + (feeText(f, true, x) || '料金は未確認')));
        if (x.uncertain) lines.push(x.uncertain);
      });
    });
    if (sameFee) lines.push(fee0);
    lines.push('行く前に公式の予定表を確かめてください。', url);
    return { title: nameOf(f) + ' ' + shortDate(d), text: lines.join('\n'), url: url };
  }
  function showShareFallback(payload) {
    $('shareText').value = payload.text;
    $('shareStatus').textContent = '文とリンクをコピーして送れます。';
    if (!$('dlgShare').open) $('dlgShare').showModal();
    $('shareText').focus();
    $('shareText').select();
  }
  function shareDay(f, d) {
    var payload = sharePayload(f, d);
    function failed(error) { if (!error || error.name !== 'AbortError') showShareFallback(payload); }
    if (!navigator.share) { showShareFallback(payload); return Promise.resolve(); }
    try { return Promise.resolve(navigator.share(payload)).catch(failed); }
    catch (error) { failed(error); return Promise.resolve(); }
  }
  function syncLineBanner() {
    var link = $('lineExternal');
    link.hidden = !(CFG.showLineBrowserHint && /Line\//i.test(navigator.userAgent || ''));
    link.href = R.externalUrl(location, location.hash);
  }
  function copyText(text, ok) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(ok); }, function () { toast('コピーできませんでした'); });
    } else {
      toast('コピーできませんでした');
    }
  }
  // アプリの中で進んだ画面には印（bm）を付ける。印があれば「一覧へ」は1つ戻る。
  // 共有のリンクやブックマークから直接開いたときは、前のページへ戻らず、その場で一覧に替える
  var routed = null, pendingMapId = null;
  function showOnMap(id) {
    if (!BY[id]) return;
    pendingMapId = id;
    lastFocus = null;
    lastKey = null;
    closePage();
  }
  function go(hash, replace) {
    if (replace) history.replaceState(history.state, '', '?openExternalBrowser=1#' + hash);
    else history.pushState({ bm: 1, key: lastKey || null }, '', '?openExternalBrowser=1#' + hash);
    route();
  }
  function closePage() {
    if (history.state && history.state.bm) { history.back(); return; }
    history.replaceState(null, '', location.pathname + '?openExternalBrowser=1');
    route();
  }

  function route() {
    syncLineBanner();
    var h = location.hash.replace(/^#/, '');
    if (h === routed) return;
    routed = h;
    var parsed = R.parse(h, { today: now.date, facilities: BY, systems: SYS });
    if (parsed.kind === 'me') { closeGuide(); closeDetail(); openMe(); return; }
    closeMe();
    if (parsed.kind === 'guide' && openGuide(parsed.id)) return;
    closeGuide();
    var d = parsed.date;
    if (okDate(d) && state.date !== d) { state.date = d; state.view = 'sessions'; render(); }
    var id = parsed.kind === 'facility' ? parsed.id : null;
    if (parsed.canonicalHash) {
      // 過ぎた日・あり得ない日のリンクは日付を外す（一覧で選んでいる日で開く）
      d = null;
      routed = parsed.canonicalHash;
      history.replaceState(history.state, '', '?openExternalBrowser=1#' + routed);
    }
    if (id && BY[id]) {
      var cur = $('detail');
      if (!cur.hidden && cur.dataset.id === id && (d === null || d === cur.dataset.date)) return;
      if (!lastKey && history.state && history.state.key) lastKey = history.state.key;
      openDetail(id, d);
    } else {
      closeDetail();
      if (pendingMapId) {
        var pid = pendingMapId;
        pendingMapId = null;
        if (narrow.matches) setSheet('peek');
        setTimeout(function () { select(pid, { fly: true, popup: true, scroll: true }); }, 80);
      }
    }
  }

  function bind() {
    $('list').addEventListener('click', onListClick);
    $('foot').addEventListener('click', onListClick);
    $('list').addEventListener('mouseover', function (e) {
      var r = e.target.closest('.row'); if (r) hoverPin(r.dataset.id, true);
    });
    $('list').addEventListener('mouseout', function (e) {
      var r = e.target.closest('.row'); if (r) hoverPin(r.dataset.id, false);
    });
    $('detail').addEventListener('click', onPageClick);
    $('detail').addEventListener('scroll', function () { if (!spyFrame) spyFrame = requestAnimationFrame(spyJump); }, { passive: true });
    $('me').addEventListener('click', onPageClick);
    $('guide').addEventListener('click', onPageClick);
    $('strip').addEventListener('click', function (e) {
      var b = e.target.closest('[data-date]'); if (!b) return;
      state.date = b.dataset.date; render();
    });
    document.querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { state.view = b.dataset.view; state.sort = state.view === 'sessions' ? 'time' : (state.origin ? 'distance' : 'next'); render(); });
    });
    document.querySelectorAll('[data-band]').forEach(function (b) {
      b.addEventListener('click', function () { state.band = state.band === b.dataset.band ? null : b.dataset.band; render(); });
    });
    document.querySelectorAll('[data-toggle]').forEach(function (b) {
      b.addEventListener('click', function () { state.toggles[b.dataset.toggle] = !state.toggles[b.dataset.toggle]; render(); });
    });
    var qTimer = null;
    $('q').addEventListener('input', function () {
      if ($('qClear')) $('qClear').hidden = !$('q').value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { state.q = $('q').value.trim(); render(); }, 150);
    });
    if ($('qClear')) $('qClear').addEventListener('click', function () {
      clearTimeout(qTimer);
      state.q = '';
      $('q').value = '';
      this.hidden = true;
      render();
      $('q').focus();
    });
    if ($('activeFilters')) $('activeFilters').addEventListener('click', onActiveFilterClick);
    if ($('fitMap')) $('fitMap').addEventListener('click', function () {
      if (popup) popup.remove();
      fitAll(true);
    });
    $('sort').addEventListener('change', function () {
      if ($('sort').value === 'distance' && !state.origin) { locate(false); return; }
      state.sort = $('sort').value; render();
    });
    $('homeChoice').addEventListener('click', function () {
      $('homeSelect').innerHTML = '<option value="">選ばない（市外の料金）</option>' + CITY_ORDER.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '<option value="tama-out">多摩地区の外</option>';
      $('homeSelect').value = state.home;
      $('dlgHome').showModal();
    });
    $('homeForm').addEventListener('submit', function (e) {
      if (!e.submitter || e.submitter.value !== 'apply') return;
      state.home = $('homeSelect').value; ME.setPref('home', state.home); render();
    });
    $('openFilters').addEventListener('click', openFilters);
    $('filtersForm').addEventListener('change', updateFilterPreview);
    $('filtersForm').addEventListener('submit', function (e) {
      if (e.submitter && e.submitter.value === 'apply') applyFilters();
    });
    $('clearFilters').addEventListener('click', function () {
      var form = $('filtersForm');
      form.querySelectorAll('input[name="city"]').forEach(function (i) { i.checked = false; });
      form.querySelectorAll('input[name="fee"]')[0].checked = true;
      form.querySelectorAll('input[name="courts"]')[0].checked = true;
      form.openOnly.checked = false;
      form.bookOnly.checked = false;
      form.acOnly.checked = false;
      form.excludePairs.checked = false;
      form.includeUnknown.checked = false;
      updateFilterPreview();
    });
    $('lineExternal').addEventListener('click', function () { this.href = R.externalUrl(location, location.hash); });
    $('copyShare').addEventListener('click', function () {
      var text = $('shareText').value;
      function failed() { $('shareStatus').textContent = 'コピーできませんでした。欄の文を選んでコピーしてください。'; $('shareText').focus(); $('shareText').select(); }
      if (!navigator.clipboard || !navigator.clipboard.writeText) { failed(); return; }
      try { Promise.resolve(navigator.clipboard.writeText(text)).then(function () { $('shareStatus').textContent = '文とリンクをコピーしました'; }, failed); } catch (error) { failed(); }
    });
    $('locate').addEventListener('click', function () { locate(false); });
    $('openMe').addEventListener('click', function () { lastFocus = $('openMe'); lastKey = null; go('me'); });
    document.querySelectorAll('#tabbar [data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { onTab(b.dataset.tab, b); });
    });

    if ($('logFacSelect')) $('logFacSelect').addEventListener('change', function () {
      var fm = $('logForm');
      fm.dataset.id = this.value;
      syncLogTime(this.value, fm.date.value, fm);
    });
    $('logForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.target;
      ME.addLog({ facilityId: form.dataset.id, date: form.date.value, start: form.start.value, end: form.end.value, memo: form.memo.value.trim() });
      $('dlgLog').close();
      toast('練習を記録しました');
      if (!$('detail').hidden) openDetail($('detail').dataset.id, $('detail').dataset.date, { refresh: true });
      if (!$('me').hidden) openMe();
      render();
    });
    $('reportForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.target, f = BY[form.dataset.id];
      var text = '【バドミントン施設マップ 情報の修正】\n施設: ' + f.name + '（' + cityOf(f) + '）\nID: ' + f.id +
        '\n直すところ: ' + form.item.value + '\n正しい内容: ' + form.body.value.trim() +
        (form.url.value ? '\n根拠のページ: ' + form.url.value.trim() : '') + '\n送った日: ' + now.date;
      $('reportText').value = text;
      $('reportOut').hidden = false;
      var mail = CFG.reportEmail;
      $('reportHint').innerHTML = mail
        ? '<a href="mailto:' + esc(mail) + '?subject=' + encodeURIComponent('情報の修正: ' + f.name) + '&body=' + encodeURIComponent(text) + '">メールで送る</a>（' + esc(mail) + '）か、文面をコピーして送ってください。'
        : '文面をコピーして、このページを教えてくれた人に送ってください。';
      $('reportSubmit').textContent = '文面をコピー';
      if (e.submitter && e.submitter.id === 'reportSubmit' && $('reportSubmit').dataset.ready) copyText(text, '文面をコピーしました');
      $('reportSubmit').dataset.ready = '1';
    });
    document.querySelectorAll('dialog [data-close]').forEach(function (b) {
      b.addEventListener('click', function () { b.closest('dialog').close(); });
    });
    $('dlgReport').addEventListener('close', function () { delete $('reportSubmit').dataset.ready; });
    window.addEventListener('hashchange', route);
    window.addEventListener('popstate', route);
    narrow.addEventListener('change', function () { applyPadding(); setInert(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]') && (!$('detail').hidden || !$('me').hidden || !$('guide').hidden)) closePage();
    });
    // 時刻が進んだら、今日・開催中・終了を直す
    function tick() {
      var n2 = S.tokyoNow();
      var dayChanged = n2.date !== now.date;
      now = n2;
      if (dayChanged && state.date < now.date) state.date = now.date;
      render();
      refreshDetail(dayChanged);
    }
    setInterval(tick, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  }

  // ---------- 開始 ----------
  function start() {
    $('brandSub').textContent = '多摩地区の公共の体育館 ' + FAC.length + '施設';
    // 今日の枠がもう終わっていれば、明日から見せる
    if (!countFor(now.date)) {
      var nx = nextDateWith(now.date);
      if (nx && S.diffDays(now.date, nx.date) <= 2) state.date = nx.date;
    }
    bind();
    initSheet();
    setSheet(narrow.matches ? 'full' : 'full');
    render();
    initMap();
    route();
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then(function (p) { if (p.state === 'granted') locate(true); }).catch(function () {});
    }
  }
  start();
})();
