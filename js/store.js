/*
 * 自分の印（行きたい・行った）と練習の記録。この端末のブラウザにだけ保存する。
 */
(function (root) {
  'use strict';

  var KEY = 'bdmp.me.v1';
  var mem = null;

  function empty() { return { want: {}, went: {}, logs: [], prefs: {} }; }

  function load() {
    if (mem) return mem;
    try {
      var raw = root.localStorage.getItem(KEY);
      mem = raw ? JSON.parse(raw) : empty();
    } catch (e) {
      mem = empty();
    }
    mem.want = mem.want || {};
    mem.went = mem.went || {};
    mem.logs = Array.isArray(mem.logs) ? mem.logs : [];
    mem.prefs = mem.prefs || {};
    return mem;
  }

  function save() {
    try {
      root.localStorage.setItem(KEY, JSON.stringify(mem));
      return true;
    } catch (e) {
      return false;
    }
  }

  function uid() {
    return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  var api = {
    get: function () { return load(); },
    isWant: function (id) { return !!load().want[id]; },
    isWent: function (id) { return !!load().went[id]; },
    toggleWant: function (id) {
      var m = load();
      if (m.want[id]) delete m.want[id]; else m.want[id] = new Date().toISOString();
      save();
      return !!m.want[id];
    },
    toggleWent: function (id) {
      var m = load();
      if (m.went[id]) delete m.went[id]; else m.went[id] = new Date().toISOString();
      save();
      return !!m.went[id];
    },
    addLog: function (log) {
      var m = load();
      var item = {
        id: uid(), facilityId: log.facilityId, date: log.date,
        start: log.start || '', end: log.end || '', memo: log.memo || '',
        savedAt: new Date().toISOString()
      };
      m.logs.push(item);
      if (!m.went[log.facilityId]) m.went[log.facilityId] = item.savedAt;
      save();
      return item;
    },
    removeLog: function (id) {
      var m = load();
      m.logs = m.logs.filter(function (l) { return l.id !== id; });
      save();
    },
    logsFor: function (facilityId) {
      return load().logs.filter(function (l) { return l.facilityId === facilityId; })
        .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    },
    setPref: function (k, v) { load().prefs[k] = v; save(); },
    getPref: function (k) { return load().prefs[k]; },
    exportJSON: function () { return JSON.stringify(load(), null, 2); },
    importJSON: function (text) {
      var d = JSON.parse(text);
      if (!d || typeof d !== 'object') throw new Error('形式が違います');
      var m = load();
      Object.keys(d.want || {}).forEach(function (k) { m.want[k] = d.want[k]; });
      Object.keys(d.went || {}).forEach(function (k) { m.went[k] = d.went[k]; });
      // 今の端末で選んだ設定は残し、まだ無い設定だけ控えから戻す。
      Object.keys(d.prefs || {}).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(m.prefs, k) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') m.prefs[k] = d.prefs[k];
      });
      var have = {};
      m.logs.forEach(function (l) { have[l.id] = true; });
      (d.logs || []).forEach(function (l) { if (l && l.id && !have[l.id] && l.facilityId && l.date) m.logs.push(l); });
      save();
      return m;
    },
    persistent: function () {
      try { root.localStorage.setItem(KEY + '.t', '1'); root.localStorage.removeItem(KEY + '.t'); return true; }
      catch (e) { return false; }
    }
  };

  root.BMStore = api;
})(this);
