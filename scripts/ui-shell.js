// ─── iChess Coach v4 – Isolated Shadow DOM UI Shell ─────────────────────────
// Provides a single Shadow DOM root so extension styles never leak into
// Chess.com, Lichess, or World Chess, and host styles never break iChess UI.
// Design system: dark charcoal/slate (default) + warm ivory/stone light mode,
// muted burnished gold accent, emerald/amber/crimson status tones, hairline
// borders, crisp tabular numerals, smooth micro-transitions.

(() => {
  "use strict";

  const HOST_ID = "ichess-shadow-host";

  const COACH_NAMES = {
    999: "None",
    0: "David",
    12: "Mae",
    24: "Dante",
    36: "Nadia",
    48: "Levy",
    49: "Magnus",
    50: "Hikaru",
    51: "Anna",
    52: "Canty",
    53: "Anand",
    54: "Tania",
    55: "Danny",
    56: "Botez",
    57: "Ben",
    58: "Sloane",
    59: "Ruben",
  };

  const COACH_PFP_MAP = {
    999: null,
    0: "coachdavid.png",
    12: null,
    24: null,
    36: null,
    48: "coachlevy.png",
    49: "coachmagnus.png",
    50: "coachhikaru.png",
    51: "coachanna.png",
    52: "coachcanty.png",
    53: "coachvishy.png",
    54: "coachtania.png",
    55: "coachdanny.png",
    56: "coachbotezsisters.png",
    57: "coachben.png",
    58: "coachsloane.png",
    59: "coachruben.png",
  };

  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483640;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    .ic-root {
      --ic-bg-backdrop: rgba(10, 12, 16, 0.62);
      --ic-surface: #14161a;
      --ic-surface-2: #1b1e24;
      --ic-surface-3: #232730;
      --ic-border: rgba(255, 255, 255, 0.08);
      --ic-border-strong: rgba(255, 255, 255, 0.14);
      --ic-text: #f3f4f6;
      --ic-text-secondary: #a1a8b5;
      --ic-text-muted: #6e7685;
      --ic-accent: #c9a25e;
      --ic-accent-soft: rgba(201, 162, 94, 0.14);
      --ic-accent-border: rgba(201, 162, 94, 0.42);
      --ic-accent-ink: #14161a;
      --ic-emerald: #34a875;
      --ic-amber: #d49a3a;
      --ic-crimson: #d05858;
      --ic-shadow-lg: 0 24px 64px rgba(0, 0, 0, 0.56), 0 0 0 1px rgba(255, 255, 255, 0.06);
      --ic-shadow-md: 0 12px 32px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(255, 255, 255, 0.06);
      --ic-glass: blur(16px);
      --ic-ease: cubic-bezier(0.22, 1, 0.36, 1);
      color: var(--ic-text);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
    }

    .ic-root.ic-light {
      --ic-bg-backdrop: rgba(24, 22, 18, 0.36);
      --ic-surface: #f7f5f0;
      --ic-surface-2: #ffffff;
      --ic-surface-3: #eeebe3;
      --ic-border: rgba(28, 25, 20, 0.09);
      --ic-border-strong: rgba(28, 25, 20, 0.16);
      --ic-text: #1c1a17;
      --ic-text-secondary: #5c574f;
      --ic-text-muted: #8a8377;
      --ic-accent: #9c7634;
      --ic-accent-soft: rgba(156, 118, 52, 0.12);
      --ic-accent-border: rgba(156, 118, 52, 0.4);
      --ic-accent-ink: #ffffff;
      --ic-emerald: #1f8a5b;
      --ic-amber: #b47b1e;
      --ic-crimson: #b83c3c;
      --ic-shadow-lg: 0 24px 56px rgba(24, 20, 14, 0.18), 0 0 0 1px rgba(24, 20, 14, 0.06);
      --ic-shadow-md: 0 10px 28px rgba(24, 20, 14, 0.14), 0 0 0 1px rgba(24, 20, 14, 0.06);
    }

    @keyframes icFadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes icFadeOut { from { opacity: 1; } to { opacity: 0; } }
    @keyframes icSlideUp { from { opacity: 0; transform: translateY(12px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes icSlideDown { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: translateY(0); } }

    /* ── Coach Menu Modal ───────────────────────────────────────────────── */
    .ic-overlay {
      pointer-events: auto;
      position: fixed;
      inset: 0;
      z-index: 2147483645;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: var(--ic-bg-backdrop);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      animation: icFadeIn 0.18s var(--ic-ease);
    }
    .ic-overlay.ic-closing {
      animation: icFadeOut 0.14s ease forwards;
    }

    .ic-panel {
      width: min(380px, calc(100vw - 32px));
      max-height: min(86vh, 720px);
      display: flex;
      flex-direction: column;
      background: var(--ic-surface);
      border: 1px solid var(--ic-border-strong);
      border-radius: 14px;
      box-shadow: var(--ic-shadow-lg);
      overflow: hidden;
      animation: icSlideUp 0.2s var(--ic-ease);
    }

    .ic-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 18px 14px;
      border-bottom: 1px solid var(--ic-border);
      background: var(--ic-surface);
      flex-shrink: 0;
    }

    .ic-brand {
      display: flex;
      flex-direction: column;
      gap: 2px;
      text-align: center;
      flex: 1;
    }
    .ic-title {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--ic-text);
    }
    .ic-subtitle {
      font-size: 11px;
      font-weight: 500;
      color: var(--ic-text-muted);
      font-variant-numeric: tabular-nums;
    }
    .ic-subtitle strong {
      color: var(--ic-accent);
      font-weight: 600;
    }

    .ic-icon-btn {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: 1px solid var(--ic-border);
      background: var(--ic-surface-2);
      color: var(--ic-text-secondary);
      font-size: 14px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.16s var(--ic-ease), color 0.16s var(--ic-ease), border-color 0.16s var(--ic-ease);
      flex-shrink: 0;
    }
    .ic-icon-btn:hover {
      background: var(--ic-surface-3);
      border-color: var(--ic-border-strong);
      color: var(--ic-text);
    }
    .ic-icon-btn.ic-close:hover {
      color: var(--ic-crimson);
      border-color: rgba(208, 88, 88, 0.35);
    }

    .ic-body {
      padding: 14px 18px 18px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 0;
    }
    .ic-body > * {
      flex-shrink: 0;
    }
    .ic-body::-webkit-scrollbar { width: 6px; }
    .ic-body::-webkit-scrollbar-track { background: transparent; }
    .ic-body::-webkit-scrollbar-thumb {
      background: var(--ic-border-strong);
      border-radius: 999px;
    }

    .ic-section-label {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ic-text-muted);
      margin-top: 6px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .ic-section-label::after {
      content: "";
      flex: 1;
      height: 1px;
      background: var(--ic-border);
    }

    .ic-coach-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
    }
    .ic-coach-item {
      appearance: none;
      border: 1px solid var(--ic-border);
      background: var(--ic-surface-2);
      border-radius: 10px;
      padding: 7px 4px 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      color: var(--ic-text-secondary);
      transition: border-color 0.16s var(--ic-ease), background 0.16s var(--ic-ease), transform 0.16s var(--ic-ease);
    }
    .ic-coach-item:hover {
      border-color: var(--ic-border-strong);
      background: var(--ic-surface-3);
      color: var(--ic-text);
      transform: translateY(-1px);
    }
    .ic-coach-item.ic-active {
      border-color: var(--ic-accent);
      background: var(--ic-accent-soft);
      color: var(--ic-text);
    }
    .ic-coach-item.ic-coach-none {
      grid-column: 1 / -1;
      flex-direction: row;
      justify-content: center;
      padding: 7px 10px;
      gap: 8px;
    }
    .ic-coach-item.ic-coach-none .ic-coach-placeholder {
      width: 20px;
      height: 20px;
      font-size: 12px;
      border-radius: 5px;
    }
    .ic-coach-item.ic-coach-none span {
      font-size: 11.5px;
      font-weight: 500;
    }
    .ic-coach-item img,
    .ic-coach-placeholder {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      object-fit: cover;
      border: 1px solid var(--ic-border);
      flex-shrink: 0;
    }
    .ic-coach-item.ic-active img,
    .ic-coach-item.ic-active .ic-coach-placeholder {
      border-color: var(--ic-accent);
    }
    .ic-coach-placeholder {
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      font-weight: 600;
      color: var(--ic-text-muted);
      background: var(--ic-surface-3);
    }
    .ic-coach-item span {
      font-size: 10px;
      font-weight: 500;
      line-height: 1.1;
      text-align: center;
    }

    .ic-row-group {
      background: var(--ic-surface-2);
      border: 1px solid var(--ic-border);
      border-radius: 10px;
      overflow: hidden;
    }
    .ic-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 11px 13px;
      border-bottom: 1px solid var(--ic-border);
    }
    .ic-row:last-child {
      border-bottom: none;
    }
    .ic-row-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .ic-row-label {
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ic-text);
    }
    .ic-row-help {
      font-size: 11px;
      color: var(--ic-text-muted);
      line-height: 1.3;
    }

    .ic-range-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    .ic-badge {
      min-width: 30px;
      text-align: center;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--ic-accent-soft);
      border: 1px solid var(--ic-accent-border);
      color: var(--ic-accent);
      font-family: ui-monospace, SFMono-Regular, "Space Mono", monospace;
      font-size: 11px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .ic-range {
      width: 96px;
      height: 4px;
      appearance: none;
      background: var(--ic-surface-3);
      border-radius: 999px;
      outline: none;
      cursor: pointer;
    }
    .ic-range::-webkit-slider-thumb {
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--ic-accent);
      border: 2px solid var(--ic-surface-2);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
      cursor: pointer;
      transition: transform 0.14s var(--ic-ease);
    }
    .ic-range::-webkit-slider-thumb:hover {
      transform: scale(1.12);
    }

    .ic-select,
    .ic-input {
      appearance: none;
      border: 1px solid var(--ic-border-strong);
      background: var(--ic-surface);
      color: var(--ic-text);
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 9px;
      border-radius: 7px;
      outline: none;
      transition: border-color 0.16s var(--ic-ease), background 0.16s var(--ic-ease);
    }
    .ic-select {
      cursor: pointer;
      min-width: 138px;
      padding-right: 26px;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23a1a8b5' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 8px center;
    }
    .ic-light .ic-select {
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%235c574f' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    }
    .ic-input {
      font-family: ui-monospace, SFMono-Regular, "Space Mono", monospace;
      font-size: 11px;
      width: 100%;
      font-variant-numeric: tabular-nums;
    }
    .ic-input:focus,
    .ic-select:focus {
      border-color: var(--ic-accent);
    }
    .ic-input.ic-invalid {
      border-color: var(--ic-crimson);
    }
    .ic-row-stack {
      flex-direction: column;
      align-items: stretch;
      gap: 7px;
    }
    .ic-inline-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .ic-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ic-field-label {
      font-size: 10.5px;
      font-weight: 500;
      color: var(--ic-text-muted);
    }
    .ic-row[hidden] {
      display: none !important;
    }
    .ic-status-line {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 11px;
      color: var(--ic-text-secondary);
      min-width: 0;
      width: 100%;
    }
    .ic-status-text {
      line-height: 1.35;
      word-break: break-word;
    }
    .ic-status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
      background: var(--ic-text-muted);
    }
    .ic-status-dot.ic-on { background: var(--ic-emerald); }
    .ic-status-dot.ic-fallback { background: var(--ic-amber); }
    .ic-status-dot.ic-err { background: var(--ic-crimson); }
    .ic-mini-btn {
      appearance: none;
      border: 1px solid var(--ic-border-strong);
      background: var(--ic-surface);
      color: var(--ic-text);
      font-size: 11px;
      font-weight: 600;
      padding: 5px 10px;
      border-radius: 7px;
      cursor: pointer;
      flex-shrink: 0;
      transition: border-color 0.14s var(--ic-ease), background 0.14s var(--ic-ease);
    }
    .ic-mini-btn:hover:not(:disabled) {
      border-color: var(--ic-accent);
      background: var(--ic-surface-3);
    }
    .ic-mini-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .ic-error-note {
      font-size: 10.5px;
      color: var(--ic-crimson);
      line-height: 1.3;
    }
    .ic-seg-control {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 3px;
      padding: 3px;
      border-radius: 9px;
      background: var(--ic-surface);
      border: 1px solid var(--ic-border-strong);
      width: 100%;
    }
    .ic-seg-btn {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--ic-text-secondary);
      font-size: 11px;
      font-weight: 600;
      padding: 6px 8px;
      border-radius: 6px;
      cursor: pointer;
      transition: background 0.14s var(--ic-ease), color 0.14s var(--ic-ease), border-color 0.14s var(--ic-ease);
    }
    .ic-seg-btn:hover {
      color: var(--ic-text);
      background: var(--ic-surface-3);
    }
    .ic-seg-btn.ic-active {
      background: var(--ic-accent-soft);
      border-color: var(--ic-accent-border);
      color: var(--ic-accent);
    }
    .ic-status-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
      width: 100%;
    }
    .ic-status-glyph {
      font-size: 10px;
      line-height: 1;
      flex-shrink: 0;
      color: var(--ic-text-muted);
    }
    .ic-status-glyph.ic-on { color: var(--ic-emerald); }
    .ic-status-glyph.ic-fallback { color: var(--ic-amber); }
    .ic-status-glyph.ic-err { color: var(--ic-crimson); }
    .ic-collapse-body {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 2px;
    }
    .ic-collapse-body[hidden] {
      display: none;
    }

    /* Switch */
    .ic-switch {
      position: relative;
      width: 38px;
      height: 22px;
      flex-shrink: 0;
      cursor: pointer;
    }
    .ic-switch input {
      position: absolute;
      opacity: 0;
      width: 0;
      height: 0;
    }
    .ic-switch-track {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: var(--ic-surface-3);
      border: 1px solid var(--ic-border-strong);
      transition: background 0.18s var(--ic-ease), border-color 0.18s var(--ic-ease);
    }
    .ic-switch-track::before {
      content: "";
      position: absolute;
      width: 16px;
      height: 16px;
      left: 2px;
      top: 2px;
      border-radius: 50%;
      background: var(--ic-text-secondary);
      transition: transform 0.18s var(--ic-ease), background 0.18s var(--ic-ease);
    }
    .ic-switch input:checked + .ic-switch-track {
      background: var(--ic-accent-soft);
      border-color: var(--ic-accent);
    }
    .ic-switch input:checked + .ic-switch-track::before {
      transform: translateX(16px);
      background: var(--ic-accent);
    }

    .ic-footer {
      padding: 12px 18px 14px;
      border-top: 1px solid var(--ic-border);
      background: var(--ic-surface);
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex-shrink: 0;
    }
    .ic-footer-row {
      display: flex;
      gap: 8px;
    }
    .ic-btn {
      flex: 1;
      appearance: none;
      border: 1px solid var(--ic-border-strong);
      background: var(--ic-surface-2);
      color: var(--ic-text);
      font-size: 12px;
      font-weight: 500;
      padding: 8px 12px;
      border-radius: 8px;
      cursor: pointer;
      text-decoration: none;
      text-align: center;
      transition: background 0.16s var(--ic-ease), border-color 0.16s var(--ic-ease), transform 0.14s var(--ic-ease);
    }
    .ic-btn:hover {
      background: var(--ic-surface-3);
      border-color: var(--ic-accent-border);
    }
    .ic-btn:active {
      transform: scale(0.985);
    }
    .ic-btn-primary {
      background: var(--ic-accent);
      border-color: var(--ic-accent);
      color: var(--ic-accent-ink);
      font-weight: 600;
    }
    .ic-btn-primary:hover {
      background: #d4b06e;
      border-color: #d4b06e;
    }
    .ic-footer-note {
      text-align: center;
      font-size: 10.5px;
      color: var(--ic-text-muted);
    }

    /* ── Credits Modal ──────────────────────────────────────────────────── */
    .ic-credits-card {
      width: min(320px, calc(100vw - 32px));
      background: var(--ic-surface);
      border: 1px solid var(--ic-border-strong);
      border-radius: 14px;
      padding: 20px;
      box-shadow: var(--ic-shadow-lg);
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 14px;
      animation: icSlideUp 0.18s var(--ic-ease);
    }
    .ic-credits-section {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ic-credits-label {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ic-text-muted);
    }
    .ic-credits-value {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--ic-text);
    }

    /* ── Subtitle Bar ───────────────────────────────────────────────────── */
    .ic-subtitle-bar {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483642;
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: min(560px, calc(100vw - 32px));
      padding: 10px 16px;
      border-radius: 12px;
      background: rgba(20, 22, 26, 0.92);
      border: 1px solid var(--ic-border-strong);
      box-shadow: var(--ic-shadow-md);
      backdrop-filter: var(--ic-glass);
      -webkit-backdrop-filter: var(--ic-glass);
      color: var(--ic-text);
      font-size: 12.5px;
      line-height: 1.5;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s var(--ic-ease);
    }
    .ic-light .ic-subtitle-bar {
      background: rgba(255, 255, 255, 0.94);
    }
    .ic-subtitle-bar.ic-visible {
      opacity: 1;
    }
    .ic-subtitle-bar img {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      object-fit: cover;
      border: 1px solid var(--ic-accent-border);
      flex-shrink: 0;
    }

    /* ── Toast ──────────────────────────────────────────────────────────── */
    .ic-toast {
      position: fixed;
      left: 50%;
      bottom: 24px;
      transform: translateX(-50%);
      z-index: 2147483647;
      padding: 8px 16px;
      border-radius: 999px;
      background: var(--ic-surface);
      color: var(--ic-accent);
      border: 1px solid var(--ic-accent-border);
      box-shadow: var(--ic-shadow-md);
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      pointer-events: none;
      animation: icSlideUp 0.16s var(--ic-ease);
    }

    /* ── Update Banner ──────────────────────────────────────────────────── */
    .ic-banner {
      pointer-events: auto;
      position: fixed;
      top: 14px;
      right: 14px;
      z-index: 2147483643;
      width: min(340px, calc(100vw - 28px));
      padding: 14px 40px 14px 16px;
      border-radius: 12px;
      background: var(--ic-surface);
      border: 1px solid var(--ic-border-strong);
      box-shadow: var(--ic-shadow-md);
      animation: icSlideDown 0.2s var(--ic-ease);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ic-banner.ic-closing {
      animation: icFadeOut 0.14s ease forwards;
    }
    .ic-banner-close {
      position: absolute;
      top: 10px;
      right: 10px;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid var(--ic-border);
      background: var(--ic-surface-2);
      color: var(--ic-text-secondary);
      font-size: 14px;
      line-height: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .ic-banner-close:hover {
      color: var(--ic-crimson);
    }
    .ic-banner-text {
      font-size: 12px;
      line-height: 1.45;
      color: var(--ic-text-secondary);
    }
    .ic-banner-text strong {
      color: var(--ic-accent);
    }

    /* ── Clamped Accuracy Widget ────────────────────────────────────────── */
    .ic-acc-widget {
      pointer-events: auto;
      position: fixed;
      top: 76px;
      left: 20px;
      z-index: 2147483641;
      display: flex;
      flex-direction: column;
      gap: 6px;
      cursor: grab;
      user-select: none;
      touch-action: none;
      transition: opacity 0.18s var(--ic-ease);
    }
    .ic-acc-widget.ic-hidden {
      opacity: 0;
      pointer-events: none;
    }
    .ic-acc-widget.ic-dragging {
      cursor: grabbing;
      opacity: 0.9;
    }
    .ic-acc-card {
      width: 196px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      border-radius: 10px;
      border: 1px solid var(--ic-border-strong);
      background: rgba(20, 22, 26, 0.92);
      backdrop-filter: var(--ic-glass);
      -webkit-backdrop-filter: var(--ic-glass);
      box-shadow: var(--ic-shadow-md);
      overflow: hidden;
    }
    .ic-acc-card.ic-mode-compact {
      width: 164px;
    }
    .ic-acc-card.ic-white {
      background: rgba(247, 245, 240, 0.95);
      border-color: rgba(28, 25, 20, 0.18);
      color: #1c1a17;
    }
    .ic-acc-card.ic-active {
      border-color: var(--ic-accent);
    }
    .ic-acc-card.ic-inactive {
      opacity: 0.66;
    }
    .ic-acc-seg {
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      pointer-events: none;
    }
    .ic-acc-seg:first-child {
      border-right: 1px solid var(--ic-border);
    }
    .ic-acc-card.ic-white .ic-acc-seg:first-child {
      border-right-color: rgba(28, 25, 20, 0.1);
    }
    .ic-acc-label {
      font-size: 9.5px;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--ic-text-muted);
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .ic-acc-card.ic-white .ic-acc-label {
      color: #6b6458;
    }
    .ic-acc-val {
      font-family: ui-monospace, SFMono-Regular, "Space Mono", monospace;
      font-size: 15px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      line-height: 1.15;
    }
    .ic-acc-card.ic-mode-compact .ic-acc-val {
      font-size: 13px;
    }
    .ic-acc-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .ic-dot-safe { background: var(--ic-emerald); }
    .ic-dot-warn { background: var(--ic-amber); }
    .ic-dot-sus { background: #d97736; }
    .ic-dot-cheat { background: var(--ic-crimson); }
    .ic-val-safe { color: var(--ic-emerald); }
    .ic-val-warn { color: var(--ic-amber); }
    .ic-val-sus { color: #d97736; }
    .ic-val-cheat { color: var(--ic-crimson); }
    .ic-you-tag {
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--ic-accent);
      margin-left: auto;
    }

    /* ── Custom Coach Cards ─────────────────────────────────────────────── */
    .ic-custom-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 6px;
    }
    .ic-custom-card {
      appearance: none;
      width: 100%;
      display: flex;
      align-items: center;
      gap: 11px;
      padding: 8px 10px;
      border-radius: 11px;
      border: 1px solid var(--ic-border-strong);
      background: var(--ic-surface-2);
      color: var(--ic-text);
      text-align: left;
      cursor: pointer;
      transition: border-color 0.16s var(--ic-ease), background 0.16s var(--ic-ease), transform 0.16s var(--ic-ease);
    }
    .ic-custom-card:hover {
      border-color: var(--ic-accent-border);
      background: var(--ic-surface-3);
      transform: translateY(-1px);
    }
    .ic-custom-card.ic-active {
      border-color: #22c58b;
      background: rgba(34, 197, 139, 0.11);
      box-shadow: 0 0 0 1px rgba(34, 197, 139, 0.25);
    }
    .ic-light .ic-custom-card.ic-active {
      border-color: #169468;
      background: rgba(34, 197, 139, 0.12);
    }
    .ic-custom-avatar {
      width: 42px;
      height: 42px;
      border-radius: 10px;
      object-fit: cover;
      flex-shrink: 0;
      border: 1px solid var(--ic-border-strong);
      background: #14171d;
    }
    .ic-custom-card.ic-active .ic-custom-avatar {
      border-color: #22c58b;
    }
    .ic-custom-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }
    .ic-custom-title-row {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .ic-custom-name {
      font-size: 13px;
      font-weight: 700;
      color: var(--ic-text);
      letter-spacing: -0.01em;
    }
    .ic-custom-tag {
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      padding: 2px 6px;
      border-radius: 5px;
      background: rgba(212, 175, 90, 0.16);
      border: 1px solid rgba(212, 175, 90, 0.44);
      color: var(--ic-accent);
      white-space: nowrap;
    }
    .ic-custom-desc {
      font-size: 11px;
      color: var(--ic-text-secondary);
      line-height: 1.3;
    }
    .ic-custom-check {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 1px solid var(--ic-border-strong);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 700;
      color: transparent;
      flex-shrink: 0;
    }
    .ic-custom-card.ic-active .ic-custom-check {
      background: #22c58b;
      border-color: #22c58b;
      color: #0e1312;
    }

    /* ── Floating Custom Coach Speech Bubble ────────────────────────────── */
    .ic-coach-bubble {
      pointer-events: auto;
      position: fixed;
      right: 22px;
      bottom: 24px;
      z-index: 2147483644;
      width: min(352px, calc(100vw - 28px));
      padding: 12px 14px;
      border-radius: 14px;
      background: rgba(18, 21, 26, 0.90);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(212, 175, 90, 0.58);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.05);
      color: var(--ic-text);
      display: flex;
      align-items: flex-start;
      gap: 11px;
      cursor: grab;
      user-select: none;
      touch-action: none;
      opacity: 0;
      transform: translateY(14px) scale(0.975);
      transition: opacity 0.22s var(--ic-ease), transform 0.24s var(--ic-ease), border-color 0.2s var(--ic-ease);
    }
    .ic-coach-bubble[hidden] {
      display: none !important;
    }
    .ic-coach-bubble.ic-visible {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
    .ic-coach-bubble.ic-dragging {
      cursor: grabbing;
      transition: none;
    }
    .ic-light .ic-coach-bubble {
      background: rgba(250, 248, 243, 0.94);
      box-shadow: 0 16px 40px rgba(24, 20, 14, 0.18), 0 0 0 1px rgba(24, 20, 14, 0.06);
    }
    .ic-coach-bubble.ic-mood-hype,
    .ic-coach-bubble.ic-mood-proud {
      border-color: rgba(34, 197, 139, 0.72);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.46), 0 0 0 1px rgba(34, 197, 139, 0.18);
    }
    .ic-coach-bubble.ic-mood-roast,
    .ic-coach-bubble.ic-mood-shocked {
      border-color: rgba(239, 68, 68, 0.72);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.46), 0 0 0 1px rgba(239, 68, 68, 0.18);
    }
    .ic-coach-bubble.ic-mood-chill {
      border-color: rgba(212, 175, 90, 0.65);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.44), 0 0 0 1px rgba(212, 175, 90, 0.14);
    }
    .ic-light .ic-coach-bubble.ic-mood-hype,
    .ic-light .ic-coach-bubble.ic-mood-proud {
      border-color: #169468;
      box-shadow: 0 14px 36px rgba(24, 20, 14, 0.16), 0 0 0 1px rgba(22, 148, 104, 0.18);
    }
    .ic-light .ic-coach-bubble.ic-mood-roast,
    .ic-light .ic-coach-bubble.ic-mood-shocked {
      border-color: #dc2626;
      box-shadow: 0 14px 36px rgba(24, 20, 14, 0.16), 0 0 0 1px rgba(220, 38, 38, 0.16);
    }
    .ic-light .ic-coach-bubble.ic-mood-chill {
      border-color: #a9812e;
      box-shadow: 0 14px 36px rgba(24, 20, 14, 0.16), 0 0 0 1px rgba(169, 129, 46, 0.14);
    }
    .ic-bubble-avatar-wrap {
      position: relative;
      flex-shrink: 0;
      width: 44px;
      height: 44px;
    }
    .ic-bubble-avatar {
      width: 44px;
      height: 44px;
      border-radius: 11px;
      object-fit: cover;
      border: 1px solid var(--ic-border-strong);
      background: #14171d;
      display: block;
    }
    .ic-bubble-badge {
      position: absolute;
      right: -5px;
      bottom: -4px;
      min-width: 22px;
      height: 22px;
      padding: 0 4px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-family: ui-monospace, SFMono-Regular, "Space Mono", monospace;
      font-size: 11px;
      font-weight: 800;
      line-height: 1;
      border: 1.5px solid var(--ic-surface);
      background: #d4af5a;
      color: #14161a;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
    }
    .ic-bubble-badge[hidden] {
      display: none !important;
    }
    .ic-mood-hype .ic-bubble-badge,
    .ic-mood-proud .ic-bubble-badge {
      background: #22c58b;
      color: #0b1913;
    }
    .ic-mood-roast .ic-bubble-badge,
    .ic-mood-shocked .ic-bubble-badge {
      background: #ef4444;
      color: #ffffff;
    }
    .ic-mood-chill .ic-bubble-badge {
      background: #d4af5a;
      color: #191610;
    }
    .ic-bubble-body {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
      flex: 1;
      padding-right: 18px;
    }
    .ic-bubble-head {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .ic-bubble-name {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--ic-accent);
    }
    .ic-mood-hype .ic-bubble-name,
    .ic-mood-proud .ic-bubble-name {
      color: #22c58b;
    }
    .ic-mood-roast .ic-bubble-name,
    .ic-mood-shocked .ic-bubble-name {
      color: #ef4444;
    }
    .ic-light .ic-mood-hype .ic-bubble-name,
    .ic-light .ic-mood-proud .ic-bubble-name {
      color: #12805a;
    }
    .ic-light .ic-mood-roast .ic-bubble-name,
    .ic-light .ic-mood-shocked .ic-bubble-name {
      color: #c81e1e;
    }
    .ic-bubble-text {
      font-size: 13px;
      font-weight: 500;
      line-height: 1.42;
      color: var(--ic-text);
      word-break: break-word;
    }
    .ic-bubble-close {
      appearance: none;
      position: absolute;
      top: 8px;
      right: 8px;
      width: 22px;
      height: 22px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--ic-text-muted);
      font-size: 14px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: color 0.14s var(--ic-ease), background 0.14s var(--ic-ease);
    }
    .ic-bubble-close:hover {
      color: var(--ic-text);
      background: var(--ic-surface-3);
    }
  `;

  let hostEl = null;
  let shadowRoot = null;
  let rootContainer = null;
  let subtitleEl = null;
  let subtitleImg = null;
  let subtitleSpan = null;
  let toastTimer = null;

  function ensureRoot() {
    if (hostEl && document.contains(hostEl) && rootContainer) {
      return rootContainer;
    }
    hostEl = document.getElementById(HOST_ID);
    if (!hostEl) {
      hostEl = document.createElement("div");
      hostEl.id = HOST_ID;
      hostEl.setAttribute("data-ichess-shadow", "true");
      (document.body || document.documentElement).appendChild(hostEl);
    }
    shadowRoot = hostEl.shadowRoot || hostEl.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = "";

    const styleEl = document.createElement("style");
    styleEl.textContent = STYLES;
    shadowRoot.appendChild(styleEl);

    rootContainer = document.createElement("div");
    rootContainer.className = "ic-root";
    shadowRoot.appendChild(rootContainer);

    return rootContainer;
  }

  function setTheme(theme) {
    const root = ensureRoot();
    root.classList.toggle("ic-light", theme === "light");
  }

  function clampPosition(leftPx, topPx, width, height, padding = 8) {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;
    const maxLeft = Math.max(padding, vw - Math.max(0, width) - padding);
    const maxTop = Math.max(padding, vh - Math.max(0, height) - padding);
    return {
      left: Math.min(maxLeft, Math.max(padding, leftPx)),
      top: Math.min(maxTop, Math.max(padding, topPx)),
    };
  }

  function showToast(text, durationMs = 1500) {
    if (!text) return;
    const root = ensureRoot();
    const prev = root.querySelector(".ic-toast");
    if (prev) prev.remove();
    if (toastTimer) clearTimeout(toastTimer);

    const el = document.createElement("div");
    el.className = "ic-toast";
    el.textContent = text;
    root.appendChild(el);

    toastTimer = setTimeout(() => {
      el.remove();
      toastTimer = null;
    }, durationMs);
  }

  function showSubtitle(text, pfpUrl = null) {
    if (!text) return;
    const root = ensureRoot();
    if (!subtitleEl || !root.contains(subtitleEl)) {
      subtitleEl = document.createElement("div");
      subtitleEl.className = "ic-subtitle-bar";
      subtitleImg = document.createElement("img");
      subtitleImg.alt = "Coach";
      subtitleSpan = document.createElement("span");
      subtitleEl.appendChild(subtitleImg);
      subtitleEl.appendChild(subtitleSpan);
      root.appendChild(subtitleEl);
    }
    if (pfpUrl) {
      subtitleImg.src = pfpUrl;
      subtitleImg.style.display = "";
    } else {
      subtitleImg.style.display = "none";
    }
    subtitleSpan.textContent = text;
    subtitleEl.classList.add("ic-visible");
  }

  function hideSubtitle() {
    if (subtitleEl) {
      subtitleEl.classList.remove("ic-visible");
    }
  }

  // ── Floating Custom Coach Speech Bubble (Shadow DOM isolated) ────────────
  let bubbleEl = null;
  let bubbleAvatar = null;
  let bubbleBadge = null;
  let bubbleName = null;
  let bubbleText = null;
  let bubbleHideTimer = null;
  let bubbleRemoveTimer = null;
  let bubbleHovered = false;
  let bubbleRemainingMs = 0;
  let bubbleTimerStartedAt = 0;
  let bubblePos = null; // { left, top } once user drags
  let bubbleDragCleanup = null;

  function clearBubbleTimers() {
    if (bubbleHideTimer) {
      clearTimeout(bubbleHideTimer);
      bubbleHideTimer = null;
    }
    if (bubbleRemoveTimer) {
      clearTimeout(bubbleRemoveTimer);
      bubbleRemoveTimer = null;
    }
  }

  function scheduleBubbleHide(delayMs) {
    clearBubbleTimers();
    if (!bubbleEl) return;
    bubbleRemainingMs = Math.max(800, Number(delayMs) || 2500);
    if (bubbleHovered) return;
    bubbleTimerStartedAt = Date.now();
    bubbleHideTimer = setTimeout(() => {
      bubbleHideTimer = null;
      hideCoachBubble();
    }, bubbleRemainingMs);
  }

  function hideCoachBubble() {
    clearBubbleTimers();
    if (!bubbleEl) return;
    bubbleEl.classList.remove("ic-visible");
    bubbleRemoveTimer = setTimeout(() => {
      bubbleRemoveTimer = null;
      if (bubbleEl && !bubbleEl.classList.contains("ic-visible")) {
        bubbleEl.hidden = true;
      }
    }, 240);
  }

  function notifyCoachAudioEnd(bufferMs = 2500) {
    if (!bubbleEl || bubbleEl.hidden) return;
    scheduleBubbleHide(bufferMs);
  }

  function ensureBubbleElement(root) {
    if (bubbleEl && root.contains(bubbleEl)) return bubbleEl;
    if (typeof bubbleDragCleanup === "function") {
      bubbleDragCleanup();
      bubbleDragCleanup = null;
    }

    bubbleEl = document.createElement("aside");
    bubbleEl.className = "ic-coach-bubble ic-mood-chill";
    bubbleEl.hidden = true;
    bubbleEl.setAttribute("role", "status");
    bubbleEl.setAttribute("aria-live", "polite");
    bubbleEl.setAttribute("aria-label", "Coach commentary");

    const avatarWrap = document.createElement("div");
    avatarWrap.className = "ic-bubble-avatar-wrap";
    bubbleAvatar = document.createElement("img");
    bubbleAvatar.className = "ic-bubble-avatar";
    bubbleAvatar.alt = "Coach avatar";
    bubbleBadge = document.createElement("span");
    bubbleBadge.className = "ic-bubble-badge";
    bubbleBadge.hidden = true;
    avatarWrap.appendChild(bubbleAvatar);
    avatarWrap.appendChild(bubbleBadge);

    const body = document.createElement("div");
    body.className = "ic-bubble-body";
    const head = document.createElement("div");
    head.className = "ic-bubble-head";
    bubbleName = document.createElement("span");
    bubbleName.className = "ic-bubble-name";
    head.appendChild(bubbleName);
    bubbleText = document.createElement("div");
    bubbleText.className = "ic-bubble-text";
    body.appendChild(head);
    body.appendChild(bubbleText);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ic-bubble-close";
    closeBtn.setAttribute("aria-label", "Dismiss coach commentary");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      hideCoachBubble();
    });

    bubbleEl.appendChild(avatarWrap);
    bubbleEl.appendChild(body);
    bubbleEl.appendChild(closeBtn);

    // Pause auto-hide on hover
    bubbleEl.addEventListener("mouseenter", () => {
      bubbleHovered = true;
      if (bubbleHideTimer) {
        clearTimeout(bubbleHideTimer);
        bubbleHideTimer = null;
        const elapsed = Date.now() - bubbleTimerStartedAt;
        bubbleRemainingMs = Math.max(800, bubbleRemainingMs - elapsed);
      }
    });
    bubbleEl.addEventListener("mouseleave", () => {
      bubbleHovered = false;
      if (bubbleEl && bubbleEl.classList.contains("ic-visible") && bubbleRemainingMs > 0) {
        scheduleBubbleHide(bubbleRemainingMs);
      }
    });

    // Drag with strict viewport clamping
    let dragging = false;
    let offX = 0;
    let offY = 0;

    function beginDrag(x, y) {
      const rect = bubbleEl.getBoundingClientRect();
      dragging = true;
      bubbleEl.classList.add("ic-dragging");
      bubbleEl.style.right = "auto";
      bubbleEl.style.bottom = "auto";
      bubbleEl.style.left = `${rect.left}px`;
      bubbleEl.style.top = `${rect.top}px`;
      offX = x - rect.left;
      offY = y - rect.top;
    }

    function moveDrag(x, y) {
      if (!dragging) return;
      const rect = bubbleEl.getBoundingClientRect();
      const clamped = clampPosition(x - offX, y - offY, rect.width || 340, rect.height || 84, 10);
      bubblePos = clamped;
      bubbleEl.style.left = `${clamped.left}px`;
      bubbleEl.style.top = `${clamped.top}px`;
    }

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      bubbleEl.classList.remove("ic-dragging");
    }

    const onDown = (e) => {
      if (e.target === closeBtn) return;
      beginDrag(e.clientX, e.clientY);
      e.preventDefault();
    };
    const onMove = (e) => moveDrag(e.clientX, e.clientY);
    const onUp = () => endDrag();
    const onResize = () => {
      if (!bubblePos || !bubbleEl || bubbleEl.hidden) return;
      const rect = bubbleEl.getBoundingClientRect();
      bubblePos = clampPosition(bubblePos.left, bubblePos.top, rect.width || 340, rect.height || 84, 10);
      bubbleEl.style.left = `${bubblePos.left}px`;
      bubbleEl.style.top = `${bubblePos.top}px`;
    };

    bubbleEl.addEventListener("mousedown", onDown);
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    window.addEventListener("resize", onResize);

    bubbleDragCleanup = () => {
      bubbleEl.removeEventListener("mousedown", onDown);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      window.removeEventListener("resize", onResize);
    };

    root.appendChild(bubbleEl);
    return bubbleEl;
  }

  function showCoachBubble({
    coachName = "Bro",
    avatarUrl = null,
    badge = "",
    mood = "chill",
    text = "",
    holdMs = 4500,
    manualEnd = false,
  } = {}) {
    if (!text) return;
    const root = ensureRoot();
    const el = ensureBubbleElement(root);
    clearBubbleTimers();

    const safeMood = ["hype", "proud", "roast", "shocked", "chill"].includes(mood)
      ? mood
      : "chill";
    el.className = `ic-coach-bubble ic-mood-${safeMood}`;

    if (avatarUrl) {
      bubbleAvatar.src = avatarUrl;
      bubbleAvatar.style.display = "block";
    } else {
      bubbleAvatar.style.display = "none";
    }

    if (badge) {
      bubbleBadge.textContent = String(badge);
      bubbleBadge.hidden = false;
    } else {
      bubbleBadge.hidden = true;
    }

    bubbleName.textContent = String(coachName || "Coach");
    bubbleText.textContent = String(text);

    if (bubblePos) {
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.left = `${bubblePos.left}px`;
      el.style.top = `${bubblePos.top}px`;
    } else {
      el.style.left = "auto";
      el.style.top = "auto";
      el.style.right = "22px";
      el.style.bottom = "24px";
    }

    el.hidden = false;
    // Force reflow so transition always replays cleanly on new lines
    void el.offsetWidth;
    el.classList.add("ic-visible");

    if (manualEnd) {
      // Safety ceiling in case audio end event never arrives
      scheduleBubbleHide(12000);
    } else {
      scheduleBubbleHide(holdMs);
    }
  }

  function showUpdateBanner(version, releaseUrl) {
    const root = ensureRoot();
    if (root.querySelector(".ic-banner")) return;

    const banner = document.createElement("div");
    banner.className = "ic-banner";

    const closeBtn = document.createElement("button");
    closeBtn.className = "ic-banner-close";
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Dismiss update notice");
    closeBtn.textContent = "\u00d7";
    closeBtn.onclick = () => {
      banner.classList.add("ic-closing");
      setTimeout(() => banner.remove(), 150);
    };

    const text = document.createElement("div");
    text.className = "ic-banner-text";
    text.append("iChess ");
    const strong = document.createElement("strong");
    strong.textContent = `v${version}`;
    text.append(strong, " is available. Pull the latest release and reload the extension.");

    const link = document.createElement("a");
    link.className = "ic-btn ic-btn-primary";
    link.href = releaseUrl || "https://github.com/ishatxt/ichess-coach/releases/latest";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "View release";

    banner.appendChild(closeBtn);
    banner.appendChild(text);
    banner.appendChild(link);
    root.appendChild(banner);
  }

  function threatLevel(acc) {
    const n = parseFloat(acc);
    if (Number.isNaN(n) || n <= 0) return null;
    if (n >= 95) return "cheat";
    if (n >= 90) return "sus";
    if (n >= 88) return "warn";
    return "safe";
  }

  let activeAccuracyCleanup = null;

  function removeAccuracyWidget() {
    if (typeof activeAccuracyCleanup === "function") {
      activeAccuracyCleanup();
      activeAccuracyCleanup = null;
    }
    if (rootContainer) {
      const existing = rootContainer.querySelector(".ic-acc-widget");
      if (existing) existing.remove();
    }
  }

  function hasAccuracyWidget() {
    return Boolean(rootContainer && rootContainer.querySelector(".ic-acc-widget"));
  }

  function createAccuracyWidget({
    initialWhiteAcc = 0,
    initialWhiteElo = 0,
    initialBlackAcc = 0,
    initialBlackElo = 0,
    side = "white",
    displayMode = 2,
    storage = null,
  } = {}) {
    const root = ensureRoot();
    removeAccuracyWidget();

    let whiteAcc = initialWhiteAcc;
    let whiteElo = initialWhiteElo;
    let blackAcc = initialBlackAcc;
    let blackElo = initialBlackElo;
    let currentSide = side;
    let currentMode = displayMode;

    const widget = document.createElement("div");
    widget.className = "ic-acc-widget";
    widget.id = "acc-widget";
    widget.setAttribute("role", "status");
    widget.setAttribute("aria-label", "Accuracy and estimated rating");
    root.appendChild(widget);

    function applyClamp(save = false) {
      const rect = widget.getBoundingClientRect();
      const rawLeft = parseFloat(widget.style.left);
      const rawTop = parseFloat(widget.style.top);
      const curLeft = Number.isFinite(rawLeft) ? rawLeft : rect.left || 20;
      const curTop = Number.isFinite(rawTop) ? rawTop : rect.top || 76;
      const { left, top } = clampPosition(
        curLeft,
        curTop,
        rect.width || 196,
        rect.height || 110,
      );
      widget.style.left = `${left}px`;
      widget.style.top = `${top}px`;
      if (save && storage && storage.set) {
        storage.set({ accWidgetPos: { left: widget.style.left, top: widget.style.top } });
      }
    }

    function buildCard(color, isYou) {
      const acc = color === "white" ? whiteAcc : blackAcc;
      const elo = color === "white" ? whiteElo : blackElo;
      const level = threatLevel(acc);

      const card = document.createElement("div");
      card.className = [
        "ic-acc-card",
        color === "white" ? "ic-white" : "ic-black",
        isYou ? "ic-active" : "ic-inactive",
        currentMode === 1 ? "ic-mode-compact" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const segAcc = document.createElement("div");
      segAcc.className = "ic-acc-seg";
      const lblAcc = document.createElement("div");
      lblAcc.className = "ic-acc-label";
      lblAcc.textContent = "Accuracy";
      if (level) {
        const dot = document.createElement("span");
        dot.className = `ic-acc-dot ic-dot-${level}`;
        lblAcc.appendChild(dot);
      }
      const valAcc = document.createElement("div");
      valAcc.className = `ic-acc-val${level ? ` ic-val-${level}` : ""}`;
      valAcc.textContent = acc ? `${acc}%` : "\u2014";
      segAcc.appendChild(lblAcc);
      segAcc.appendChild(valAcc);

      const segElo = document.createElement("div");
      segElo.className = "ic-acc-seg";
      const lblElo = document.createElement("div");
      lblElo.className = "ic-acc-label";
      lblElo.textContent = "Rating";
      if (isYou) {
        const tag = document.createElement("span");
        tag.className = "ic-you-tag";
        tag.textContent = "YOU";
        lblElo.appendChild(tag);
      }
      const valElo = document.createElement("div");
      valElo.className = "ic-acc-val";
      valElo.textContent = elo || "\u2014";
      segElo.appendChild(lblElo);
      segElo.appendChild(valElo);

      card.appendChild(segAcc);
      card.appendChild(segElo);
      return card;
    }

    function render() {
      widget.innerHTML = "";
      widget.classList.toggle("ic-hidden", currentMode === 0);
      if (currentSide === "white") {
        widget.appendChild(buildCard("black", false));
        widget.appendChild(buildCard("white", true));
      } else {
        widget.appendChild(buildCard("white", false));
        widget.appendChild(buildCard("black", true));
      }
    }

    render();

    if (storage && storage.get) {
      storage.get("accWidgetPos", (res) => {
        if (res && res.accWidgetPos) {
          widget.style.left = res.accWidgetPos.left;
          widget.style.top = res.accWidgetPos.top;
          applyClamp(false);
        }
      });
    } else {
      requestAnimationFrame(() => applyClamp(false));
    }

    // Drag (mouse + touch) with strict viewport clamping.
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;
    let frameId = null;
    let pendingX = 0;
    let pendingY = 0;

    function beginDrag(clientX, clientY) {
      if (currentMode === 0) return;
      const rect = widget.getBoundingClientRect();
      dragging = true;
      widget.classList.add("ic-dragging");
      offsetX = clientX - rect.left;
      offsetY = clientY - rect.top;
    }

    function moveDrag(clientX, clientY) {
      if (!dragging) return;
      pendingX = clientX - offsetX;
      pendingY = clientY - offsetY;
      if (frameId) return;
      frameId = requestAnimationFrame(() => {
        frameId = null;
        if (!dragging) return;
        const rect = widget.getBoundingClientRect();
        const { left, top } = clampPosition(
          pendingX,
          pendingY,
          rect.width || 196,
          rect.height || 110,
        );
        widget.style.left = `${left}px`;
        widget.style.top = `${top}px`;
      });
    }

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      if (frameId) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
      widget.classList.remove("ic-dragging");
      applyClamp(true);
    }

    const onMouseDown = (e) => {
      beginDrag(e.clientX, e.clientY);
      e.preventDefault();
    };
    const onMouseMove = (e) => moveDrag(e.clientX, e.clientY);
    const onMouseUp = () => endDrag();

    const onTouchStart = (e) => {
      const t = e.touches && e.touches[0];
      if (!t) return;
      beginDrag(t.clientX, t.clientY);
      e.preventDefault();
    };
    const onTouchMove = (e) => {
      if (!dragging) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      moveDrag(t.clientX, t.clientY);
      e.preventDefault();
    };
    const onTouchEnd = () => endDrag();
    const onResize = () => applyClamp(false);

    widget.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
    widget.addEventListener("touchstart", onTouchStart, { passive: false });
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    document.addEventListener("touchend", onTouchEnd);
    window.addEventListener("resize", onResize);

    activeAccuracyCleanup = () => {
      if (frameId) cancelAnimationFrame(frameId);
      widget.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      widget.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("resize", onResize);
    };

    return {
      update(changes = {}) {
        if (changes.whiteAcc !== undefined) whiteAcc = changes.whiteAcc;
        if (changes.whiteElo !== undefined) whiteElo = changes.whiteElo;
        if (changes.blackAcc !== undefined) blackAcc = changes.blackAcc;
        if (changes.blackElo !== undefined) blackElo = changes.blackElo;
        if (changes.side !== undefined) currentSide = changes.side;
        if (changes.displayMode !== undefined) currentMode = changes.displayMode;
        render();
        applyClamp(false);
      },
      destroy: removeAccuracyWidget,
    };
  }

  function toggleCoachMenu({
    config,
    saveConfig,
    getAssetUrl,
    onToggleEvalBar,
    onOpenPgn,
    onReset,
    getDaemonStatus,
    probeDaemon,
    onDaemonConfigChange,
    onDaemonStatus,
  }) {
    const root = ensureRoot();
    setTheme(config.menuTheme || "dark");

    const existing = root.querySelector(".ic-overlay");
    if (existing) {
      closeOverlay(existing);
      return;
    }

    const overlay = document.createElement("div");
    overlay.className = "ic-overlay";
    overlay.id = "ichess-coach-overlay";

    const panel = document.createElement("div");
    panel.className = "ic-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "iChess Coach settings");

    let detachDaemonStatus = null;

    function close() {
      document.removeEventListener("keydown", onKeyDown);
      if (typeof detachDaemonStatus === "function") {
        detachDaemonStatus();
        detachDaemonStatus = null;
      }
      closeOverlay(overlay);
    }

    function onKeyDown(ev) {
      if (ev.key === "Escape") close();
    }
    document.addEventListener("keydown", onKeyDown);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });

    // Header
    const header = document.createElement("div");
    header.className = "ic-header";

    const themeBtn = document.createElement("button");
    themeBtn.className = "ic-icon-btn";
    themeBtn.type = "button";
    themeBtn.title = "Switch theme";
    themeBtn.textContent = config.menuTheme === "light" ? "\u263E" : "\u2600";
    themeBtn.onclick = () => {
      config.menuTheme = config.menuTheme === "dark" ? "light" : "dark";
      setTheme(config.menuTheme);
      themeBtn.textContent = config.menuTheme === "light" ? "\u263E" : "\u2600";
      saveConfig(config);
    };

    const brand = document.createElement("div");
    brand.className = "ic-brand";
    const title = document.createElement("div");
    title.className = "ic-title";
    title.textContent = "iChess Coach";
    const status = document.createElement("div");
    status.className = "ic-subtitle";

    function getCoachDisplayName(id) {
      if (
        typeof globalThis.IchessCustomCoach !== "undefined" &&
        globalThis.IchessCustomCoach.isCustomCoachId(id)
      ) {
        const meta = globalThis.IchessCustomCoach.getCustomCoach(id);
        return meta ? meta.name : String(id);
      }
      return COACH_NAMES[id] || String(id);
    }

    function updateSubtitleText() {
      status.innerHTML = "";
      status.append("Depth ");
      const d = document.createElement("strong");
      d.textContent = String(config.depth2);
      status.append(d, " \u00b7 ");
      const c = document.createElement("strong");
      c.textContent = getCoachDisplayName(config.coach);
      status.append(c);
    }
    updateSubtitleText();
    brand.appendChild(title);
    brand.appendChild(status);

    const closeBtn = document.createElement("button");
    closeBtn.className = "ic-icon-btn ic-close";
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.textContent = "\u00d7";
    closeBtn.onclick = close;

    header.appendChild(themeBtn);
    header.appendChild(brand);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    // Body
    const body = document.createElement("div");
    body.className = "ic-body";

    const coachLabel = document.createElement("div");
    coachLabel.className = "ic-section-label";
    coachLabel.textContent = "Coach";
    body.appendChild(coachLabel);

    const grid = document.createElement("div");
    grid.className = "ic-coach-grid";

    const orderedCoachIds = [
      ...Object.keys(COACH_NAMES).map(Number).filter((id) => id !== 999),
      999,
    ];
    orderedCoachIds.forEach((numId) => {
      const name = COACH_NAMES[numId];
      const item = document.createElement("button");
      item.type = "button";
      item.className = [
        "ic-coach-item",
        numId === 999 ? "ic-coach-none" : "",
        config.coach === numId ? "ic-active" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const pfpFile = COACH_PFP_MAP[numId];
      if (pfpFile && typeof getAssetUrl === "function") {
        const img = document.createElement("img");
        img.src = getAssetUrl("scripts/coach-assets/coach_pfp/" + pfpFile);
        img.alt = name;
        item.appendChild(img);
      } else {
        const ph = document.createElement("div");
        ph.className = "ic-coach-placeholder";
        ph.textContent = numId === 999 ? "\u00d7" : name[0];
        item.appendChild(ph);
      }

      const lbl = document.createElement("span");
      lbl.textContent = numId === 999 ? "Disable Coach (None)" : name;
      item.appendChild(lbl);

      item.onclick = () => {
        config.coach = numId;
        saveConfig(config);
        body.querySelectorAll(".ic-coach-item, .ic-custom-card").forEach((el) => el.classList.remove("ic-active"));
        item.classList.add("ic-active");
        updateSubtitleText();
      };
      grid.appendChild(item);
    });
    body.appendChild(grid);

    // Custom Coaches section (extensible registry)
    const customCoaches =
      typeof globalThis.IchessCustomCoach !== "undefined" &&
      typeof globalThis.IchessCustomCoach.getCustomCoaches === "function"
        ? globalThis.IchessCustomCoach.getCustomCoaches()
        : [];
    if (customCoaches.length > 0) {
      const customLabel = document.createElement("div");
      customLabel.className = "ic-section-label";
      customLabel.textContent = "Custom";
      body.appendChild(customLabel);

      const customGrid = document.createElement("div");
      customGrid.className = "ic-custom-grid";

      customCoaches.forEach((meta) => {
        const card = document.createElement("button");
        card.type = "button";
        card.dataset.coachId = meta.configId;
        card.className = [
          "ic-custom-card",
          config.coach === meta.configId ? "ic-active" : "",
        ]
          .filter(Boolean)
          .join(" ");

        const avatar = document.createElement("img");
        avatar.className = "ic-custom-avatar";
        avatar.alt = meta.name;
        const avatarPath = `${meta.folder}/${meta.avatar}`;
        avatar.src = typeof getAssetUrl === "function" ? getAssetUrl(avatarPath) : avatarPath;

        const info = document.createElement("div");
        info.className = "ic-custom-info";
        const titleRow = document.createElement("div");
        titleRow.className = "ic-custom-title-row";
        const nameEl = document.createElement("span");
        nameEl.className = "ic-custom-name";
        nameEl.textContent = meta.name;
        const tagEl = document.createElement("span");
        tagEl.className = "ic-custom-tag";
        tagEl.textContent = meta.tag;
        titleRow.appendChild(nameEl);
        titleRow.appendChild(tagEl);

        const descEl = document.createElement("span");
        descEl.className = "ic-custom-desc";
        descEl.textContent = "Tactical hype commentary & instant voice fallback";
        info.appendChild(titleRow);
        info.appendChild(descEl);

        const check = document.createElement("span");
        check.className = "ic-custom-check";
        check.setAttribute("aria-hidden", "true");
        check.textContent = "\u2713";

        card.appendChild(avatar);
        card.appendChild(info);
        card.appendChild(check);

        card.onclick = () => {
          config.coach = meta.configId;
          saveConfig(config);
          body.querySelectorAll(".ic-coach-item, .ic-custom-card").forEach((el) => el.classList.remove("ic-active"));
          card.classList.add("ic-active");
          updateSubtitleText();
        };

        customGrid.appendChild(card);
      });
      body.appendChild(customGrid);
    }

    // Analysis section
    const analysisLabel = document.createElement("div");
    analysisLabel.className = "ic-section-label";
    analysisLabel.textContent = "Analysis";
    body.appendChild(analysisLabel);

    const analysisGroup = document.createElement("div");
    analysisGroup.className = "ic-row-group";

    const depthRow = document.createElement("div");
    depthRow.className = "ic-row";
    const depthMeta = document.createElement("div");
    depthMeta.className = "ic-row-meta";
    const depthTitle = document.createElement("span");
    depthTitle.className = "ic-row-label";
    depthTitle.textContent = "Engine Depth";
    const depthHelp = document.createElement("span");
    depthHelp.className = "ic-row-help";
    depthHelp.textContent = "Higher depth increases accuracy";
    depthMeta.appendChild(depthTitle);
    depthMeta.appendChild(depthHelp);

    const rangeWrap = document.createElement("div");
    rangeWrap.className = "ic-range-wrap";
    const badge = document.createElement("span");
    badge.className = "ic-badge";
    badge.textContent = String(config.depth2);
    const range = document.createElement("input");
    range.className = "ic-range";
    range.type = "range";
    range.min = "1";
    range.max = "15";
    range.step = "1";
    range.value = String(config.depth2);
    range.oninput = () => {
      config.depth2 = Number(range.value);
      badge.textContent = range.value;
      updateSubtitleText();
      saveConfig(config);
    };
    rangeWrap.appendChild(badge);
    rangeWrap.appendChild(range);
    depthRow.appendChild(depthMeta);
    depthRow.appendChild(rangeWrap);
    analysisGroup.appendChild(depthRow);
    body.appendChild(analysisGroup);

    // Review toggles
    const reviewLabel = document.createElement("div");
    reviewLabel.className = "ic-section-label";
    reviewLabel.textContent = "Review";
    body.appendChild(reviewLabel);

    const reviewGroup = document.createElement("div");
    reviewGroup.className = "ic-row-group";

    function addToggle(label, help, key, onChangeExtra) {
      const row = document.createElement("div");
      row.className = "ic-row";
      const meta = document.createElement("div");
      meta.className = "ic-row-meta";
      const titleEl = document.createElement("span");
      titleEl.className = "ic-row-label";
      titleEl.textContent = label;
      const helpEl = document.createElement("span");
      helpEl.className = "ic-row-help";
      helpEl.textContent = help;
      meta.appendChild(titleEl);
      meta.appendChild(helpEl);

      const sw = document.createElement("label");
      sw.className = "ic-switch";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = Boolean(config[key]);
      cb.onchange = () => {
        config[key] = cb.checked;
        saveConfig(config);
        if (typeof onChangeExtra === "function") onChangeExtra(cb.checked);
      };
      const track = document.createElement("span");
      track.className = "ic-switch-track";
      sw.appendChild(cb);
      sw.appendChild(track);

      row.appendChild(meta);
      row.appendChild(sw);
      reviewGroup.appendChild(row);
    }

    addToggle("Move Classification", "Show brilliance and blunder badges", "moveClassification");
    addToggle("Coach Voice", "Cached audio playback from hub", "speach");
    addToggle("Coach Subtitles", "Display commentary beneath board", "showSubtitles");
    addToggle("Accuracy Widget", "Floating accuracy and rating card", "showAccWidget");
    addToggle("Evaluation Bar", "Live Komodo evaluation beside board", "showEval", onToggleEvalBar);

    body.appendChild(reviewGroup);

    // Native Rust Engine Daemon section (optional; seamless WASM fallback)
    const daemonLabel = document.createElement("div");
    daemonLabel.className = "ic-section-label";
    daemonLabel.textContent = "Engine Backend";
    body.appendChild(daemonLabel);

    const daemonGroup = document.createElement("div");
    daemonGroup.className = "ic-row-group";

    // Normalize legacy "daemon" value to "native"
    function normalizeBackend(val) {
      if (val === "wasm") return "wasm";
      if (val === "native" || val === "daemon") return "native";
      return "auto";
    }
    config.engineBackend = normalizeBackend(config.engineBackend);

    // Segmented backend selector row (Auto | WASM | Native)
    const backendRow = document.createElement("div");
    backendRow.className = "ic-row ic-row-stack";
    const backendMeta = document.createElement("div");
    backendMeta.className = "ic-row-meta";
    const backendTitle = document.createElement("span");
    backendTitle.className = "ic-row-label";
    backendTitle.textContent = "Backend";
    const backendHelp = document.createElement("span");
    backendHelp.className = "ic-row-help";
    backendHelp.textContent = "Falls back to WASM automatically if native is offline";
    backendMeta.appendChild(backendTitle);
    backendMeta.appendChild(backendHelp);

    const segGroup = document.createElement("div");
    segGroup.className = "ic-seg-control";
    segGroup.setAttribute("role", "radiogroup");
    segGroup.setAttribute("aria-label", "Engine Backend");
    const segButtons = new Map();
    [
      { value: "auto", label: "Auto" },
      { value: "wasm", label: "WASM" },
      { value: "native", label: "Native" },
    ].forEach((optData) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ic-seg-btn";
      btn.setAttribute("role", "radio");
      btn.dataset.value = optData.value;
      btn.textContent = optData.label;
      const isSelected = config.engineBackend === optData.value;
      btn.classList.toggle("ic-active", isSelected);
      btn.setAttribute("aria-checked", String(isSelected));
      btn.onclick = () => {
        config.engineBackend = optData.value;
        segButtons.forEach((b, val) => {
          const active = val === optData.value;
          b.classList.toggle("ic-active", active);
          b.setAttribute("aria-checked", String(active));
        });
        pushDaemonSettings();
      };
      segButtons.set(optData.value, btn);
      segGroup.appendChild(btn);
    });
    backendRow.appendChild(backendMeta);
    backendRow.appendChild(segGroup);
    daemonGroup.appendChild(backendRow);

    // Live daemon status row with Reconnect + collapsible Settings toggle
    const statusRow = document.createElement("div");
    statusRow.className = "ic-row ic-row-stack";
    const statusLine = document.createElement("div");
    statusLine.className = "ic-status-line";
    const statusGlyph = document.createElement("span");
    statusGlyph.className = "ic-status-glyph";
    statusGlyph.setAttribute("aria-hidden", "true");
    statusGlyph.textContent = "\u25cb";
    const statusText = document.createElement("span");
    statusText.className = "ic-status-text";
    statusText.textContent = "Native offline \u2014 using WASM";
    statusLine.appendChild(statusGlyph);
    statusLine.appendChild(statusText);

    const statusActions = document.createElement("div");
    statusActions.className = "ic-status-actions";

    const settingsToggleBtn = document.createElement("button");
    settingsToggleBtn.type = "button";
    settingsToggleBtn.className = "ic-mini-btn";
    settingsToggleBtn.textContent = "Settings";
    settingsToggleBtn.setAttribute("aria-expanded", "false");

    const testBtn = document.createElement("button");
    testBtn.type = "button";
    testBtn.className = "ic-mini-btn";
    testBtn.textContent = "Reconnect";
    statusActions.appendChild(settingsToggleBtn);
    statusActions.appendChild(testBtn);
    statusRow.appendChild(statusLine);
    statusRow.appendChild(statusActions);
    daemonGroup.appendChild(statusRow);

    // Collapsible compact native settings (URL, Threads, Hash MB)
    const urlRow = document.createElement("div");
    urlRow.className = "ic-row ic-row-stack";
    urlRow.hidden = true;
    const collapseBody = document.createElement("div");
    collapseBody.className = "ic-collapse-body";

    const urlField = document.createElement("div");
    urlField.className = "ic-field";
    const urlLabel = document.createElement("label");
    urlLabel.className = "ic-field-label";
    urlLabel.htmlFor = "ic-daemon-url";
    urlLabel.textContent = "URL (loopback only)";
    const urlInput = document.createElement("input");
    urlInput.id = "ic-daemon-url";
    urlInput.className = "ic-input";
    urlInput.type = "text";
    urlInput.spellcheck = false;
    urlInput.value = config.daemonUrl || "ws://127.0.0.1:27182";
    const urlErr = document.createElement("div");
    urlErr.className = "ic-error-note";
    urlErr.hidden = true;
    urlField.appendChild(urlLabel);
    urlField.appendChild(urlInput);
    urlField.appendChild(urlErr);

    const tuningGrid = document.createElement("div");
    tuningGrid.className = "ic-inline-grid";

    const threadsField = document.createElement("div");
    threadsField.className = "ic-field";
    const threadsLbl = document.createElement("label");
    threadsLbl.className = "ic-field-label";
    threadsLbl.htmlFor = "ic-daemon-threads";
    threadsLbl.textContent = "Threads (0 = auto)";
    const threadsInput = document.createElement("input");
    threadsInput.id = "ic-daemon-threads";
    threadsInput.className = "ic-input";
    threadsInput.type = "number";
    threadsInput.min = "0";
    threadsInput.max = "256";
    threadsInput.value = String(config.daemonThreads ?? 0);
    threadsField.appendChild(threadsLbl);
    threadsField.appendChild(threadsInput);

    const hashField = document.createElement("div");
    hashField.className = "ic-field";
    const hashLbl = document.createElement("label");
    hashLbl.className = "ic-field-label";
    hashLbl.htmlFor = "ic-daemon-hash";
    hashLbl.textContent = "Hash (MB)";
    const hashInput = document.createElement("input");
    hashInput.id = "ic-daemon-hash";
    hashInput.className = "ic-input";
    hashInput.type = "number";
    hashInput.min = "16";
    hashInput.max = "8192";
    hashInput.step = "16";
    hashInput.value = String(config.daemonHashMb ?? 256);
    hashField.appendChild(hashLbl);
    hashField.appendChild(hashInput);

    tuningGrid.appendChild(threadsField);
    tuningGrid.appendChild(hashField);
    collapseBody.appendChild(urlField);
    collapseBody.appendChild(tuningGrid);
    urlRow.appendChild(collapseBody);
    daemonGroup.appendChild(urlRow);

    let settingsOpen = false;
    settingsToggleBtn.onclick = () => {
      settingsOpen = !settingsOpen;
      urlRow.hidden = !settingsOpen || config.engineBackend === "wasm";
      settingsToggleBtn.setAttribute("aria-expanded", String(settingsOpen));
    };

    function validateUrlLocally(raw) {
      try {
        const parsed = new URL(String(raw || "").trim());
        if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
          return "Use ws:// or wss://";
        }
        if (parsed.username || parsed.password) {
          return "Credentials are not allowed";
        }
        if (parsed.search || parsed.hash) {
          return "Query strings and fragments are not allowed";
        }
        const host = parsed.hostname.toLowerCase();
        if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]" && host !== "::1") {
          return "Only 127.0.0.1, localhost, or [::1] allowed";
        }
        return null;
      } catch (_) {
        return "Invalid WebSocket URL";
      }
    }

    function renderDaemonSnapshot(snap) {
      const daemon = snap && snap.daemon ? snap.daemon : snap;
      const mode = normalizeBackend(config.engineBackend);
      const isWasmOnly = mode === "wasm";
      urlRow.hidden = isWasmOnly || !settingsOpen;
      settingsToggleBtn.disabled = isWasmOnly;
      testBtn.disabled = isWasmOnly;
      statusGlyph.className = "ic-status-glyph";

      if (isWasmOnly) {
        statusGlyph.textContent = "\u25cb";
        statusText.textContent = "WASM only (native disabled)";
        return;
      }
      if (daemon && daemon.urlValid === false) {
        statusGlyph.textContent = "\u25cb";
        statusGlyph.classList.add("ic-err");
        statusText.textContent = "Invalid daemon URL \u2014 using WASM";
        return;
      }
      if (daemon && daemon.connected) {
        statusGlyph.textContent = "\u25cf";
        statusGlyph.classList.add("ic-on");
        const label = daemon.engineName || "Stockfish";
        const th = daemon.threads ? ` \u00b7 ${daemon.threads} threads` : "";
        statusText.textContent = `Native connected (${label}${th})`;
        return;
      }
      statusGlyph.textContent = "\u25cb";
      statusGlyph.classList.add("ic-fallback");
      statusText.textContent = "Native offline \u2014 using WASM";
    }

    function pushDaemonSettings() {
      const err = validateUrlLocally(urlInput.value);
      urlInput.classList.toggle("ic-invalid", Boolean(err));
      urlErr.hidden = !err;
      urlErr.textContent = err || "";
      const partial = {
        engineBackend: normalizeBackend(config.engineBackend),
        daemonThreads: Math.max(0, Math.min(256, Number(threadsInput.value) || 0)),
        daemonHashMb: Math.max(16, Math.min(8192, Number(hashInput.value) || 256)),
      };
      if (!err) {
        partial.daemonUrl = urlInput.value.trim();
        config.daemonUrl = partial.daemonUrl;
      }
      config.engineBackend = partial.engineBackend;
      config.daemonThreads = partial.daemonThreads;
      config.daemonHashMb = partial.daemonHashMb;
      saveConfig(config);
      renderDaemonSnapshot(null);
      if (typeof onDaemonConfigChange === "function") {
        Promise.resolve(onDaemonConfigChange(partial))
          .then((res) => renderDaemonSnapshot(res))
          .catch(() => renderDaemonSnapshot(null));
      }
    }

    urlInput.onchange = pushDaemonSettings;
    threadsInput.onchange = pushDaemonSettings;
    hashInput.onchange = pushDaemonSettings;

    testBtn.onclick = () => {
      pushDaemonSettings();
      if (typeof probeDaemon !== "function") return;
      testBtn.disabled = true;
      testBtn.textContent = "...";
      statusText.textContent = "Reconnecting...";
      Promise.resolve(probeDaemon())
        .then((res) => renderDaemonSnapshot(res))
        .catch(() => renderDaemonSnapshot(null))
        .finally(() => {
          testBtn.disabled = normalizeBackend(config.engineBackend) === "wasm";
          testBtn.textContent = "Reconnect";
        });
    };

    renderDaemonSnapshot(null);
    if (typeof getDaemonStatus === "function") {
      Promise.resolve(getDaemonStatus())
        .then((res) => renderDaemonSnapshot(res))
        .catch(() => {});
    }
    if (typeof onDaemonStatus === "function") {
      detachDaemonStatus = onDaemonStatus((snap) => renderDaemonSnapshot(snap));
    }

    body.appendChild(daemonGroup);
    panel.appendChild(body);

    // Footer
    const footer = document.createElement("div");
    footer.className = "ic-footer";

    const pgnBtn = document.createElement("button");
    pgnBtn.type = "button";
    pgnBtn.className = "ic-btn ic-btn-primary";
    pgnBtn.textContent = "Open PGN Analysis";
    pgnBtn.onclick = () => {
      if (typeof onOpenPgn === "function") onOpenPgn();
      close();
    };

    const rowBtns = document.createElement("div");
    rowBtns.className = "ic-footer-row";

    const creditsBtn = document.createElement("button");
    creditsBtn.type = "button";
    creditsBtn.className = "ic-btn";
    creditsBtn.textContent = "Credits";
    creditsBtn.onclick = () => openCreditsModal(root);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "ic-btn";
    resetBtn.textContent = "Reset Defaults";
    resetBtn.onclick = () => {
      if (typeof onReset === "function") onReset();
      close();
      setTimeout(() => {
        toggleCoachMenu({
          config,
          saveConfig,
          getAssetUrl,
          onToggleEvalBar,
          onOpenPgn,
          onReset,
          getDaemonStatus,
          probeDaemon,
          onDaemonConfigChange,
          onDaemonStatus,
        });
      }, 170);
    };

    rowBtns.appendChild(creditsBtn);
    rowBtns.appendChild(resetBtn);

    const note = document.createElement("div");
    note.className = "ic-footer-note";
    note.textContent = "Chess.com \u00b7 Lichess.org \u00b7 WorldChess.com";

    footer.appendChild(pgnBtn);
    footer.appendChild(rowBtns);
    footer.appendChild(note);
    panel.appendChild(footer);

    overlay.appendChild(panel);
    root.appendChild(overlay);
  }

  function closeOverlay(el) {
    if (!el || el.dataset.closing) return;
    el.dataset.closing = "1";
    el.classList.add("ic-closing");
    setTimeout(() => el.remove(), 145);
  }

  function openCreditsModal(root) {
    const mOverlay = document.createElement("div");
    mOverlay.className = "ic-overlay";
    mOverlay.style.zIndex = "2147483647";

    const card = document.createElement("div");
    card.className = "ic-credits-card";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ic-icon-btn ic-close";
    closeBtn.style.position = "absolute";
    closeBtn.style.top = "14px";
    closeBtn.style.right = "14px";
    closeBtn.textContent = "\u00d7";
    closeBtn.onclick = () => closeOverlay(mOverlay);

    const title = document.createElement("div");
    title.className = "ic-title";
    title.textContent = "iChess Coach v4";

    const devSec = document.createElement("div");
    devSec.className = "ic-credits-section";
    const devLbl = document.createElement("div");
    devLbl.className = "ic-credits-label";
    devLbl.textContent = "Developer";
    const devVal = document.createElement("div");
    devVal.className = "ic-credits-value";
    devVal.textContent = "ishatxt";
    devSec.appendChild(devLbl);
    devSec.appendChild(devVal);

    const commSec = document.createElement("div");
    commSec.className = "ic-credits-section";
    const commLbl = document.createElement("div");
    commLbl.className = "ic-credits-label";
    commLbl.textContent = "Community";
    const commLink = document.createElement("a");
    commLink.className = "ic-btn ic-btn-primary";
    commLink.href = "https://discord.gg/gVgn5Bn8d5";
    commLink.target = "_blank";
    commLink.rel = "noopener noreferrer";
    commLink.textContent = "Join Discord";
    commSec.appendChild(commLbl);
    commSec.appendChild(commLink);

    card.appendChild(closeBtn);
    card.appendChild(title);
    card.appendChild(devSec);
    card.appendChild(commSec);
    mOverlay.appendChild(card);

    mOverlay.addEventListener("click", (e) => {
      if (e.target === mOverlay) closeOverlay(mOverlay);
    });

    root.appendChild(mOverlay);
  }

  globalThis.IchessUI = {
    getRoot: ensureRoot,
    setTheme,
    clampPosition,
    showToast,
    showSubtitle,
    hideSubtitle,
    showCoachBubble,
    hideCoachBubble,
    notifyCoachAudioEnd,
    showUpdateBanner,
    createAccuracyWidget,
    removeAccuracyWidget,
    hasAccuracyWidget,
    toggleCoachMenu,
    COACH_NAMES,
    COACH_PFP_MAP,
  };
})();
