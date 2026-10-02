// 分野の絵（64×64）。線は --ink、塗りは a＝朱、b＝水色、y＝黄、w＝白 の4つだけを使う
const P = {
  kyushoku: `<rect class="w" x="6" y="40" width="52" height="14" rx="4"/><path class="a" d="M14 30h24a12 12 0 0 1-24 0z"/><path class="b" d="M40 34h14a7 7 0 0 1-14 0z"/><path class="n" d="M20 22c0-3 3-3 3-6M29 22c0-3 3-3 3-6"/><path class="n" d="M44 12l8 16M49 11l5 16"/>`,
  seiso: `<path class="n" d="M40 8L26 34"/><path class="y" d="M18 34h18l4 20H12z"/><path class="n" d="M20 42v12M27 42v12M34 42v12"/><path class="b" d="M44 36h14l-2 18H46z"/><path class="n" d="M44 36c0-8 14-8 14 0"/>`,
  system: `<rect class="w" x="12" y="14" width="40" height="28" rx="3"/><rect class="b" x="17" y="19" width="30" height="18" rx="1"/><path class="a" d="M6 46h52l-3 6H9z"/><path class="n" d="M24 28l5 4 10-9"/>`,
  keibi: `<path class="b" d="M32 8l20 7v14c0 14-9 22-20 27-11-5-20-13-20-27V15z"/><path class="w" d="M32 16l12 4v9c0 9-5 14-12 18z"/><path class="n" d="M23 31l7 7 12-13"/>`,
  gomi: `<path class="b" d="M16 22h32l-3 34H19z"/><rect class="a" x="12" y="15" width="40" height="7" rx="2"/><path class="n" d="M26 15v-5h12v5"/><path class="n" d="M32 30l5 8h-10zM27 44h10M24 40l3 4-3 4M40 40l-3 4 3 4"/>`,
  insatsu: `<rect class="w" x="18" y="8" width="28" height="16" rx="2"/><rect class="b" x="8" y="22" width="48" height="22" rx="4"/><rect class="w" x="18" y="36" width="28" height="20" rx="2"/><path class="n" d="M24 44h16M24 50h10"/><circle class="a" cx="48" cy="29" r="2.5"/>`,
  kenko: `<path class="a" d="M32 54C14 42 8 32 8 23a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 9-6 19-24 31z"/><path class="w" d="M28 22h8v7h7v8h-7v7h-8v-7h-7v-8h7z"/>`,
  kosodate: `<rect class="a" x="8" y="34" width="20" height="20" rx="3"/><rect class="b" x="30" y="34" width="20" height="20" rx="3"/><path class="y" d="M19 12h20v20H19z"/><path class="n" d="M14 44h8M18 40v8M36 40l8 8M44 40l-8 8M25 22h8"/><circle class="w" cx="52" cy="20" r="7"/>`,
  fukushi: `<path class="a" d="M32 30c-7-5-10-9-10-13a5.500 5.500 0 0 1 10-3 5.500 5.500 0 0 1 10 3c0 4-3 8-10 13z"/><path class="b" d="M6 40h10l10 4h10a4 4 0 0 1 0 8H24"/><path class="b" d="M36 46l14-6a4 4 0 0 1 4 7L36 58H18l-8-4"/><rect class="w" x="4" y="38" width="8" height="18" rx="2"/>`,
  gakko: `<path class="w" d="M10 28h44v28H10z"/><path class="a" d="M24 14h16l4 14H20z"/><path class="n" d="M32 6v8M32 6h8v4h-8"/><circle class="y" cx="32" cy="24" r="4.500"/><rect class="b" x="27" y="42" width="10" height="14"/><path class="n" d="M15 34h7v7h-7zM42 34h7v7h-7zM15 46h7v6h-7zM42 46h7v6h-7z"/>`,
  machi: `<path class="b" d="M22 8h20l14 48H8z"/><path class="n w2" d="M32 12v8M32 28v8M32 44v8"/><path class="a" d="M46 50l5-16 5 16z"/><rect class="a" x="42" y="50" width="18" height="5" rx="1"/>`,
  midori: `<path class="b" d="M32 6c12 0 20 8 20 18s-8 16-20 16-20-6-20-16S20 6 32 6z"/><path class="n" d="M32 22v34M32 34l8-8M32 30l-7-7"/><path class="y" d="M14 56h36"/><circle class="a" cx="46" cy="16" r="3"/><circle class="a" cx="20" cy="26" r="3"/>`,
  bosai: `<path class="y" d="M10 40a22 22 0 0 1 44 0z"/><rect class="a" x="6" y="40" width="52" height="7" rx="3"/><path class="n" d="M32 18v22M22 22l4 18M42 22l-4 18"/><path class="w" d="M27 26h10v8H27z"/><path class="n" d="M32 28v4M30 30h4"/>`,
  shisetsu: `<path class="w" d="M10 12h28v44H10z"/><path class="n" d="M16 20h6v6h-6zM26 20h6v6h-6zM16 32h6v6h-6zM26 32h6v6h-6z"/><rect class="b" x="19" y="44" width="10" height="12"/><path class="a" d="M52 22a8 8 0 0 0-10 9L32 52a3.500 3.500 0 0 0 6 4l9-21a8 8 0 0 0 9-10l-5 4-4-2z"/>`,
  chiiki: `<path class="n" d="M6 14c14 8 38 8 52 0"/><path class="a" d="M12 17l8 3-5 9z"/><path class="y" d="M27 21h9l-4 10z"/><path class="b" d="M44 20l8-3-2 12z"/><path class="w" d="M20 56V40a12 12 0 0 1 24 0v16z"/><path class="n" d="M28 56V44h8v12M14 56h36"/>`,
  chosa: `<rect class="w" x="8" y="10" width="36" height="44" rx="3"/><path class="b" d="M14 44h6V32h-6zM23 44h6V24h-6zM32 44h6V36h-6z"/><circle class="y" cx="44" cy="40" r="10"/><path class="n w2" d="M51 47l8 8"/><path class="n" d="M14 18h20"/>`,
  jimu: `<rect class="w" x="14" y="12" width="32" height="44" rx="3"/><rect class="a" x="22" y="7" width="16" height="9" rx="2"/><path class="n" d="M20 26h20M20 34h20M20 42h12"/><path class="y" d="M50 22l6 6-16 16-7 1 1-7z"/>`,
  kaimono: `<path class="n w2" d="M6 12h8l6 28h28l6-20H18"/><path class="b" d="M19 22h33l-5 16H22z"/><circle class="a" cx="24" cy="50" r="4.500"/><circle class="a" cx="44" cy="50" r="4.500"/><path class="y" d="M28 8h14v12H28z"/>`,
  koji: `<path class="y" d="M12 34a20 20 0 0 1 40 0z"/><rect class="a" x="8" y="34" width="48" height="7" rx="3"/><path class="n" d="M32 14v20M24 17l3 17M40 17l-3 17"/><path class="b" d="M14 56l6-15h24l6 15z"/><path class="n w2" d="M26 48h12"/>`,
  other: `<rect class="w" x="10" y="16" width="44" height="34" rx="4"/><path class="n" d="M10 26h44"/><circle class="a" cx="22" cy="38" r="3.500"/><circle class="b" cx="32" cy="38" r="3.500"/><circle class="y" cx="42" cy="38" r="3.500"/>`,
};
export const icon = (id, cls = '') => `<svg class="pict ${cls}" viewBox="0 0 64 64" aria-hidden="true">${P[id] || P.other}</svg>`;
// 小さな記号（24×24、線だけ）
const S = {
  search: `<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>`,
  arrow: `<path d="M5 12h14M13 6l6 6-6 6"/>`,
  ext: `<path d="M14 5h5v5M19 5l-8 8M11 6H6v12h12v-5"/>`,
  doc: `<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/>`,
  down: `<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>`,
};
export const sym = (id, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${S[id]}</svg>`;
