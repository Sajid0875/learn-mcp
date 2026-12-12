// Widget styles. Colors come from the host's style variables when it
// provides them (useHostStyles), with light/dark fallbacks that follow the
// operating system, so the same widget looks at home in Claude and ChatGPT.
export const WIDGET_CSS = `
:root {
  color-scheme: light dark;
  --bg: var(--color-background-primary, #ffffff);
  --fg: var(--color-text-primary, #1a1a1a);
  --muted: var(--color-text-secondary, #5a5a5a);
  --border: var(--color-border-primary, #d8d8d8);
  --accent: var(--color-text-info, #0b5cad);
  --accent-bg: var(--color-background-info, #e8f1fa);
  --danger: var(--color-text-danger, #b3261e);
  --success: var(--color-text-success, #146c2e);
  --radius: var(--border-radius-md, 8px);
  font-family: var(--font-sans, system-ui, -apple-system, "Segoe UI", sans-serif);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: var(--color-background-primary, #1c1c1e);
    --fg: var(--color-text-primary, #f2f2f2);
    --muted: var(--color-text-secondary, #b8b8b8);
    --border: var(--color-border-primary, #444446);
    --accent: var(--color-text-info, #7ab8f5);
    --accent-bg: var(--color-background-info, #173a5c);
    --danger: var(--color-text-danger, #f2b8b5);
    --success: var(--color-text-success, #a6d8b0);
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font-size: 14px; line-height: 1.45; }
main { padding: 12px; max-width: 720px; }
h1 { font-size: 16px; margin: 0 0 4px; }
.sub { color: var(--muted); margin: 0 0 10px; }
.error { color: var(--danger); }
.ok { color: var(--success); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
thead th { color: var(--muted); font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
button {
  font: inherit; cursor: pointer; border: 1px solid var(--border);
  border-radius: var(--radius); background: var(--bg); color: var(--fg);
  padding: 6px 12px; margin-top: 10px;
}
button[type="submit"] { background: var(--accent); border-color: var(--accent); color: var(--bg); font-weight: 600; }
button:disabled { opacity: 0.55; cursor: default; }
button.quiet { border: none; color: var(--accent); padding: 4px 6px; }
button.chip { margin: 0 6px 10px 0; border-radius: 999px; }
button.chip.on { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); font-weight: 600; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.row { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; }
.grow { flex: 1 1 200px; }
label { display: block; margin: 0 0 10px; font-weight: 600; }
label select, label input {
  display: block; width: 100%; margin-top: 4px; font: inherit; font-weight: 400;
  padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius);
  background: var(--bg); color: var(--fg);
}
fieldset { border: 1px solid var(--border); border-radius: var(--radius); margin: 0 0 10px; padding: 10px; }
legend { font-weight: 600; padding: 0 4px; }
.bars { list-style: none; margin: 0; padding: 0; }
.bars li { display: flex; align-items: center; gap: 10px; padding: 3px 0; }
.bar-label { flex: 0 1 160px; overflow-wrap: anywhere; }
.bar-track { flex: 1; height: 14px; background: var(--accent-bg); border-radius: 4px; overflow: hidden; }
.bar { display: block; height: 100%; background: var(--accent); }
.bar-value { flex: 0 0 auto; font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: no-preference) {
  .bar { transition: width 200ms ease-out; }
}
`;
