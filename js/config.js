/* サイトの設定。公開するときにここだけ変える。 */
window.BM_CONFIG = {
  // 地図の見た目（OpenFreeMap。キー不要）
  mapStyle: 'https://tiles.openfreemap.org/styles/positron',
  // 地図の初期表示（多摩地区の中央あたり）
  center: [139.42, 35.68],
  zoom: 10.2,
  // 情報の修正の送り先。空のときは文面をコピーして渡す
  reportEmail: '',
  // 日付の帯に出す日数
  days: 14,
  // LINE 内ブラウザ向けの案内。端末での確認後に有効にする
  showLineBrowserHint: false,
  // 一覧の小さな写真。false は写真のある施設だけに出す。true にすると、写真の無い施設にも空中写真を出す
  thumbAerial: false
};
