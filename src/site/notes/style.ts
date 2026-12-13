/** Website notes: the shadow root's CSS. Phone first (360 px), no site CSS reaches it. */
export const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.layer { position: absolute; top: 0; left: 0; width: 0; height: 0; }
.marker, .page-markers, .badge, .outline, .spacer { position: absolute; top: 0; left: 0; }
.spacer { width: 1px; pointer-events: none; visibility: hidden; }
.marker { min-width: 28px; height: 28px; padding: 0 6px; border-radius: 14px; border: 2px solid #fff;
  background: #e8590c; color: #fff; font: 700 14px/24px system-ui, sans-serif; cursor: pointer;
  box-shadow: 0 1px 4px rgba(0,0,0,.35); }
.page-markers .marker { position: static; margin-right: 6px; }
.page-markers { display: flex; }
.marker.muted, .num.muted { background: #868e96; }
.marker[data-not-found] { background: #1c7ed6; }
.outline { display: none; pointer-events: none; border: 3px dashed #e8590c; border-radius: 6px; }
.badge { display: flex; gap: 4px; align-items: center; padding: 4px 6px; border-radius: 16px;
  background: rgba(255,255,255,.95); box-shadow: 0 1px 4px rgba(0,0,0,.3); font-size: 13px; color: #212529; }
.badge-label { font-weight: 700; padding: 0 4px; }
.pill { position: fixed; right: calc(16px + env(safe-area-inset-right, 0px)); bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  display: inline-flex; gap: 8px; align-items: center; min-height: 48px; padding: 0 18px; border: 0; border-radius: 24px;
  background: #e8590c; color: #fff; font: 700 16px/1 system-ui, sans-serif; box-shadow: 0 2px 10px rgba(0,0,0,.3); cursor: pointer; }
.pill[hidden] { display: none; }
.count { display: inline-block; min-width: 22px; padding: 3px 6px; border-radius: 11px; background: #fff; color: #e8590c; font-size: 13px; text-align: center; }
.sheet { position: fixed; left: 0; right: 0; bottom: 0; margin: 0 auto; width: 100%; max-width: 520px; max-height: 80dvh;
  display: flex; flex-direction: column; background: #fff; color: #212529; border-radius: 16px 16px 0 0;
  box-shadow: 0 -2px 16px rgba(0,0,0,.25); padding-bottom: env(safe-area-inset-bottom, 0px); font-size: 16px; line-height: 1.4; }
.sheet[data-sheet="closed"] { visibility: hidden; transform: translateY(110%); }
.content { overflow-y: auto; padding: 14px 16px 4px; }
.slot { overflow: hidden; flex: none; padding: 0 16px; }
.slot iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; }
.footer { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; padding: 10px 16px 14px; }
h2 { margin: 0 0 8px; font-size: 17px; }
p { margin: 0 0 8px; }
.hint { color: #495057; font-size: 14px; }
.lead { font-size: 16px; color: #212529; }
.btn { min-height: 44px; padding: 0 14px; border-radius: 10px; border: 1px solid #ced4da; background: #fff; color: #212529;
  font: 600 15px/1 system-ui, sans-serif; cursor: pointer; }
.btn.primary { background: #e8590c; border-color: #e8590c; color: #fff; }
.btn[disabled] { opacity: .45; cursor: default; }
.btn.link { border: 0; background: none; color: #1864ab; text-decoration: underline; padding: 0 6px; }
.btn.small { min-height: 36px; font-size: 14px; }
.chip { min-height: 32px; padding: 0 10px; border-radius: 16px; border: 1px solid #adb5bd; background: #fff; color: #212529;
  font: 600 13px/1 system-ui, sans-serif; cursor: pointer; }
.chip[aria-pressed="true"] { background: #212529; border-color: #212529; color: #fff; }
.chips { display: flex; gap: 6px; margin: 8px 0; }
button:focus-visible, textarea:focus-visible { outline: 3px solid #1c7ed6; outline-offset: 2px; }
.card-head { display: flex; gap: 8px; align-items: center; }
.num { flex: none; display: inline-block; min-width: 26px; height: 26px; border-radius: 13px; background: #e8590c; color: #fff;
  font: 700 13px/26px system-ui, sans-serif; text-align: center; }
.quote { margin: 4px 0 8px; padding-left: 8px; border-left: 3px solid #dee2e6; color: #495057; font-size: 14px;
  overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.label { display: block; font-size: 14px; font-weight: 600; margin-bottom: 4px; }
textarea { width: 100%; min-height: 88px; padding: 10px; border: 1px solid #ced4da; border-radius: 10px; font-size: 16px; color: #212529; resize: vertical; }
.save { display: block; min-height: 18px; margin-top: 4px; color: #2b8a3e; font-size: 13px; }
.tiles { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.tile { width: 96px; display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.tile img { width: 96px; height: 72px; object-fit: cover; border-radius: 6px; }
.skeleton, .placeholder { display: flex; align-items: center; justify-content: center; width: 96px; height: 72px; padding: 4px;
  border-radius: 6px; background: #f1f3f5; color: #495057; font-size: 11px; text-align: center; overflow: hidden; word-break: break-all; }
.status { margin: 0 0 10px; padding: 10px 12px; border-radius: 10px; background: #fff4e6; border: 1px solid #ffd8a8; }
.status.ok { background: #ebfbee; border-color: #b2f2bb; }
.status strong { display: block; margin-bottom: 4px; }
.undo { display: flex; align-items: center; justify-content: space-between; margin: 0 0 10px; padding: 6px 10px; border-radius: 10px; background: #f1f3f5; font-size: 14px; }
.rows { list-style: none; margin: 0 0 10px; padding: 0; }
.row { display: flex; gap: 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid #f1f3f5; }
.row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.row-label { font-size: 13px; color: #495057; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-body { font-size: 15px; overflow-wrap: anywhere; }
.row-actions { display: flex; flex-direction: column; }
.tag { align-self: flex-start; margin-top: 2px; padding: 1px 6px; border-radius: 6px; background: #e7f5ff; color: #1864ab; font-size: 12px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`
