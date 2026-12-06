/*
 * 個人開放の日程を、公式の原則（曜日・第何回の曜日・時間）と、予定表から入れた日別の変更から計算する。
 * ブラウザでは window.BMSchedule、Node では require で使える。
 */
(function (root) {
  'use strict';

  var DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_JA = { sun: '日', mon: '月', tue: '火', wed: '水', thu: '木', fri: '金', sat: '土' };
  var DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

  // 国民の祝日（内閣府の発表による 2026年・2027年）。この範囲の外の日は「祝日か不明」として扱う
  var HOLIDAY_RANGE = ['2026-01-01', '2027-12-31'];
  var HOLIDAYS = {
    '2026-01-01': '元日', '2026-01-12': '成人の日', '2026-02-11': '建国記念の日',
    '2026-02-23': '天皇誕生日', '2026-03-20': '春分の日', '2026-04-29': '昭和の日',
    '2026-05-03': '憲法記念日', '2026-05-04': 'みどりの日', '2026-05-05': 'こどもの日',
    '2026-05-06': '休日', '2026-07-20': '海の日', '2026-08-11': '山の日',
    '2026-09-21': '敬老の日', '2026-09-22': '休日', '2026-09-23': '秋分の日',
    '2026-10-12': 'スポーツの日', '2026-11-03': '文化の日', '2026-11-23': '勤労感謝の日',
    '2027-01-01': '元日', '2027-01-11': '成人の日', '2027-02-11': '建国記念の日',
    '2027-02-23': '天皇誕生日', '2027-03-21': '春分の日', '2027-03-22': '休日',
    '2027-04-29': '昭和の日', '2027-05-03': '憲法記念日', '2027-05-04': 'みどりの日',
    '2027-05-05': 'こどもの日', '2027-07-19': '海の日', '2027-08-11': '山の日',
    '2027-09-20': '敬老の日', '2027-09-23': '秋分の日', '2027-10-11': 'スポーツの日',
    '2027-11-03': '文化の日', '2027-11-23': '勤労感謝の日'
  };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function parts(s) { return { y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) }; }
  function toUTC(s) { var p = parts(s); return Date.UTC(p.y, p.m - 1, p.d); }
  function addDays(s, n) {
    var t = new Date(toUTC(s) + n * 86400000);
    return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function weekday(s) { return DAY_KEYS[new Date(toUTC(s)).getUTCDay()]; }
  // その月の何回目のその曜日か（1〜5）
  function nthOfMonth(s) { return Math.floor((parts(s).d - 1) / 7) + 1; }
  function holidayKnown(s) { return s >= HOLIDAY_RANGE[0] && s <= HOLIDAY_RANGE[1]; }
  function holidayName(s) { return HOLIDAYS[s] || null; }
  function isHoliday(s) { return !!HOLIDAYS[s]; }
  function diffDays(a, b) { return Math.round((toUTC(b) - toUTC(a)) / 86400000); }
  function monthOf(s) { return s.slice(0, 7); }

  function toMin(hhmm) {
    if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return null;
    var p = hhmm.split(':');
    return (+p[0]) * 60 + (+p[1]);
  }

  // 東京の今の日付と時刻（端末の時間帯に左右されない）
  function tokyoNow(date) {
    var f = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    var o = {};
    f.formatToParts(date || new Date()).forEach(function (p) { o[p.type] = p.value; });
    return { date: o.year + '-' + o.month + '-' + o.day, minutes: (+o.hour) * 60 + (+o.minute) };
  }

  // wk を渡すと、その曜日として見る（祝日を日曜の時間割で開く施設のため）
  function ruleMatches(rule, s, wk) {
    if (!rule || !rule.days || rule.days.indexOf(wk || weekday(s)) < 0) return false;
    if (rule.nth && rule.nth.length && rule.nth.indexOf(nthOfMonth(s)) < 0) return false;
    if (rule.validFrom && s < rule.validFrom) return false;
    if (rule.validThrough && s > rule.validThrough) return false;
    if (rule.months && rule.months.length && rule.months.indexOf(parts(s).m) < 0) return false;
    return true;
  }

  function inYearEnd(range, s) {
    var md = s.slice(5);
    if (range.from <= range.to) return md >= range.from && md <= range.to;
    return md >= range.from || md <= range.to; // 12-29 〜 01-03 のように年をまたぐ
  }

  // { from, to } の期間に入るか（どちらかが無ければその側は限りなし）
  function inRange(r, s) { return !!r && (!r.from || s >= r.from) && (!r.to || s <= r.to); }

  // その日に出ているお知らせ（工事・使用制限など、日程は変えないもの）
  function alertsOn(f, s) { return (f.alerts || []).filter(function (a) { return a && a.text && inRange(a, s); }); }

  // 休館か: { reason, sure }。sure が false は「休館の可能性（期間が未確認）」
  function closure(f, s) {
    var temp = f.closures || [];
    for (var c = 0; c < temp.length; c++) {
      // regular: 決まった休館日を日付で書いたもの（「祝日の翌日」など、曜日の決まりで書けない日）。臨時とは出さない
      if (temp[c] && inRange(temp[c], s)) return { reason: temp[c].note || '臨時休館', sure: true, temporary: !temp[c].regular };
    }
    if (f.yearEnd && f.yearEnd.from && f.yearEnd.to) {
      if (inYearEnd(f.yearEnd, s)) return { reason: '年末年始の休館', sure: true };
    } else if (f.yearEndNote && inYearEnd({ from: '12-28', to: '01-04' }, s)) {
      return { reason: '年末年始の休館の可能性（期間は施設に確認）', sure: false };
    }
    var rules = f.closedRules || [];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var shift = r.shiftIfHoliday === true;
      var openHol = r.openIfHoliday === true; // 「祝日は開館」で振替は無い
      if (ruleMatches(r, s) && !((shift || openHol) && isHoliday(s))) return { reason: '休館日', sure: true };
      if (shift && !isHoliday(s)) {
        var prev = addDays(s, -1);
        for (var k = 0; k < 4 && isHoliday(prev); k++) {
          if (ruleMatches(r, prev)) return { reason: '休館日（祝日の翌日に振替）', sure: true };
          prev = addDays(prev, -1);
        }
      }
    }
    return null;
  }

  function calendarFor(op, s) {
    var m = monthOf(s);
    var cals = op.calendars || [];
    for (var i = 0; i < cals.length; i++) if (cals[i] && cals[i].month === m) return cals[i];
    return null;
  }

  // 枠がその指定（枠の id か、区分に分ける前の枠の id）に当たるか
  function hits(target, sess) { return !!target && (target === sess.id || target === sess.group); }

  // 実施を確かめてほしいお知らせ（confirm: true）。room を書けば、その室を含む枠だけ
  function confirmAlert(f, s, room) {
    return (f.alerts || []).filter(function (a) {
      return a && a.confirm && a.text && inRange(a, s) && (!a.room || String(room || '').indexOf(a.room) >= 0);
    })[0] || null;
  }

  /*
   * ある日の個人開放。
   * 返す値: { sessions: [枠], cancelled: [枠], closed: {reason,sure}|null, ruleCount, holiday: 名前|null, holidayKnown }
   * 枠: { id, group, start, end, room, note, status: 'confirmed'|'rule', changed, anytime, lastEntry, fees, uncertain, holidayUnknown }
   * ruleCount は休館の日に、休館でなければ出ていた枠の数（「休館のため無し」と見せるため）
   * anytime は「時間内はいつでも入れる（大会・教室の時間を除く）」の枠。lastEntry はその日の受付の締切
   * （replace に lastEntry があればそれ。無くて終わりが変わった日は、終わりから同じだけ前にする。いつもより遅くはしない）
   * group は入替制の区分に分ける前の枠の id（中止・休止はどちらの id でも指せる）
   * uncertain は実施を確かめてほしい理由（資料の食い違い・工事の使用制限）。原則の枠の理由は、その月の予定表（coverage: full）があれば消す
   */
  function dayInfo(f, s) {
    var op = f.openPlay || {};
    var info = { sessions: [], cancelled: [], closed: null, ruleCount: 0, holiday: holidayName(s), holidayKnown: holidayKnown(s) };
    if (op.status !== 'yes') return info;
    var changes = (op.days || []).filter(function (d) { return d && d.date === s; });
    var extras = changes.filter(function (d) { return d.type === 'extra' && d.start; });
    var cal = calendarFor(op, s);
    info.closed = closure(f, s);
    // 「年末年始」とだけ書かれた休館の可能性より、その月の予定表で確かめた開放を先にする
    if (info.closed && info.closed.sure === false && extras.length && cal && (cal.coverage === 'full' || cal.coverage === 'partial')) {
      info.closed = null;
    }
    if (info.closed) {
      info.ruleCount = (op.sessions || []).filter(function (r) { return ruleMatches(r, s); }).length + extras.length;
      return info;
    }

    var confirmed = !!(cal && cal.coverage === 'full');
    var allOff = changes.filter(function (d) { return d.type === 'cancel' && !d.session; })[0] || null;
    var pauses = (op.pauses || []).filter(function (p) { return inRange(p, s); });
    var hol = isHoliday(s);
    var asDay = hol && op.holidayAs ? op.holidayAs : null; // 「祝日は日曜と同じ枠」

    // 中止・休止を当てて、残る枠を sessions へ、止まる枠を cancelled へ
    function place(base) {
      var cancel = changes.filter(function (d) { return d.type === 'cancel' && hits(d.session, base); })[0];
      var pause = pauses.filter(function (p) { return !p.session || hits(p.session, base); })[0];
      if (allOff || cancel || pause) {
        base.note = (cancel && cancel.note) || (pause && pause.note) || (allOff && allOff.note) || '';
        info.cancelled.push(base);
        return;
      }
      var al = confirmAlert(f, s, base.room);
      if (al && !base.uncertain) base.uncertain = al.text;
      info.sessions.push(base);
    }

    (op.sessions || []).forEach(function (r, idx) {
      var id = r.id || ('s' + (idx + 1));
      if (!ruleMatches(r, s, asDay)) return;
      if (hol && op.holidays === 'no') return;
      var base = {
        id: id, group: r.group || null, start: r.start, end: r.end, room: r.room || '', note: r.note || '',
        status: confirmed ? 'confirmed' : 'rule', changed: false, anytime: r.anytime === true,
        // その月の予定表で確かめた日は、原則の枠の「実施を確認」の理由は要らない（工事などのお知らせは残る）
        lastEntry: r.lastEntry || null, fees: r.fees || null, uncertain: confirmed ? null : (r.uncertain || null),
        holidayUnknown: (hol && op.holidays !== 'yes') || !holidayKnown(s)
      };
      var repl = changes.filter(function (d) { return d.type === 'replace' && hits(d.session, base); })[0];
      if (repl) {
        var oldEnd = base.end;
        base.start = repl.start || base.start;
        base.end = repl.end || base.end;
        base.room = repl.room || base.room;
        base.note = repl.note || base.note;
        if (repl.uncertain) base.uncertain = repl.uncertain;
        if (repl.lastEntry) base.lastEntry = repl.lastEntry;
        else if (base.lastEntry && base.end !== oldEnd) {
          // 終わりが変わった日は、受付の締切も終わりから同じだけ前にする。いつもより遅くはしない
          // （違う締切の日は、replace に lastEntry を書く）
          var le = toMin(base.end) - (toMin(oldEnd) - toMin(base.lastEntry));
          if (le >= 0 && le < toMin(base.lastEntry)) base.lastEntry = ('0' + Math.floor(le / 60)).slice(-2) + ':' + ('0' + le % 60).slice(-2);
        }
        base.status = 'confirmed';
        base.changed = true;
      }
      place(base);
    });

    // 原則の枠を持つ施設では、足した枠は「変更」。予定表だけの施設では、これが日程そのもの
    var hasRules = (op.sessions || []).length > 0;
    extras.forEach(function (d, k) {
      place({
        id: d.id || ('x' + k), group: d.group || null, start: d.start, end: d.end || '', room: d.room || '', note: d.note || '',
        status: 'confirmed', changed: hasRules, anytime: false, lastEntry: d.lastEntry || null, fees: d.fees || null,
        uncertain: d.uncertain || null, holidayUnknown: false
      });
    });
    info.sessions.sort(function (a, b) { return (toMin(a.start) || 0) - (toMin(b.start) || 0); });
    return info;
  }

  function sessionsOn(f, s) { return dayInfo(f, s).sessions; }

  // 受付の締切を過ぎたか（枠の終わりの前でも、新しく入れない）
  function entryClosed(sess, date, now) {
    if (!sess.lastEntry || date !== now.date) return false;
    var e = toMin(sess.lastEntry);
    return e !== null && now.minutes >= e;
  }

  // 今の時刻から見た枠の状態: past / live / soon / later
  // 受付の締切を過ぎた枠は past（これから行ける候補に入れない）。「時間内はいつでも」の枠に soon は無い
  function timing(sess, date, now) {
    if (date !== now.date) return date < now.date ? 'past' : 'later';
    var a = toMin(sess.start), z = toMin(sess.end);
    if (z !== null && now.minutes >= z) return 'past';
    if (entryClosed(sess, date, now)) return 'past';
    if (a !== null && now.minutes >= a) return 'live';
    if (!sess.anytime && a !== null && a - now.minutes <= 90) return 'soon';
    return 'later';
  }

  // 次の枠（終わっていないもの）を、horizon 日先まで探す
  function nextSessions(f, now, limit, horizon) {
    var res = [];
    limit = limit || 3;
    horizon = horizon || 42;
    for (var i = 0; i < horizon && res.length < limit; i++) {
      var s = addDays(now.date, i);
      var list = sessionsOn(f, s);
      for (var j = 0; j < list.length && res.length < limit; j++) {
        if (i === 0 && timing(list[j], s, now) === 'past') continue;
        res.push(Object.assign({ date: s }, list[j]));
      }
    }
    return res;
  }

  // 「毎週 土・日」「第3・第5 水」のような短い言い方
  function summarize(f) {
    var op = f.openPlay;
    if (!op || op.status !== 'yes') return '';
    if (!(op.sessions || []).length) return op.calendarOnly ? '日程は月ごとの予定表' : '';
    var weekly = {};
    var nths = [];
    op.sessions.forEach(function (r) {
      if (r.nth && r.nth.length) {
        nths.push('第' + r.nth.join('・') + ' ' + r.days.map(function (d) { return DAY_JA[d]; }).join('・'));
      } else {
        r.days.forEach(function (d) { weekly[d] = true; });
      }
    });
    var w = DAY_ORDER.filter(function (d) { return weekly[d]; }).map(function (d) { return DAY_JA[d]; });
    var outs = [];
    if (w.length) outs.push(w.length === 7 ? '毎日' : '毎週 ' + w.join('・'));
    nths.forEach(function (t) { outs.push(t); });
    var any = op.sessions.every(function (r) { return r.anytime === true; });
    return outs.join('、') + (any ? '（時間内はいつでも）' : '');
  }

  // 時間帯: 午前・午後・夜のどこかに枠が重なるか
  var BANDS = { am: [0, 720], pm: [720, 1020], night: [1020, 1440] };
  function inBand(sess, band) {
    if (!band || band === 'all') return true;
    var b = BANDS[band];
    var a = toMin(sess.start), z = toMin(sess.end);
    if (a === null) return false;
    if (z === null) z = a + 120;
    return a < b[1] && z > b[0];
  }

  // 予約の時期。決まりがはっきりした施設だけ、データに構造で持つ（booking.windows か予約システムの windows）。
  //   先着 firstCome: { monthsBefore: 3, day: 1, time: '8:30' } = 利用日の3か月前の月の1日 8:30 から
  //                   { daysBefore: 60, time: '9:00' }          = 利用日の60日前の 9:00 から
  //   抽選 lottery:   { monthsBefore: 4, from: 10, to: 19, result: 20 } = 利用月の4か月前の月の10日〜19日に申込み、20日に結果
  function addMonths(y, m, k) { var t = y * 12 + (m - 1) + k; return { y: Math.floor(t / 12), m: t % 12 + 1 }; }
  function lastDay(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  // 先着: 今（now.date・now.minutes）から見て、予約を受け付けている最後の日と、次に受付が始まる日
  function firstComeWindow(rule, now) {
    var t = rule.time ? toMin(rule.time) : 0;
    if (rule.daysBefore != null) {
      var started = now.minutes >= t;
      var until = addDays(now.date, rule.daysBefore - (started ? 0 : 1));
      return { until: until, nextOpen: started ? addDays(now.date, 1) : now.date, nextOpenTime: rule.time || null, nextFor: addDays(until, 1) };
    }
    var p = parts(now.date);
    // 今月の受付の始まりの日。31日始まりなどは、短い月では末日に寄せる（判定も表示もこの日で）
    var startDay = Math.min(rule.day, lastDay(p.y, p.m));
    var opened = p.d > startDay || (p.d === startDay && now.minutes >= t);
    var last = addMonths(p.y, p.m, rule.monthsBefore - (opened ? 0 : 1));
    var nx = addMonths(p.y, p.m, opened ? 1 : 0);
    var nf = addMonths(last.y, last.m, 1);
    return {
      until: ymd(last.y, last.m, lastDay(last.y, last.m)),
      nextOpen: ymd(nx.y, nx.m, Math.min(rule.day, lastDay(nx.y, nx.m))), nextOpenTime: rule.time || null,
      nextFor: ymd(nf.y, nf.m, 1)
    };
  }
  // 抽選: 受付中か、次の受付の期間と、その抽選で取る利用月
  function lotteryWindow(rule, now) {
    var p = parts(now.date), y = p.y, m = p.m, state;
    // 受付の初日と最終日は、短い月では末日に寄せる（無い日付を出さない）
    function span(yy, mm) { var ld = lastDay(yy, mm); return [Math.min(rule.from, ld), Math.min(rule.to, ld)]; }
    var sp = span(y, m);
    if (p.d < sp[0]) state = 'soon';
    else if (p.d <= sp[1]) state = 'open';
    else { var n = addMonths(y, m, 1); y = n.y; m = n.m; sp = span(y, m); state = 'soon'; }
    var use = addMonths(y, m, rule.monthsBefore);
    return {
      state: state, from: ymd(y, m, sp[0]), to: ymd(y, m, sp[1]),
      result: rule.result ? ymd(y, m, Math.min(rule.result, lastDay(y, m))) : null, useMonth: ymd(use.y, use.m, 1)
    };
  }

  var api = {
    firstComeWindow: firstComeWindow, lotteryWindow: lotteryWindow,
    DAY_KEYS: DAY_KEYS, DAY_JA: DAY_JA, DAY_ORDER: DAY_ORDER, HOLIDAYS: HOLIDAYS, HOLIDAY_RANGE: HOLIDAY_RANGE,
    addDays: addDays, weekday: weekday, nthOfMonth: nthOfMonth, diffDays: diffDays, parts: parts, monthOf: monthOf,
    isHoliday: isHoliday, holidayName: holidayName, holidayKnown: holidayKnown, toMin: toMin, tokyoNow: tokyoNow,
    closure: closure, dayInfo: dayInfo, sessionsOn: sessionsOn, nextSessions: nextSessions, timing: timing,
    summarize: summarize, inBand: inBand, calendarFor: calendarFor, inRange: inRange, alertsOn: alertsOn,
    entryClosed: entryClosed, confirmAlert: confirmAlert
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BMSchedule = api;
})(this);
