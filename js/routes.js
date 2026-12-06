/* 画面のリンクを読み取る。日付は今日から365日先まで。 */
(function (root) {
  'use strict';
  function validDate(value, today) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var ms = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return false;
    var days = (ms - Date.parse(today + 'T00:00:00Z')) / 86400000;
    return days >= 0 && days <= 365;
  }
  function parse(value, options) {
    var h = String(value || '');
    var hashAt = h.indexOf('#');
    if (hashAt >= 0) h = h.slice(hashAt + 1);
    else if (/^[a-z]+:\/\//i.test(h) || h.charAt(0) === '?') h = '';
    if (h === 'me') return { kind: 'me' };
    var p = new URLSearchParams(h), g = p.get('g');
    var own = function (obj, id) { return Object.prototype.hasOwnProperty.call(obj || {}, id); };
    if (g !== null && (g === '' || own(options.systems, g))) return { kind: 'guide', id: g };
    var d = p.get('d'), date = validDate(d, options.today) ? d : null, id = p.get('f');
    if (id && own(options.facilities, id)) {
      return { kind: 'facility', id: id, date: date,
        canonicalHash: d !== null && date === null ? 'f=' + encodeURIComponent(id) : null };
    }
    return { kind: 'list', date: date };
  }
  function externalUrl(location, hash) {
    return location.origin + location.pathname + '?openExternalBrowser=1' + (hash ? '#' + hash.replace(/^#/, '') : '');
  }
  var api = { validDate: validDate, parse: parse, externalUrl: externalUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BMRoutes = api;
})(this);
