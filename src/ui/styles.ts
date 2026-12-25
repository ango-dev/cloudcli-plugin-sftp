/** The tab's stylesheet. Colours, radius and motion are CloudCLI's own variables, so it follows the theme. */

const CSS = `
.sx-root {
  --sx-bg:hsl(var(--background, 48 33.3% 97.1%)); --sx-fg:hsl(var(--foreground, 60 2.6% 7.6%));
  --sx-card:hsl(var(--card, 0 0% 100%)); --sx-primary:hsl(var(--primary, 15 58.5% 41.6%));
  --sx-primary-fg:hsl(var(--primary-foreground, 0 0% 100%)); --sx-soft:hsl(var(--primary, 15 58.5% 41.6%) / .1);
  --sx-muted:hsl(var(--muted-foreground, 45 4% 38.8%)); --sx-accent:hsl(var(--accent, 38.8 34.7% 90.4%));
  --sx-border:hsl(var(--border, 30 21.9% 87.5%)); --sx-input:hsl(var(--input, 33.3 20.9% 83.1%));
  --sx-ring:hsl(var(--ring, 15.1 55.6% 52.4%)); --sx-danger:hsl(var(--destructive, 4.1 59.1% 44.1%));
  --sx-link:hsl(var(--link, 218.4 61.3% 43.5%)); --sx-green:hsl(95 45% 28%);
  --sx-radius:var(--radius, .75rem); --sx-ease:var(--motion-ease, cubic-bezier(.32, .72, 0, 1));
  --sx-row:36px; --sx-tap:32px;
  position:relative; display:flex; flex-direction:column; height:100%; min-height:0; overflow:hidden;
  background:var(--sx-bg); color:var(--sx-fg); font-size:13px; line-height:1.45;
  font-family:Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.dark .sx-root { --sx-green:hsl(90 40% 62%); }
@media (pointer:coarse) { .sx-root { --sx-row:46px; --sx-tap:40px; } }
.sx-root *, .sx-root *::before { box-sizing:border-box; }
.sx-root [hidden] { display:none !important; }
.sx-root h2, .sx-root h3, .sx-root p { margin:0; font-weight:inherit; font-size:inherit; }
.sx-root button { font:inherit; color:inherit; background:none; border:0; padding:0; cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent; }
.sx-root button:disabled { opacity:.5; cursor:default; }
.sx-root svg { width:17px; height:17px; flex:none; display:block; }
.sx-root :focus-visible { outline:2px solid var(--sx-ring); outline-offset:-1px; }

.sx-icon { display:flex; align-items:center; justify-content:center; width:var(--sx-tap); height:var(--sx-tap); flex:none; border-radius:calc(var(--sx-radius) - 4px); color:var(--sx-muted) !important; }
.sx-icon[aria-pressed="true"] { background:var(--sx-accent) !important; color:var(--sx-fg) !important; }
.sx-button { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:var(--sx-tap); padding:0 12px !important; border:1px solid var(--sx-border) !important; border-radius:calc(var(--sx-radius) - 4px); background:var(--sx-card) !important; white-space:nowrap; font-weight:500 !important; }
.sx-button.sx-primary { background:var(--sx-primary) !important; border-color:transparent !important; color:var(--sx-primary-fg); }
.sx-button.sx-danger { color:var(--sx-danger); }
@media (hover:hover) {
  .sx-icon:hover, .sx-button:hover, .sx-crumb:hover { background:var(--sx-accent) !important; color:var(--sx-fg) !important; }
  .sx-button.sx-primary:hover { background:var(--sx-primary) !important; color:var(--sx-primary-fg) !important; filter:brightness(1.07); }
  .sx-row:hover:not(.sx-on), .sx-server:hover { background:hsl(var(--accent, 38.8 34.7% 90.4%) / .55); }
}

.sx-top { display:flex; align-items:center; gap:8px; padding:6px 10px; min-height:44px; border-bottom:1px solid var(--sx-border); }
.sx-where { display:flex; align-items:center; gap:7px; min-width:0; flex:1; font-weight:500; }
.sx-where svg { color:var(--sx-muted); }
.sx-where span:last-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sx-narrow .sx-wide-only { display:none; }
.sx-narrow .sx-wide-only ~ .sx-primary { margin-left:auto; }
.sx-dot { width:7px; height:7px; border-radius:50%; background:#4f9d3a; flex:none; }
.sx-lost .sx-dot { background:var(--sx-danger); }
.sx-switch { display:none; padding:2px; gap:2px; border-radius:var(--sx-radius); background:var(--sx-accent); }
.sx-switch button { padding:0 12px; min-height:calc(var(--sx-tap) - 6px); border-radius:calc(var(--sx-radius) - 4px); color:var(--sx-muted); }
.sx-switch button[aria-pressed="true"] { background:var(--sx-card); color:var(--sx-fg); font-weight:500; }
.sx-narrow .sx-switch { display:flex; }
.sx-notice { display:flex; align-items:center; gap:10px; padding:8px 12px; border-bottom:1px solid var(--sx-border); background:var(--sx-soft); }
.sx-notice p { flex:1; }

.sx-panes { display:grid; grid-template-columns:1fr 1fr; flex:1; min-height:0; }
.sx-pane { position:relative; display:flex; flex-direction:column; min-width:0; min-height:0; }
.sx-panes.sx-single { grid-template-columns:1fr; }
.sx-single .sx-pane { display:flex !important; }
.sx-pane + .sx-pane { border-left:1px solid var(--sx-border); }
.sx-narrow .sx-panes { grid-template-columns:1fr; }
.sx-narrow .sx-pane { border-left:0 !important; }
.sx-narrow .sx-panes[data-side="project"] .sx-pane:nth-child(2), .sx-narrow .sx-panes[data-side="server"] .sx-pane:nth-child(1) { display:none; }
.sx-pane.sx-dropping::after { content:"Drop to upload here"; position:absolute; inset:6px; display:flex; align-items:center; justify-content:center; border:2px dashed var(--sx-primary); border-radius:var(--sx-radius); background:hsl(var(--background, 48 33.3% 97.1%) / .9); font-weight:500; pointer-events:none; }
.sx-pane-head { display:flex; align-items:center; gap:6px; padding:6px 6px 0 14px; }
.sx-pane-head h3 { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; }
.sx-tools { display:flex; }
.sx-crumbs { display:flex; align-items:center; overflow-x:auto; scrollbar-width:none; padding:2px 8px 6px; border-bottom:1px solid var(--sx-border); color:var(--sx-muted); overscroll-behavior-x:contain; min-height:34px; flex:none; }
.sx-crumbs::-webkit-scrollbar { display:none; }
.sx-crumb { padding:3px 6px !important; border-radius:6px; white-space:nowrap; flex:none; }
.sx-crumb[aria-current] { color:var(--sx-fg) !important; font-weight:500 !important; }
.sx-list { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:4px 6px 10px; }
.sx-list.sx-loading { opacity:.5; pointer-events:none; }
.sx-row { display:flex; align-items:center; height:var(--sx-row); border-radius:calc(var(--sx-radius) - 4px); content-visibility:auto; contain-intrinsic-size:auto var(--sx-row); }
.sx-row.sx-on { background:var(--sx-soft); }
.sx-check { display:flex; align-items:center; justify-content:center; width:34px; height:100%; flex:none; }
.sx-check span { display:flex; align-items:center; justify-content:center; width:17px; height:17px; border:1.5px solid var(--sx-input); border-radius:5px; color:transparent; }
.sx-check svg { width:12px !important; height:12px !important; stroke-width:3; }
.sx-check[aria-checked="true"] span { background:var(--sx-primary); border-color:var(--sx-primary); color:var(--sx-primary-fg); }
.sx-name { display:flex; align-items:center; gap:9px; flex:1; min-width:0; height:100%; padding-right:10px !important; text-align:left; }
.sx-kind { color:var(--sx-muted); }
.sx-kind.sx-folder { color:var(--sx-primary); }
.sx-label { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sx-size, .sx-date { color:var(--sx-muted); font-size:12px; font-variant-numeric:tabular-nums; text-align:right; white-space:nowrap; flex:none; }
.sx-date { width:112px; }
.sx-tight .sx-date { display:none; }
.sx-more { width:100%; margin-top:6px; }
.sx-empty { padding:36px 20px; text-align:center; color:var(--sx-muted); }
.sx-empty .sx-actions { justify-content:center; }
.sx-selection { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:8px; border-top:1px solid var(--sx-border); background:var(--sx-card); }
.sx-count { flex:1; min-width:76px; color:var(--sx-muted); }

.sx-transfers { border-top:1px solid var(--sx-border); max-height:34%; overflow-y:auto; overscroll-behavior:contain; flex:none; background:var(--sx-card); }
.sx-transfers header { display:flex; align-items:center; justify-content:space-between; padding:4px 6px 0 14px; font-weight:600; min-height:var(--sx-tap); }
.sx-transfers header button { padding:4px 8px; font-weight:400; color:var(--sx-muted); }
.sx-transfer { padding:6px 14px 8px; }
.sx-transfer-line { display:flex; align-items:center; gap:8px; }
.sx-transfer-line svg { color:var(--sx-muted); }
.sx-transfer-title { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sx-transfer-state { color:var(--sx-muted); font-size:12px; font-variant-numeric:tabular-nums; }
.sx-transfer.sx-bad .sx-transfer-state { color:var(--sx-danger); }
.sx-bar { height:3px; margin:4px 8px 0 25px; border-radius:2px; background:var(--sx-accent); overflow:hidden; }
.sx-bar div { height:100%; background:var(--sx-primary); transform-origin:left; transition:transform .5s linear; }
.sx-transfer ul { margin:4px 8px 0 25px; padding:0; list-style:none; font-size:12px; color:var(--sx-muted); overflow-wrap:anywhere; }

.sx-servers { flex:1; overflow-y:auto; padding:22px 16px 40px; }
.sx-servers > div { max-width:620px; margin:0 auto; }
.sx-servers-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:22px 0 12px; }
.sx-servers-head h2 { font-size:17px; font-weight:600; }
.sx-group { margin:22px 0 8px !important; color:var(--sx-muted); font-size:12px !important; }
.sx-server { display:flex; align-items:center; margin-bottom:8px; padding-right:6px; border:1px solid var(--sx-border); border-radius:var(--sx-radius); background:var(--sx-card); }
.sx-server-open { display:flex; align-items:center; gap:12px; flex:1; min-width:0; padding:11px 14px !important; text-align:left; }
.sx-server-open > svg { color:var(--sx-primary); }
.sx-server-open div { min-width:0; }
.sx-server-open strong { display:block; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sx-server-open small { display:block; color:var(--sx-muted); font-size:12px; overflow:hidden; text-overflow:ellipsis; }

.sx-edit { position:absolute; inset:0; z-index:5; display:flex; flex-direction:column; background:var(--sx-bg); }
.sx-edit-state { color:var(--sx-muted); font-size:12px; white-space:nowrap; }
.sx-edit-body { flex:1; min-height:0; }
.sx-edit .cm-editor { height:100%; background:var(--sx-bg); color:var(--sx-fg); outline:none; }
.sx-edit .cm-content:focus-visible { outline:none; }
.sx-edit .cm-scroller { font:13px/1.55 "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace; overscroll-behavior:contain; }
/* Below 16px iOS zooms the page to whatever is being typed in. */
@media (pointer:coarse) { .sx-edit .cm-scroller, .sx-edit .cm-textfield { font-size:16px !important; } }
.sx-edit .cm-content { caret-color:var(--sx-fg); padding:10px 0 40vh; }
.sx-edit .cm-gutters { background:var(--sx-bg); color:var(--sx-muted); border:0; }
.sx-edit .cm-activeLine { background:hsl(var(--accent, 38.8 34.7% 90.4%) / .4); }
.sx-edit .cm-cursor { border-left-color:var(--sx-fg); }
.sx-edit .cm-selectionBackground, .sx-edit .cm-focused .cm-selectionBackground { background:hsl(var(--primary, 15 58.5% 41.6%) / .2) !important; }
.sx-edit .cm-panels { background:var(--sx-card); color:var(--sx-fg); border-color:var(--sx-border); }
.sx-edit .cm-textfield { background:var(--sx-bg); border:1px solid var(--sx-input); border-radius:6px; }
.sx-edit .cm-button { background:var(--sx-card) !important; border:1px solid var(--sx-border) !important; border-radius:6px; padding:2px 8px !important; }

.sx-overlay { position:absolute; inset:0; z-index:10; display:flex; overflow-y:auto; padding:16px; background:hsl(0 0% 0% / .42); animation:sx-in 160ms var(--sx-ease); }
.sx-dialog { display:flex; flex-direction:column; gap:12px; width:100%; max-width:430px; margin:auto; padding:18px; border:1px solid var(--sx-border); border-radius:calc(var(--sx-radius) + 4px); background:var(--sx-card); box-shadow:0 12px 28px -6px hsl(var(--shadow-color, 30 6% 15%) / .25); }
.sx-dialog:focus { outline:none; }
.sx-dialog h2 { font-size:15px; font-weight:600; overflow-wrap:anywhere; }
.sx-dialog p { color:var(--sx-muted); overflow-wrap:anywhere; }
.sx-dialog code { display:block; padding:8px 10px; border-radius:calc(var(--sx-radius) - 4px); background:var(--sx-accent); color:var(--sx-fg); font:12px/1.5 "Geist Mono", ui-monospace, monospace; overflow-wrap:anywhere; user-select:text; white-space:pre-line; }
.sx-field { display:flex; flex-direction:column; gap:4px; }
.sx-field > span { font-weight:500; }
.sx-field small { color:var(--sx-muted); }
.sx-field input { width:100%; height:38px; padding:0 10px; border:1px solid var(--sx-input); border-radius:calc(var(--sx-radius) - 4px); background:var(--sx-bg); color:var(--sx-fg); font:inherit; font-size:16px; }
@media (pointer:fine) { .sx-field input { font-size:13px; height:34px; } }
.sx-error { color:var(--sx-danger) !important; }
.sx-actions { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px; margin-top:4px; }
.sx-toast { position:absolute; left:50%; bottom:18px; z-index:20; transform:translateX(-50%); max-width:calc(100% - 32px); padding:9px 14px; border-radius:var(--sx-radius); background:var(--sx-fg); color:var(--sx-bg); animation:sx-in 160ms var(--sx-ease); }
@keyframes sx-in { from { opacity:0; } }
@media (prefers-reduced-motion:reduce) { .sx-overlay, .sx-toast { animation:none; } .sx-bar div { transition:none; } }
`;

export function injectStyles(): void {
  let style = document.getElementById('sx-css');
  if (!style) {
    style = document.createElement('style');
    style.id = 'sx-css';
    document.head.append(style);
  }
  style.textContent = CSS;
}
