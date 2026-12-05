/*
 * バドミントン施設マップ（多摩）の画面。
 * データは js/data.js（tools/build_data.py が作る）、日程の計算は js/schedule.js、自分の記録は js/store.js。
 */
(function () {
  'use strict';

  var S = window.BMSchedule;
  var ME = window.BMStore;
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
  function feeText(f, long, x) {
    var list = adultFees(f, x);
    if (!list.length) return null;
    var mine = myFee(f, x);
    var local = list.filter(function (y) { return y.area === '市内'; })[0];
    var outer = list.filter(function (y) { return y.area === '市外'; })[0];
    var cond = f.openPlay && f.openPlay.localNote ? '・条件あり' : '';
    var t;
    if (local && outer && local.yen !== outer.yen) {
      // 市内・市外の両方の額を出す（在勤・在学や証明の有無は聞いていないので、片方に決めつけない）
      if (state.home && mine === outer) t = yen(outer.yen) + '（市外。市内' + yen(local.yen) + cond + '）';
      else t = yen(local.yen) + '（市内' + cond + '。市外' + yen(outer.yen) + '）';
    } else {
      t = yen(mine.yen);
    }
    var per = mine.per ? (long ? ' / ' : '・') + mine.per : '';
    return '大人' + t + per;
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
    var res = [];
    function tri(v) { return v === true ? true : v === false ? false : null; }
    if (state.toggles.walkIn) res.push(tri(f.openPlay ? f.openPlay.noReservation : null));
    if (state.toggles.parking) res.push(tri(f.parking ? f.parking.available : null));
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
    return '<span class="tag">原則の日程</span>';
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
    if (op.solo === 'no') out.push('<span class="tag">2人以上で利用</span>');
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
      var anyShown = false;
      live.forEach(function (i) {
        if (i.x.anytime && !anyShown) {
          anyShown = true;
          h += '<div class="group-label">時間内ならいつでも入れる施設（大会・教室の時間を除く）</div>';
        }
        h += sessionRow(i);
      });
      if (past.length) {
        h += '<div class="group-label">終わった枠</div>';
        past.forEach(function (i) { h += sessionRow(i); });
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

  function rowKey(i) { return i.f.id + '|' + i.date + '|' + i.x.id; }
  function sessionRow(i) {
    var f = i.f, x = i.x;
    var tags = [];
    var fee = feeText(f, false, x);
    if (fee) tags.push('<span class="tag">' + esc(fee) + '</span>');
    if (x.uncertain) tags.push('<span class="tag strong">実施を確認</span>');
    else tags.push(alertTag(f, i.date));
    if (x.lastEntry) tags.push('<span class="tag">受付 ' + esc(x.lastEntry) + 'まで</span>');
    tags.push(entryTags(f));
    if (x.room) tags.push('<span class="tag">' + esc(x.room) + '</span>');
    tags.push(statusTag(x));
    if (x.changed) tags.push('<span class="tag strong">変更あり</span>');
    if (x.holidayUnknown) tags.push('<span class="tag">祝日の開放は未確認</span>');
    var time = x.anytime
      ? '<span class="row-time any"><b>随時</b><span>' + esc(x.start) + '〜' + esc(x.end) + '</span></span>'
      : '<span class="row-time"><b>' + esc(x.start) + '</b><span>〜' + esc(x.end) + '</span></span>';
    var closedEntry = S.entryClosed(x, i.date, now) && S.toMin(x.end) > now.minutes;
    var badge = closedEntry ? '<span class="badge done">受付終了</span>' : x.anytime && i.t !== 'past' ? '' : timingBadge(i.t);
    return '<button type="button" class="row' + (i.t === 'past' ? ' past' : '') + (state.sel === f.id ? ' sel' : '') + '" data-id="' + esc(f.id) + '" data-key="' + esc(rowKey(i)) + '" data-open="' + esc(f.id) + '">' +
      time +
      '<span class="row-main"><h3>' + esc(nameOf(f)) + '</h3><p class="meta">' + metaLine(f) + '</p><span class="tags">' + tags.join('') + '</span></span>' +
      '<span class="row-state">' + badge + marks(f) + '</span></button>';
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
    if (op.status === 'no') return '<p class="next muted">バドミントンの個人開放なし' + (f.groupUse && f.groupUse.status === 'yes' ? '（団体で借りられる）' : '') + '</p>';
    if (op.status !== 'yes') return '<p class="next muted">個人開放は未確認</p>';
    var sum = S.summarize(f);
    var h = '<p class="next">個人開放 ' + esc(sum || '');
    if (next) h += ' · 次は <b>' + esc(shortDate(next.date)) + ' ' + esc(next.anytime ? '随時' : next.start) + '</b>';
    else if (op.calendarOnly) h += '';
    else h += ' · <span class="muted">6週間内の枠なし</span>';
    return h + '</p>';
  }

  function renderFacilities() {
    var res = facilityItems();
    $('listTitle').innerHTML = '施設 <b class="num">' + res.list.length + '</b>件';
    var h = '';
    if (!res.list.length) {
      h = '<div class="empty"><p>条件に合う施設はありません。</p><div class="btns">' +
        (anyFilter() ? '<button type="button" class="btn" data-clear>条件をすべて解除</button>' : '') + '</div></div>';
    }
    res.list.forEach(function (it) {
      var f = it.f;
      var tags = [];
      var fee = feeText(f);
      if (fee) tags.push('<span class="tag">' + esc(fee) + '</span>');
      if (f.courtsMax) tags.push('<span class="tag">最大' + f.courtsMax + '面</span>');
      if (f.parking && f.parking.available === true) tags.push('<span class="tag">駐車場あり</span>');
      tags.push(entryTags(f));
      h += '<button type="button" class="row fcard' + (state.sel === f.id ? ' sel' : '') + '" data-id="' + esc(f.id) + '" data-key="f|' + esc(f.id) + '" data-open="' + esc(f.id) + '">' +
        '<span class="row-main"><h3>' + esc(nameOf(f)) + '</h3><p class="meta">' + metaLine(f) + '</p>' +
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
      var dis = x[0] === 'distance' && !state.origin;
      return '<option value="' + x[0] + '"' + (dis ? ' disabled' : '') + '>' + x[1] + (dis ? '（現在地を使うと選べます）' : '') + '</option>';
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
      h += '<button type="button" class="day' + (n ? '' : ' zero') + (hol ? ' hol' : '') + '" role="option" data-date="' + d + '" aria-selected="' + (d === state.date) + '" aria-label="' + esc(longDate(d)) + (hol ? '（祝日）' : '') + ' ' + n + '件">' +
        '<span class="day-w">' + esc(w) + '</span><span class="day-d">' + S.parts(d).d + '</span><span class="day-n">' + (n ? n + '件' : '–') + '</span></button>';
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
    var n = activeFilterCount();
    $('filterCount').hidden = !n;
    $('filterCount').textContent = n;
    sortOptions();
    if (state.view === 'sessions') { renderStrip(); lastItems = renderSessions(); }
    else { lastItems = renderFacilities(); }
    renderFoot();
    updateMarkers();
    refreshPopup();
  }

  function renderFoot() {
    var cities = {};
    FAC.forEach(function (f) { if (f.operatorCity) cities[f.operatorCity] = 1; });
    var checked = META.checked ? jpDate(META.checked) : '';
    var html = '<span>掲載 ' + FAC.length + '施設（' + Object.keys(cities).length + '市町村）' + (checked ? ' · ' + esc(checked) + 'に公式ページで確認' : '') + '</span>' +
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
      el.addEventListener('click', function (ev) { ev.stopPropagation(); select(f.id, { fly: false, popup: true, scroll: true }); });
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
    if (narrow.matches) pad.bottom = state.sheet === 'peek' ? 190 : 20;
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
    return '<div class="pop"><h3>' + esc(nameOf(f)) + '</h3><p class="meta">' + metaLine(f) + '</p>' +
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
      if (opt.scroll && !narrow.matches) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    updateMarkers();
    var f = BY[id];
    if (!map || !f || f.lat == null) return;
    if (opt.fly) map.easeTo({ center: [f.lng, f.lat], zoom: Math.max(map.getZoom(), 12.5), duration: 500 });
    if (opt.popup) openPopup(f);
  }

  // 吹き出しは、開いている施設を覚えておき、一覧を描き直すたびに同じ枠・料金・受付の状態へ合わせる
  var popupId = null, popupShown = '';
  function openPopup(f) {
    if (popup) popup.remove();
    var html = popupHtml(f);
    var p = new maplibregl.Popup({ offset: 14, maxWidth: '300px', focusAfterOpen: false })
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
  function locate(quiet) {
    if (!navigator.geolocation) { if (!quiet) note('この端末では現在地を使えません。多摩地区の全体を表示しています。'); return; }
    $('locate').disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      $('locate').disabled = false;
      state.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $('locate').classList.add('on');
      state.sort = 'distance';
      if (map) {
        if (!youMarker) {
          var el = document.createElement('div');
          el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#14171a;border:3px solid #fff;box-shadow:0 0 0 2px rgba(20,23,26,.25)';
          el.setAttribute('aria-label', '現在地');
          youMarker = new maplibregl.Marker({ element: el }).setLngLat([state.origin.lng, state.origin.lat]).addTo(map);
        } else youMarker.setLngLat([state.origin.lng, state.origin.lat]);
        map.easeTo({ center: [state.origin.lng, state.origin.lat], zoom: 12, duration: 600 });
      }
      render();
      if (!quiet) toast('現在地から近い順に並べました（距離は直線）');
    }, function () {
      $('locate').disabled = false;
      if (!quiet) {
        note('現在地を使えませんでした。多摩地区の全体を表示しています。市町村や駅名で探せます。');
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

  function dl(rows) {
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
    var fee = show.fee ? feeText(f, false, x) : null;
    if (fee) tags.push('<span class="tag">' + esc(fee) + '</span>');
    if (x.uncertain) tags.push('<span class="tag strong">実施を確認</span>');
    if (x.lastEntry) tags.push('<span class="tag">受付 ' + esc(x.lastEntry) + 'まで</span>');
    tags.push(statusTag(x));
    if (x.changed) tags.push('<span class="tag strong">変更あり</span>');
    if (x.holidayUnknown) tags.push('<span class="tag">祝日の開放は未確認</span>');
    return '<li' + (t === 'past' ? ' class="past"' : '') + '><span class="s-time">' + esc(x.start + '〜' + x.end) + '</span>' +
      '<span class="s-main">' + (x.anytime ? '<b>時間内はいつでも</b>' : '') + (show.room && x.room ? '<span>' + esc(x.room) + '</span>' : '') +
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
  function dayBlockHtml(f, d) {
    var op = f.openPlay || {};
    var info = S.dayInfo(f, d);
    var h = '<h2 id="dDayHead" tabindex="-1">' + esc((rel(d) ? rel(d) + ' ' : '') + longDate(d)) +
      (info.holiday ? '<small>' + esc(info.holiday) + '</small>' : '') + '</h2>';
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
      if (sameRoom || sameFee) h += '<p class="day-sub">' + esc([sameRoom ? room0 : '', sameFee ? fee0 : ''].filter(Boolean).join('・')) + '</p>';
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
      var msg = '', cal = calendarLink(f, d);
      if (info.cancelled.length) msg = '';
      else if (op.calendarOnly && calState(f, d) !== 'full') {
        msg = esc('この日の個人開放は、' + monthJa(S.monthOf(d)) + 'の予定表で確かめてください。') +
          (cal ? ' <a href="' + esc(cal.url) + '" target="_blank" rel="noopener">予定表を開く</a>' : '');
      } else if (info.holiday && op.holidays === 'no') msg = '祝日のため、個人開放はありません。';
      else if (calState(f, d) === 'full') msg = 'この日は個人開放がありません（予定表で確認）。';
      else msg = '原則の日程では、この日の個人開放はありません。';
      if (msg) h += '<p class="day-msg">' + msg + '</p>';
      var nx = nextOpenDay(f, d);
      if (nx) h += '<div class="linkrow"><button type="button" class="btn" data-day="' + nx.date + '">次は ' + esc(dayLabel(nx.date) + ' ' + (nx.anytime ? '時間内はいつでも' : nx.start + '〜')) + '</button></div>';
    }
    return h;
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
        : l.list.every(function (x) { return x.status === 'confirmed'; }) ? '<span class="tag strong">予定表で確認</span>' : '<span class="tag">原則</span>';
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
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && S.addDays(s, 0) === s &&
      s >= now.date && S.diffDays(now.date, s) <= 365;
  }

  // 詳細を開く。opts.refresh は開いている詳細を描き直す（読んでいる位置を保つ）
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
    var cal = calendarLink(f, d);
    var cst = calState(f, d);
    var mJa = monthJa(S.monthOf(d));
    var src = safeUrl(op.source) || safeUrl(f.url);
    var h = '<div class="page-head"><button type="button" class="back" data-close-page>' + icon('back') + '一覧へ</button></div><div class="page-body">';
    h += '<h2 class="d-title">' + esc(nameOf(f)) + '</h2>';
    if (f.shortName && f.shortName !== f.name) h += '<p class="d-official">正式名 ' + esc(f.name) + '</p>';
    h += '<p class="d-sub">' + metaLine(f) + '</p>';

    // 自分の印
    var w = ME.isWant(f.id), v = ME.isWent(f.id);
    h += '<div class="d-actions">' +
      '<button type="button" class="act' + (w ? ' on' : '') + '" data-want="' + esc(f.id) + '" aria-pressed="' + w + '">' + icon(w ? 'star-on' : 'star') + '行きたい</button>' +
      '<button type="button" class="act' + (v ? ' on' : '') + '" data-went="' + esc(f.id) + '" aria-pressed="' + v + '">' + icon(v ? 'check-on' : 'check') + '行った</button>' +
      '<button type="button" class="act" data-log="' + esc(f.id) + '">' + icon('note') + '練習を記録</button>' +
      '<button type="button" class="act" data-share="' + esc(f.id) + '">' + icon('link') + 'リンク</button></div>';

    // 工事・使用制限などのお知らせ（今日から6週間に重なるもの）
    var horizon = S.addDays(now.date, 41);
    var alerts = (f.alerts || []).filter(function (a) { return a && a.text && (!a.to || a.to >= now.date) && (!a.from || a.from <= horizon); });
    if (alerts.length) {
      h += '<div class="alert" role="note"><b>お知らせ</b>' + alerts.map(function (a) { return '<p>' + esc(a.text) + '</p>'; }).join('') + '</div>';
    }

    // 選んだ日
    if (op.status === 'yes') h += '<section class="d-sec day-sec" id="dDay">' + dayBlockHtml(f, d) + '</section>';

    // 行く前の確認
    h += '<section class="d-sec"><h2>行く前の確認</h2>';
    if (op.status === 'yes') {
      var pre = [];
      var others = otherCalendars(f, d);
      var hasCals = (op.calendars || []).some(function (c) { return c && safeUrl(c.url); });
      var calHtml = cal ? '<a href="' + esc(cal.url) + '" target="_blank" rel="noopener">' + esc(cal.label || '個人開放の予定表') + '</a>'
        : src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener">公式ページ</a>' : '';
      if (!hasCals) calHtml += (calHtml ? '<br>' : '') + '<span class="muted">月ごとの予定表へのリンクは見つかっていません</span>';
      else calHtml += (calHtml ? '<br>' : '') + '<span class="muted">' + esc(mJa + (cst === 'full' ? 'の予定表の休みと変更は、日程に入れてあります'
        : cst === 'partial' ? 'の予定表は、一部だけ日程に入れてあります' : 'の予定表は、まだ日程に入れていません')) + '</span>';
      if (others.length) {
        calHtml += '<br><span class="muted">ほかの月 </span>' + others.map(function (c) {
          return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(monthJa(c.month) + 'の予定表' + (c.month < S.monthOf(d) ? '（参考）' : '')) + '</a>';
        }).join('、');
      }
      pre.push(['日程', calHtml || null]);
      pre.push(['参加のしかた', op.entry ? esc(op.entry) : null]);
      if (op.ticket) pre.push(['整理券・抽選', esc(op.ticket)]);
      if (op.eligibility) pre.push(['利用できる人', esc(op.eligibility)]);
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
      h += '<p class="lead">バドミントンの個人開放は、公式ページでは確認できませんでした。' + (g.status === 'yes' ? '団体でコートを借りることはできます。' : '') +
        (op.statusNote ? '<br><span class="muted">' + esc(op.statusNote) + '</span>' : '') + '</p>';
      if (f.publicNote) h += '<p class="notice">' + esc(f.publicNote) + '</p>';
    } else {
      h += '<p class="lead">バドミントンの個人開放があるかは、まだ確認できていません。' +
        (op.statusNote ? '<br><span class="muted">' + esc(op.statusNote) + '</span>' : '') + '</p>';
      if (f.publicNote) h += '<p class="notice">' + esc(f.publicNote) + '</p>';
      if (f.tel) h += dl([['電話', '<a href="tel:' + esc(f.tel.replace(/[^\d+]/g, '')) + '">' + esc(f.tel) + '</a>']]);
    }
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
          (cm.length ? cm.join('・') + 'の予定表は日程に入れてあります。ほかの月は予定表で確かめてください。' : 'この地図には、まだ日ごとの日程を入れていません。') +
          (cal ? ' <a href="' + esc(cal.url) + '" target="_blank" rel="noopener">予定表を開く</a>' : '') + '</p>';
      } else if (!openDays) {
        h += '<p class="lead muted">6週間先までに、原則の日程から出せる枠はありません。</p>';
      }
      if ((op.sessions || []).length) {
        h += '<table class="rules"><thead><tr><th>原則の曜日</th><th>時間</th><th>場所</th></tr></thead><tbody>' +
          op.sessions.map(function (r) {
            return '<tr><td>' + esc(daysLabel(r)) + (r.note ? '<br><span class="muted">' + esc(r.note) + '</span>' : '') + '</td><td class="t">' + esc((r.start || '') + '〜' + (r.end || '')) + '</td><td>' + esc(r.room || '') + '</td></tr>';
          }).join('') + '</tbody></table>';
      }
      var ex = [];
      if (op.holidays === 'no') ex.push('祝日は個人開放なし');
      else if (op.holidays === 'unknown') ex.push('祝日の開放は未確認');
      if (f.closed) ex.push('休館日: ' + f.closed);
      (op.rules || []).forEach(function (r) { ex.push(r); });
      if (op.capacity) ex.push('定員: ' + op.capacity);
      if (ex.length) h += '<p class="notice">' + ex.map(esc).join('<br>') + '</p>';
      h += '</section>';
    }

    // 団体で借りる
    h += '<section class="d-sec"><h2>団体で借りる</h2>';
    if (g.status === 'yes' || g.how || g.fee) {
      h += dl([
        ['借り方', g.how ? esc(g.how) : null],
        ['料金', g.fee ? esc(g.fee) : null],
        ['申込み', safeUrl(g.url) ? '<a href="' + esc(g.url) + '" target="_blank" rel="noopener">申込みの案内を開く</a>' : null]
      ]);
    } else if (g.status === 'no') {
      h += '<p class="lead">団体での貸し出しは確認できませんでした。</p>';
    } else {
      h += '<p class="lead unk">未確認</p>';
    }
    h += '</section>';

    // 施設
    var am = f.amenities || {};
    var amen = [];
    if (am.ac === true) amen.push('冷暖房');
    if (am.shower === true) amen.push('シャワー');
    if (am.lockers === true) amen.push('ロッカー');
    h += '<section class="d-sec"><h2>施設</h2>' + dl([
      ['コート', f.courtsMax ? '最大' + f.courtsMax + '面' + (f.courtsNote ? '<br><span class="muted">' + esc(f.courtsNote) + '</span>' : '') + '<br><span class="muted">その日に開放する面数とは限りません</span>' : (f.courtsNote ? esc(f.courtsNote) : null)],
      ['開館時間', f.hours ? esc(f.hours) : null],
      ['休館日', f.closed ? esc(f.closed) + (f.closures || []).filter(function (c) { return c && (!c.to || c.to >= now.date); }).map(function (c) {
        return '<br><span class="muted">臨時: ' + esc((c.from ? md(c.from) : '') + (c.to && c.to !== c.from ? '〜' + md(c.to) : '')) + ' ' + esc(c.note || '') + '</span>';
      }).join('') : null],
      ['駐車場', f.parking && f.parking.available != null ? (f.parking.available ? 'あり' : 'なし') + (f.parking.note ? '（' + esc(f.parking.note) + '）' : '') : null],
      ['設備', amen.length ? esc(amen.join('・')) : null]
    ]) + '</section>';

    // アクセス
    var gm = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((f.lat != null ? f.lat + ',' + f.lng : f.address || f.name));
    var gr = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent((f.lat != null ? f.lat + ',' + f.lng : f.address || f.name));
    var am2 = 'https://maps.apple.com/?q=' + encodeURIComponent(nameOf(f)) + (f.lat != null ? '&ll=' + f.lat + ',' + f.lng : '&address=' + encodeURIComponent(f.address || ''));
    h += '<section class="d-sec"><h2>アクセス</h2>' + dl([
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
    if (safeUrl(f.url)) h += '<p class="lead"><a href="' + esc(f.url) + '" target="_blank" rel="noopener">施設の公式ページ</a></p>';
    h += '<ul class="sources">' + srcs.map(function (s) {
      return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label || s.url) + '</a>' +
        (s.updated ? ' <span class="muted">ページの更新 ' + esc(s.updated) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
    var chk = (op.checked || f.checked);
    if (chk) {
      var age = S.diffDays(chk, now.date);
      h += '<p class="notice">' + esc(jpDate(chk)) + 'に公式ページの記載を確かめました（原則の日程・料金・参加のしかた）。' +
        (age > 60 ? '<br><b>確かめてから2か月以上たっています。</b>' : '') +
        (op.status === 'yes' ? ' ' + esc(mJa + 'の予定表は' + (cst === 'full' ? '読み込み済みです。' : cst === 'partial' ? '一部だけ読み込んでいます。' : 'まだ読み込んでいません。')) : '') + '</p>';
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

    page.innerHTML = h;
    if (moreWas != null) restoreMore(moreWas);
    page.hidden = false;
    page.dataset.id = f.id;
    page.dataset.date = d;
    setInert();
    page.scrollTop = keep != null ? keep : 0;
    var target = opts.focus ? page.querySelector(opts.focus) || (opts.refresh ? $('dDayHead') : null) : null;
    if (target) target.focus({ preventScroll: keep != null });
    else if (!opts.refresh || hadFocus) {
      var back = page.querySelector('[data-close-page]');
      if (back) back.focus({ preventScroll: true });
    }
    if (!opts.refresh) select(f.id, { fly: !narrow.matches, popup: false });
  }

  // 詳細の中で日を選ぶ。一覧の日付も合わせ、リンクの日付も替える
  function pickDay(day) {
    var page = $('detail');
    if (page.hidden || !okDate(day)) return;
    var id = page.dataset.id;
    state.date = day;
    render();
    var hash = 'f=' + encodeURIComponent(id) + '&d=' + day;
    history.replaceState(history.state, '', '#' + hash);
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
        history.replaceState(history.state, '', '#' + hash);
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
    var open = !$('detail').hidden || !$('me').hidden;
    $('top').inert = open;
    $('sheet').inert = open;
    $('mapwrap').inert = open && narrow.matches;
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

  // ---------- 自分の記録 ----------
  function openMe() {
    var m = ME.get();
    var want = Object.keys(m.want).filter(function (id) { return BY[id]; });
    var went = Object.keys(m.went).filter(function (id) { return BY[id]; });
    var logs = m.logs.slice().sort(function (a, b) { return cmp(b.date, a.date); });
    var month = now.date.slice(0, 7);
    var thisMonth = logs.filter(function (l) { return (l.date || '').slice(0, 7) === month; }).length;
    var h = '<div class="page-head"><button type="button" class="back" data-close-page>' + icon('back') + '一覧へ</button></div><div class="page-body">';
    h += '<h2 class="d-title">自分の記録</h2><p class="d-sub">この端末のブラウザにだけ保存しています。ほかの人には見えません。</p>';
    if (!ME.persistent()) h += '<p class="notice">このブラウザでは保存ができません。閉じると記録は消えます。</p>';
    h += '<div class="stat"><div><b>' + went.length + '</b><span>行った施設 / ' + FAC.length + '</span></div><div><b>' + logs.length + '</b><span>練習の記録</span></div><div><b>' + thisMonth + '</b><span>今月の練習</span></div></div>';
    function flist(ids) {
      if (!ids.length) return '<p class="lead muted">まだありません。</p>';
      return '<ul class="flist">' + ids.map(function (id) {
        var f = BY[id], nx = S.nextSessions(f, now, 1)[0];
        return '<li><button type="button" data-open="' + esc(id) + '"><b>' + esc(nameOf(f)) + '</b><span>' + esc(cityOf(f)) +
          (nx ? ' · 次の個人開放 ' + esc(shortDate(nx.date) + ' ' + nx.start) : '') + '</span></button></li>';
      }).join('') + '</ul>';
    }
    h += '<section class="d-sec"><h2>行きたい<small>' + want.length + '</small></h2>' + flist(want) + '</section>';
    h += '<section class="d-sec"><h2>行った<small>' + went.length + '</small></h2>' + flist(went) + '</section>';
    h += '<section class="d-sec"><h2>練習の記録<small>' + logs.length + '</small></h2>';
    if (logs.length) {
      h += '<ul class="logs">' + logs.map(function (l) {
        var f = BY[l.facilityId];
        return '<li><span><b>' + esc(shortDate(l.date)) + '</b> ' + esc(f ? nameOf(f) : '（掲載外の施設）') + ' <span class="muted">' + esc((l.start || '') + (l.end ? '〜' + l.end : '')) + '</span></span>' +
          '<button type="button" class="del" data-del-log="' + esc(l.id) + '">消す</button>' +
          (l.memo ? '<span class="l-memo">' + esc(l.memo) + '</span>' : '') + '</li>';
      }).join('') + '</ul>';
    } else {
      h += '<p class="lead muted">施設の詳細の「練習を記録」から残せます。</p>';
    }
    h += '</section>';
    h += '<section class="d-sec"><h2>控え</h2><p class="lead">機種を変えるときや、ブラウザのデータを消す前に、控えのファイルを保存してください。</p>' +
      '<div class="linkrow"><button type="button" class="btn" id="exportMe">控えを保存</button>' +
      '<label class="btn">控えから戻す<input type="file" id="importMe" accept="application/json,.json" hidden></label></div></section>';
    h += '</div>';
    var page = $('me');
    if (!lastFocus) lastFocus = document.activeElement;
    page.innerHTML = h;
    page.hidden = false;
    page.scrollTop = 0;
    setInert();
    $('exportMe').onclick = exportMe;
    $('importMe').onchange = importMe;
    var back = page.querySelector('[data-close-page]');
    if (back) back.focus({ preventScroll: true });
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
      toast('控えから戻しました');
      openMe();
      render();
    }).catch(function () { toast('このファイルは読み込めませんでした'); });
  }

  // ---------- 対話の箱 ----------
  function openLog(id) {
    var f = BY[id];
    var form = $('logForm');
    form.reset();
    form.dataset.id = id;
    $('logFacility').textContent = nameOf(f);
    form.date.value = state.date <= now.date ? state.date : now.date;
    var s = S.sessionsOn(f, form.date.value)[0];
    if (s) { form.start.value = s.start; form.end.value = s.end; }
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
      return '<label><input type="checkbox" name="city" value="' + esc(c) + '"' + (state.cities[c] ? ' checked' : '') + '><span>' + esc(c) + ' ' + cities[c] + '</span></label>';
    }).join('');
    var fees = [[null, '指定なし'], [200, '200円まで'], [300, '300円まで'], [500, '500円まで']];
    $('feeRadios').innerHTML = fees.map(function (x) {
      return '<label><input type="radio" name="fee" value="' + (x[0] == null ? '' : x[0]) + '"' + (state.maxFee === x[0] ? ' checked' : '') + '><span>' + x[1] + '</span></label>';
    }).join('') + '<p class="hint" style="flex-basis:100%">市内・市外で料金が違う施設は、住んでいる市町村を選ぶとその料金で比べます。選ばないときは市外の料金です。</p>' +
      '<label class="field" style="flex-basis:100%">住んでいる市町村<select name="home"><option value="">選ばない</option>' +
      CITY_ORDER.map(function (c) { return '<option' + (state.home === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '<option value="tama-out"' + (state.home === 'tama-out' ? ' selected' : '') + '>多摩地区の外</option></select></label>';
    var courts = [[null, '指定なし'], [4, '4面以上'], [6, '6面以上'], [8, '8面以上']];
    $('courtRadios').innerHTML = courts.map(function (x) {
      return '<label><input type="radio" name="courts" value="' + (x[0] == null ? '' : x[0]) + '"' + (state.minCourts === x[0] ? ' checked' : '') + '><span>' + x[1] + '</span></label>';
    }).join('') + '<p class="hint" style="flex-basis:100%">施設の最大の面数です。個人開放の日に全部の面を使えるとは限りません。</p>';
    var form = $('filtersForm');
    form.openOnly.checked = state.openOnly;
    if (!form.includeUnknown) {
      var lab = document.createElement('label');
      lab.className = 'check';
      lab.innerHTML = '<input type="checkbox" name="includeUnknown"> 情報が未確認の施設も含める';
      form.openOnly.closest('fieldset').appendChild(lab);
    }
    form.includeUnknown.checked = state.includeUnknown;
    $('dlgFilters').showModal();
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
    state.includeUnknown = form.includeUnknown.checked;
    state.home = form.home.value;
    ME.setPref('home', state.home);
    render();
    if (citySelected().length) fitAll(true);
  }
  function clearAll() {
    state.q = ''; $('q').value = '';
    state.band = null;
    state.toggles = { walkIn: false, nearStation: false, parking: false };
    state.cities = {}; state.maxFee = null; state.minCourts = null; state.openOnly = false; state.includeUnknown = false;
    render();
  }

  function openAbout() {
    var cities = {};
    FAC.forEach(function (f) { if (f.operatorCity) cities[f.operatorCity] = 1; });
    var n = Object.keys(cities).length;
    $('aboutBody').innerHTML =
      '<p>多摩地区の公共の体育館で、バドミントンができる日時・料金・場所を、市町村の公式ページから集めて並べています。</p>' +
      '<h3>載せている施設</h3><p>' + FAC.length + '施設（' + n + '市町村）。市町村の主な体育館で、多摩地区のすべての体育館ではありません。学校の体育館の開放は載せていません。個人開放が無い施設や、個人開放を公式ページで確かめられなかった施設も、場所が分かるように載せています。</p>' +
      '<h3>日程の見方</h3><ul><li><b>原則の日程</b>: 公式ページの「毎週金曜 16:30〜21:30」のような決まりから出した日時です。大会・教室で休みになる日があります。</li>' +
      '<li><b>予定表で確認</b>: その月の予定表を読んで、休みや変更を入れ終えた日時です。</li>' +
      '<li><b>随時</b>: 決まった時間内なら、いつ入ってもよい施設です。大会・教室などの時間は使えません。</li>' +
      '<li><b>件数</b>: 個人開放の枠の数です。入れ替え制の施設は、区分ごとに1件と数えます。</li>' +
      '<li><b>実施を確認</b>: 工事や案内の食い違いで、開放があるか分からない枠です。行く前に施設に確かめてください。</li>' +
      '<li><b>受付 ○時まで</b>: 入場や券の発売の締め切りです。過ぎると「受付終了」と出ます。</li>' +
      '<li>どの日程も、当日の入場や空きは保証しません。行く前に施設の予定表を確かめてください。</li>' +
      '<li>祝日と年末年始は、施設ごとの決まりに合わせて外しています。決まりが分からない日は「未確認」と出します。</li></ul>' +
      '<h3>料金</h3><p>大人の個人開放の料金を出しています。時間帯で違う施設は、枠ごとの料金です。市内・市外で違う施設は、絞り込みで住んでいる市町村を選ぶと、その料金で比べます。市内料金にほかの市の人も入る施設や、カードなどが要る施設は「条件あり」と出します。</p>' +
      '<h3>距離</h3><p>現在地からの直線距離です。道のりや時間ではありません。</p>' +
      '<h3>自分の記録</h3><p>行きたい・行った・練習の記録は、この端末のブラウザにだけ保存します。送信はしません。</p>' +
      '<h3>情報の確認日</h3><p>' + (META.checked ? esc(jpDate(META.checked)) : '—') + '。誤りを見つけたら、施設の詳細の「情報の修正を送る」から知らせてください。</p>' +
      '<h3>地図</h3><p>地図は OpenFreeMap（© OpenMapTiles、© OpenStreetMap contributors）、位置は国土地理院の住所検索で求めています。</p>';
    $('dlgAbout').showModal();
  }

  // ---------- 電話のシート ----------
  function setSheet(mode) {
    state.sheet = mode;
    $('sheet').classList.toggle('full', mode === 'full');
    $('toList').hidden = mode === 'full';
    $('toMap').hidden = mode !== 'full';
    applyPadding();
    if (map && mode === 'peek') setTimeout(function () { map.resize(); }, 300);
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
      var url = location.href.split('#')[0] + '#f=' + encodeURIComponent(t.dataset.share) + '&d=' + (dd || state.date);
      copyText(url, 'リンクをコピーしました');
    }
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
  var routed = null;
  function go(hash, replace) {
    if (replace) history.replaceState(history.state, '', '#' + hash);
    else history.pushState({ bm: 1, key: lastKey || null }, '', '#' + hash);
    route();
  }
  function closePage() {
    if (history.state && history.state.bm) { history.back(); return; }
    history.replaceState(null, '', location.pathname + location.search);
    route();
  }

  function route() {
    var h = location.hash.replace(/^#/, '');
    if (h === routed) return;
    routed = h;
    if (h === 'me') { closeDetail(); openMe(); return; }
    closeMe();
    var p = new URLSearchParams(h);
    var d = p.get('d');
    if (okDate(d) && state.date !== d) { state.date = d; state.view = 'sessions'; render(); }
    var id = p.get('f');
    if (id && BY[id] && d !== null && !okDate(d)) {
      // 過ぎた日・あり得ない日のリンクは日付を外す（一覧で選んでいる日で開く）
      d = null;
      routed = 'f=' + encodeURIComponent(id);
      history.replaceState(history.state, '', '#' + routed);
    }
    if (id && BY[id]) {
      if (!lastKey && history.state && history.state.key) lastKey = history.state.key;
      openDetail(id, d);
    } else closeDetail();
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
    $('me').addEventListener('click', onPageClick);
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
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { state.q = $('q').value.trim(); render(); }, 150);
    });
    $('sort').addEventListener('change', function () { state.sort = $('sort').value; render(); });
    $('openFilters').addEventListener('click', openFilters);
    $('filtersForm').addEventListener('submit', function (e) {
      if (e.submitter && e.submitter.value === 'apply') applyFilters();
    });
    $('clearFilters').addEventListener('click', function () {
      var form = $('filtersForm');
      form.querySelectorAll('input[name="city"]').forEach(function (i) { i.checked = false; });
      form.querySelectorAll('input[name="fee"]')[0].checked = true;
      form.querySelectorAll('input[name="courts"]')[0].checked = true;
      form.openOnly.checked = false;
      form.includeUnknown.checked = false;
    });
    $('locate').addEventListener('click', function () { locate(false); });
    $('openMe').addEventListener('click', function () { lastFocus = $('openMe'); lastKey = null; go('me'); });

    $('logForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.target;
      ME.addLog({ facilityId: form.dataset.id, date: form.date.value, start: form.start.value, end: form.end.value, memo: form.memo.value.trim() });
      $('dlgLog').close();
      toast('練習を記録しました');
      if (!$('detail').hidden) openDetail($('detail').dataset.id, $('detail').dataset.date, { refresh: true });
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
      if (e.key === 'Escape' && !document.querySelector('dialog[open]') && (!$('detail').hidden || !$('me').hidden)) closePage();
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
