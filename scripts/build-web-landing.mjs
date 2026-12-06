import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = join(process.cwd(), 'dist');
const INDEX_PATH = join(DIST_DIR, 'index.html');
const APP_PATH = join(DIST_DIR, 'app.html');
const HTACCESS_PATH = join(DIST_DIR, '.htaccess');
const REDIRECTS_PATH = join(DIST_DIR, '_redirects');

const LANDING_MARKER = '<!-- NEMIPAY_LANDING_PAGE -->';
const APP_ROUTE_SHIM =
  "<script id=\"nemipay-app-shim\">if(/^\\/app(\\.html)?\\/?$/.test(window.location.pathname)){window.history.replaceState(null,'','/');}</script>";

function buildAppHtml(sourceHtml) {
  const cleaned = sourceHtml
    .replace(
      /\s*<script>if\(window\.location\.pathname==='\/app\.html'\)\{window\.history\.replaceState\(null,'','\/'\);}<\/script>/g,
      ''
    )
    .replace(/\s*<script id="nemipay-app-shim">[\s\S]*?<\/script>/g, '');

  if (cleaned.includes('<head>')) {
    return cleaned.replace('<head>', `<head>\n    ${APP_ROUTE_SHIM}`);
  }
  return `${APP_ROUTE_SHIM}\n${cleaned}`;
}

function buildLandingHtml() {
  return `<!doctype html>
<html lang="es">
  ${LANDING_MARKER}
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NemiPay — POS móvil y cobros CoDi® al instante sin comisiones</title>
    <meta
      name="description"
      content="NemiPay permite a cualquier negocio en México cobrar con CoDi sin pagar comisiones, dividir cuentas, administrar su POS y escuchar confirmaciones de pago por voz."
    />
    <link rel="icon" href="/favicon.ico" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
      rel="stylesheet"
    />
    <script>
      if (window.self !== window.top) {
        window.location.replace('/app.html?demo=1');
      }
    </script>
    <style>
      :root {
        --primary: #7200d9;
        --primary-light: #941eff;
        --primary-dark: #5600a8;
        --lavender: #f3e9ff;
        --lavender-soft: #faf7ff;
        --lavender-border: #dcc7fa;
        --bg: #ffffff;
        --surface: #f8f7fb;
        --surface-secondary: #f4f2f7;
        --border: #e8e5ef;
        --text-primary: #17152f;
        --text-secondary: #625c70;
        --text-muted: #817b91;
        --success: #16a36a;
        --success-light: #e6f7ef;
        --midnight: #131126;
        --midnight-card: #1c1936;
        --midnight-border: rgba(220, 199, 250, 0.16);
      }

      * {
        box-sizing: border-box;
      }

      html {
        scroll-behavior: smooth;
      }

      body {
        margin: 0;
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        color: var(--text-primary);
        background: var(--bg);
        line-height: 1.55;
        -webkit-font-smoothing: antialiased;
        overflow-x: hidden;
      }

      a {
        color: inherit;
        text-decoration: none;
      }

      .container {
        width: 100%;
        max-width: 1220px;
        margin: 0 auto;
        padding: 0 24px;
      }

      /* Ambient Hero Backdrop */
      .hero-backdrop {
        position: relative;
        background:
          radial-gradient(680px circle at 14% 12%, rgba(148, 30, 255, 0.12), transparent 60%),
          radial-gradient(620px circle at 84% 26%, rgba(114, 0, 217, 0.14), transparent 62%),
          linear-gradient(180deg, #ffffff 0%, #faf7ff 65%, #ffffff 100%);
      }

      .hero-backdrop::before {
        content: '';
        position: absolute;
        inset: 0;
        background-image: radial-gradient(rgba(114, 0, 217, 0.09) 1px, transparent 1px);
        background-size: 26px 26px;
        mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.65), transparent 85%);
        -webkit-mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.65), transparent 85%);
        pointer-events: none;
      }

      /* Navbar */
      .navbar {
        position: sticky;
        top: 0;
        z-index: 30;
        background: rgba(255, 255, 255, 0.82);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-bottom: 1px solid rgba(232, 229, 239, 0.85);
      }

      .navbar-inner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        min-height: 72px;
      }

      .brand {
        display: inline-flex;
        align-items: center;
        gap: 11px;
        font-weight: 800;
        font-size: 19px;
        letter-spacing: -0.03em;
      }

      .brand-mark {
        width: 38px;
        height: 38px;
        border-radius: 12px;
        background: linear-gradient(135deg, var(--primary-light), var(--primary-dark));
        color: #fff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow:
          0 10px 22px rgba(114, 0, 217, 0.28),
          inset 0 1px 0 rgba(255, 255, 255, 0.28);
      }

      .nav-center {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .nav-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        font-family: inherit;
        font-weight: 700;
        font-size: 14px;
        padding: 10px 18px;
        border-radius: 999px;
        border: 1px solid transparent;
        cursor: pointer;
        transition:
          transform 0.16s ease,
          box-shadow 0.16s ease,
          background-color 0.16s ease,
          border-color 0.16s ease,
          color 0.16s ease;
        white-space: nowrap;
      }

      .btn:hover {
        transform: translateY(-1px);
      }

      .btn:active {
        transform: translateY(0);
      }

      .btn-primary {
        background: linear-gradient(135deg, var(--primary-light) 0%, var(--primary) 55%, var(--primary-dark) 100%);
        color: #ffffff;
        box-shadow:
          0 10px 24px rgba(114, 0, 217, 0.28),
          inset 0 1px 0 rgba(255, 255, 255, 0.22);
      }

      .btn-primary:hover {
        box-shadow:
          0 16px 32px rgba(114, 0, 217, 0.36),
          inset 0 1px 0 rgba(255, 255, 255, 0.28);
      }

      .btn-outline {
        background: rgba(255, 255, 255, 0.92);
        color: var(--text-primary);
        border-color: var(--border);
        box-shadow: 0 2px 6px rgba(23, 21, 47, 0.04);
      }

      .btn-outline:hover {
        border-color: var(--lavender-border);
        background: var(--lavender-soft);
        color: var(--primary-dark);
      }

      .btn-ghost {
        background: transparent;
        color: var(--text-secondary);
        font-weight: 600;
        padding: 8px 14px;
      }

      .btn-ghost:hover {
        color: var(--primary);
        background: var(--lavender-soft);
      }

      .btn-dark {
        background: #ffffff;
        color: var(--text-primary);
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.25);
      }

      .btn-dark:hover {
        background: var(--lavender);
        color: var(--primary-dark);
      }

      /* Hero */
      .hero {
        position: relative;
        z-index: 1;
        padding: 52px 0 68px;
      }

      .hero-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.12fr) minmax(340px, 430px);
        gap: 52px;
        align-items: center;
      }

      .eyebrow-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        margin-bottom: 22px;
      }

      .pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 6px 14px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.92);
        border: 1px solid var(--lavender-border);
        color: var(--primary);
        font-size: 13px;
        font-weight: 700;
        box-shadow: 0 4px 14px rgba(114, 0, 217, 0.08);
      }

      .pill-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--success);
        box-shadow: 0 0 0 4px rgba(22, 163, 106, 0.18);
      }

      .pill-muted {
        font-size: 12px;
        font-weight: 600;
        color: var(--text-secondary);
        background: var(--surface-secondary);
        border: 1px solid var(--border);
        padding: 6px 12px;
        border-radius: 999px;
      }

      h1 {
        margin: 0 0 20px;
        font-size: clamp(36px, 4.7vw, 56px);
        line-height: 1.07;
        letter-spacing: -0.04em;
        font-weight: 800;
        color: var(--text-primary);
      }

      .accent-text {
        background: linear-gradient(125deg, var(--primary-light) 0%, var(--primary) 55%, #4b0096 100%);
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
      }

      .hero-lead {
        margin: 0 0 28px;
        font-size: 17.5px;
        line-height: 1.65;
        color: var(--text-secondary);
        max-width: 580px;
      }

      .hero-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin-bottom: 28px;
      }

      .hero-actions .btn {
        padding: 13px 22px;
        font-size: 15px;
      }

      /* Metrics Row */
      .metrics-row {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
        margin-bottom: 24px;
      }

      .metric-box {
        background: rgba(255, 255, 255, 0.85);
        border: 1px solid var(--border);
        border-radius: 16px;
        padding: 14px 16px;
        box-shadow: 0 4px 14px rgba(23, 21, 47, 0.03);
      }

      .metric-value {
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.03em;
        color: var(--text-primary);
      }

      .metric-value span {
        color: var(--primary);
      }

      .metric-label {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--text-muted);
        margin-top: 2px;
      }

      /* Demo Credentials Card */
      .demo-card {
        background: rgba(255, 255, 255, 0.94);
        border: 1px solid var(--lavender-border);
        border-radius: 22px;
        padding: 18px 20px;
        display: grid;
        gap: 12px;
        box-shadow:
          0 14px 34px rgba(114, 0, 217, 0.08),
          inset 0 1px 0 #ffffff;
      }

      .demo-card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .demo-card-title {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 14px;
        font-weight: 700;
        color: var(--text-primary);
      }

      .demo-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 700;
        color: var(--success);
        background: var(--success-light);
        padding: 4px 10px;
        border-radius: 999px;
      }

      .demo-creds {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }

      .cred-chip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 9px 12px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }

      .cred-chip strong {
        color: var(--text-primary);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 13px;
      }

      .copy-btn {
        border: 1px solid var(--border);
        background: #ffffff;
        color: var(--primary);
        border-radius: 8px;
        padding: 5px 8px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        transition: background-color 0.15s ease, border-color 0.15s ease;
      }

      .copy-btn:hover {
        background: var(--lavender);
        border-color: var(--lavender-border);
      }

      .demo-note {
        margin: 0;
        font-size: 13px;
        color: var(--text-muted);
      }

      /* Phone Mockup (preserved intact) */
      .phone-column {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 14px;
      }

      .phone-glow {
        position: absolute;
        width: 360px;
        height: 520px;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -52%);
        background: radial-gradient(circle, rgba(148, 30, 255, 0.24) 0%, rgba(114, 0, 217, 0.08) 48%, transparent 72%);
        filter: blur(28px);
        pointer-events: none;
        z-index: 0;
      }

      .phone-shell {
        position: relative;
        z-index: 1;
        width: 390px;
        max-width: 100%;
        padding: 14px;
        border-radius: 48px;
        background: linear-gradient(160deg, #272343 0%, #17152f 100%);
        box-shadow:
          0 32px 70px rgba(23, 21, 47, 0.24),
          0 16px 40px rgba(114, 0, 217, 0.2),
          inset 0 0 0 2px rgba(255, 255, 255, 0.14);
      }

      .phone-island {
        position: absolute;
        top: 22px;
        left: 50%;
        transform: translateX(-50%);
        width: 108px;
        height: 24px;
        border-radius: 999px;
        background: #0f0e1c;
        z-index: 5;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        padding-right: 10px;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
        pointer-events: none;
      }

      .phone-camera {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: radial-gradient(circle at 35% 35%, #5b7cff, #17152f 70%);
      }

      .phone-screen {
        position: relative;
        width: 100%;
        height: 750px;
        border-radius: 36px;
        overflow: hidden;
        background: #ffffff;
      }

      .phone-screen iframe {
        width: 100%;
        height: 100%;
        border: 0;
        display: block;
        background: #ffffff;
      }

      .phone-controls {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 10px;
      }

      /* Business Strip */
      .strip {
        padding: 22px 0;
        border-top: 1px solid var(--border);
        border-bottom: 1px solid var(--border);
        background: var(--surface);
      }

      .strip-inner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 16px;
      }

      .strip-label {
        font-size: 13px;
        font-weight: 700;
        color: var(--text-muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .strip-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .biz-pill {
        background: #ffffff;
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 6px 14px;
        font-size: 13px;
        font-weight: 600;
        color: var(--text-secondary);
      }

      /* Sections */
      .section {
        padding: 80px 0;
      }

      .section-surface {
        background: var(--surface);
        border-top: 1px solid var(--border);
        border-bottom: 1px solid var(--border);
      }

      .section-head {
        max-width: 680px;
        margin-bottom: 42px;
      }

      .section-kicker {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.09em;
        color: var(--primary);
        background: var(--lavender);
        padding: 5px 12px;
        border-radius: 999px;
        margin-bottom: 14px;
      }

      .section-title {
        margin: 0 0 12px;
        font-size: clamp(28px, 3.4vw, 40px);
        line-height: 1.14;
        letter-spacing: -0.03em;
        font-weight: 800;
      }

      .section-subtitle {
        margin: 0;
        font-size: 16.5px;
        color: var(--text-secondary);
      }

      /* Bento Grid */
      .bento-grid {
        display: grid;
        grid-template-columns: repeat(12, minmax(0, 1fr));
        gap: 20px;
      }

      .bento-card {
        background: #ffffff;
        border: 1px solid var(--border);
        border-radius: 26px;
        padding: 28px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 20px;
        transition:
          transform 0.18s ease,
          border-color 0.18s ease,
          box-shadow 0.18s ease;
      }

      .bento-card:hover {
        transform: translateY(-2px);
        border-color: var(--lavender-border);
        box-shadow: 0 18px 40px rgba(114, 0, 217, 0.08);
      }

      .span-7 {
        grid-column: span 7;
      }

      .span-5 {
        grid-column: span 5;
      }

      .span-6 {
        grid-column: span 6;
      }

      .span-12 {
        grid-column: span 12;
      }

      .bento-accent {
        background: linear-gradient(145deg, #1b1638 0%, #3b0b7a 58%, #7200d9 100%);
        color: #ffffff;
        border-color: rgba(220, 199, 250, 0.25);
        box-shadow: 0 22px 46px rgba(86, 0, 168, 0.22);
      }

      .bento-accent:hover {
        border-color: rgba(220, 199, 250, 0.45);
        box-shadow: 0 26px 54px rgba(86, 0, 168, 0.3);
      }

      .bento-accent p {
        color: rgba(243, 233, 255, 0.84) !important;
      }

      .bento-icon {
        width: 46px;
        height: 46px;
        border-radius: 14px;
        background: var(--lavender);
        color: var(--primary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 14px;
      }

      .bento-accent .bento-icon {
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.2);
      }

      .bento-card h3 {
        margin: 0 0 8px;
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.02em;
      }

      .bento-card p {
        margin: 0;
        font-size: 14.5px;
        color: var(--text-secondary);
      }

      /* Mini UI Widgets inside Bento */
      .mini-pos {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 18px;
        padding: 14px;
        display: grid;
        gap: 10px;
      }

      .mini-pos-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: #ffffff;
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 10px 14px;
        font-size: 13.5px;
      }

      .mini-pos-row strong {
        color: var(--text-primary);
      }

      .mini-price {
        font-weight: 800;
        color: var(--primary);
      }

      .mini-pos-total {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        border-radius: 12px;
        background: var(--lavender);
        color: var(--primary-dark);
        font-weight: 800;
        font-size: 14px;
      }

      .voice-bubble {
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 18px;
        padding: 16px;
        backdrop-filter: blur(8px);
      }

      .voice-quote {
        font-size: 15px;
        font-weight: 700;
        color: #ffffff;
        margin-bottom: 12px;
      }

      .wave-bars {
        display: flex;
        align-items: center;
        gap: 5px;
        height: 28px;
      }

      .wave-bars span {
        display: block;
        width: 4px;
        border-radius: 999px;
        background: #e9d5ff;
      }

      .mode-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .mode-pill {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--primary);
        background: var(--lavender-soft);
        border: 1px solid var(--lavender-border);
        padding: 6px 12px;
        border-radius: 999px;
      }

      .mini-bars {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        align-items: end;
        gap: 8px;
        height: 82px;
        padding: 12px 14px;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 16px;
      }

      .mini-bars span {
        display: block;
        border-radius: 8px 8px 4px 4px;
        background: linear-gradient(180deg, var(--primary-light), var(--primary));
      }

      .mini-bars span.muted {
        background: var(--lavender-border);
      }

      .multitenant-row {
        display: grid;
        grid-template-columns: 1.2fr 1fr;
        gap: 24px;
        align-items: center;
      }

      .clabe-preview {
        background: var(--lavender-soft);
        border: 1px solid var(--lavender-border);
        border-radius: 18px;
        padding: 16px 18px;
        display: grid;
        gap: 8px;
      }

      .clabe-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12.5px;
        font-weight: 700;
        color: var(--primary-dark);
      }

      .clabe-status {
        color: var(--success);
        background: var(--success-light);
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11.5px;
      }

      .clabe-digits {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 15px;
        font-weight: 700;
        letter-spacing: 0.06em;
        color: var(--text-primary);
      }

      /* Timeline Steps */
      .steps-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 18px;
        position: relative;
      }

      .step-card {
        background: #ffffff;
        border: 1px solid var(--border);
        border-radius: 22px;
        padding: 24px 20px;
        position: relative;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
      }

      .step-card:hover {
        border-color: var(--lavender-border);
        box-shadow: 0 14px 30px rgba(114, 0, 217, 0.07);
      }

      .step-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 16px;
      }

      .step-num {
        font-size: 12px;
        font-weight: 800;
        color: var(--primary);
        background: var(--lavender);
        padding: 4px 10px;
        border-radius: 999px;
      }

      .step-icon {
        color: var(--primary);
      }

      .step-card h4 {
        margin: 0 0 8px;
        font-size: 16px;
        font-weight: 800;
        letter-spacing: -0.01em;
      }

      .step-card p {
        margin: 0;
        font-size: 13.5px;
        color: var(--text-secondary);
      }

      /* Dark Security & Architecture Showcase */
      .dark-band {
        background:
          radial-gradient(640px circle at 15% 15%, rgba(148, 30, 255, 0.22), transparent 55%),
          radial-gradient(540px circle at 88% 82%, rgba(114, 0, 217, 0.24), transparent 60%),
          var(--midnight);
        color: #ffffff;
        padding: 84px 0;
      }

      .dark-band .section-kicker {
        background: rgba(148, 30, 255, 0.22);
        color: #e9d5ff;
        border: 1px solid rgba(220, 199, 250, 0.25);
      }

      .dark-band .section-subtitle {
        color: rgba(232, 229, 239, 0.78);
      }

      .security-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 18px;
      }

      .sec-card {
        background: rgba(28, 25, 54, 0.84);
        border: 1px solid var(--midnight-border);
        border-radius: 22px;
        padding: 24px 20px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .sec-icon {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        background: rgba(148, 30, 255, 0.2);
        color: #e9d5ff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .sec-card h4 {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }

      .sec-card p {
        margin: 0;
        font-size: 13.5px;
        color: rgba(232, 229, 239, 0.74);
      }

      .stack-bar {
        margin-top: 34px;
        padding-top: 28px;
        border-top: 1px solid var(--midnight-border);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
      }

      .stack-list {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }

      .stack-pill {
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid var(--midnight-border);
        border-radius: 999px;
        padding: 8px 14px;
        font-size: 13px;
        font-weight: 600;
        color: #f3e9ff;
      }

      /* Bottom CTA */
      .cta-section {
        padding: 72px 0;
      }

      .cta-box {
        background: linear-gradient(135deg, #faf7ff 0%, #f3e9ff 100%);
        border: 1px solid var(--lavender-border);
        border-radius: 28px;
        padding: 44px 40px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 24px;
      }

      .cta-box h2 {
        margin: 0 0 8px;
        font-size: clamp(24px, 3vw, 32px);
        font-weight: 800;
        letter-spacing: -0.03em;
      }

      .cta-box p {
        margin: 0;
        color: var(--text-secondary);
        max-width: 560px;
      }

      .cta-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }

      /* Footer */
      footer {
        padding: 40px 0 52px;
        border-top: 1px solid var(--border);
        background: var(--bg);
      }

      .footer-inner {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 24px;
      }

      .footer-author {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .footer-author strong {
        font-size: 15px;
        font-weight: 800;
        color: var(--text-primary);
        letter-spacing: -0.01em;
      }

      .footer-author span {
        font-size: 13.5px;
        color: var(--text-muted);
      }

      .footer-links {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }

      .footer-link {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        font-weight: 700;
        color: var(--primary-dark);
        background: var(--lavender-soft);
        border: 1px solid var(--lavender-border);
        padding: 8px 14px;
        border-radius: 999px;
        transition: background-color 0.15s ease, transform 0.15s ease;
      }

      .footer-link:hover {
        background: var(--lavender);
        transform: translateY(-1px);
      }

      @media (max-width: 1024px) {
        .hero-grid {
          grid-template-columns: 1fr;
          gap: 40px;
        }
        .span-7,
        .span-5,
        .span-6 {
          grid-column: span 12;
        }
        .multitenant-row {
          grid-template-columns: 1fr;
        }
        .steps-grid,
        .security-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .nav-center {
          display: none;
        }
      }

      @media (max-width: 640px) {
        .metrics-row,
        .demo-creds,
        .steps-grid,
        .security-grid {
          grid-template-columns: 1fr;
        }
        .cta-box {
          padding: 28px 22px;
        }
        .phone-screen {
          height: 640px;
        }
      }
    </style>
  </head>
  <body>
    <header class="navbar">
      <div class="container navbar-inner">
        <a class="brand" href="#">
          <span class="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1.5"></rect>
              <rect x="14" y="3" width="7" height="7" rx="1.5"></rect>
              <rect x="3" y="14" width="7" height="7" rx="1.5"></rect>
              <path d="M14 14h3v3h-3z"></path>
              <path d="M20 14v7h-6"></path>
            </svg>
          </span>
          <span>NemiPay</span>
        </a>

        <nav class="nav-center" aria-label="Secciones">
          <a class="btn btn-ghost" href="#funciones">Producto</a>
          <a class="btn btn-ghost" href="#flujo">Cómo funciona</a>
          <a class="btn btn-ghost" href="#seguridad">Seguridad</a>
        </nav>

        <div class="nav-actions">
          <a
            class="btn btn-outline"
            href="https://github.com/abyzay/nemipay"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"></path>
            </svg>
            <span>GitHub</span>
          </a>
          <a class="btn btn-primary" href="/app.html">Abrir app</a>
        </div>
      </div>
    </header>

    <div class="hero-backdrop">
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <div class="eyebrow-row">
              <span class="pill">
                <span class="pill-dot"></span>
                <span>0% comisiones · CoDi® en tiempo real</span>
              </span>
              <span class="pill-muted">Hackatón México · Pey API</span>
            </div>

            <h1>
              Cobra con <span class="accent-text">CoDi® en segundos</span> desde tu celular.
            </h1>

            <p class="hero-lead">
              <strong>NemiPay</strong> convierte cualquier teléfono en un punto de venta moderno para negocios en México: genera códigos QR CoDi al instante, divide cuentas entre varios clientes, recibe confirmación por voz en español y liquida directo a tu CLABE sin terminales ni rentas mensuales.
            </p>

            <div class="hero-actions">
              <a class="btn btn-primary" href="/app.html">
                <span>Abrir en pantalla completa</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M5 12h14"></path>
                  <path d="m12 5 7 7-7 7"></path>
                </svg>
              </a>
              <a
                class="btn btn-outline"
                href="https://github.com/abyzay/nemipay"
                target="_blank"
                rel="noopener noreferrer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"></path>
                </svg>
                <span>Ver código en GitHub</span>
              </a>
            </div>

            <div class="metrics-row">
              <div class="metric-box">
                <div class="metric-value"><span>0%</span> comisión</div>
                <div class="metric-label">Sin renta ni terminal física</div>
              </div>
              <div class="metric-box">
                <div class="metric-value"><span>En vivo</span> + voz</div>
                <div class="metric-label">Webhook firmado y es-MX</div>
              </div>
              <div class="metric-box">
                <div class="metric-value"><span>CLABE</span> directa</div>
                <div class="metric-label">Multitenancy vía Pey API</div>
              </div>
            </div>

            <div class="demo-card">
              <div class="demo-card-header">
                <span class="demo-card-title">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--primary)">
                    <rect width="14" height="20" x="5" y="2" rx="2" ry="2"></rect>
                    <path d="M12 18h.01"></path>
                  </svg>
                  <span>Prueba la app interactiva aquí mismo</span>
                </span>
                <span class="demo-badge">Interactiva en el teléfono →</span>
              </div>

              <div class="demo-creds">
                <div class="cred-chip">
                  <span>Correo<br /><strong>demo@nemipay.mx</strong></span>
                  <button type="button" class="copy-btn" data-copy="demo@nemipay.mx">Copiar</button>
                </div>
                <div class="cred-chip">
                  <span>Contraseña<br /><strong>12345678</strong></span>
                  <button type="button" class="copy-btn" data-copy="12345678">Copiar</button>
                </div>
              </div>

              <p class="demo-note">
                Inicia sesión con la cuenta demo o crea tu propia cuenta y conecta tu API Key y Webhook de Pey en el asistente de 6 pasos en <strong>Perfil → Iniciar configuración</strong>.
              </p>
            </div>
          </div>

          <div class="phone-column">
            <div class="phone-glow" aria-hidden="true"></div>
            <div class="phone-shell">
              <div class="phone-island" aria-hidden="true">
                <span class="phone-camera"></span>
              </div>
              <div class="phone-screen">
                <iframe
                  id="nemipay-demo-frame"
                  src="/app.html?demo=1"
                  title="Demo interactiva de NemiPay"
                  allow="clipboard-write; microphone"
                ></iframe>
              </div>
            </div>

            <div class="phone-controls">
              <button type="button" class="btn btn-outline" id="reload-demo-btn">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
                  <path d="M3 3v5h5"></path>
                </svg>
                <span>Reiniciar demo</span>
              </button>
              <a class="btn btn-ghost" href="/app.html" target="_blank" rel="noopener noreferrer">
                <span>Abrir en pestaña nueva</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M15 3h6v6"></path>
                  <path d="M10 14 21 3"></path>
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                </svg>
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="strip">
      <div class="container strip-inner">
        <span class="strip-label">Pensado para negocios reales en México</span>
        <div class="strip-pills">
          <span class="biz-pill">Taquerías</span>
          <span class="biz-pill">Puestos en tianguis</span>
          <span class="biz-pill">Cafeterías</span>
          <span class="biz-pill">Abarrotes</span>
          <span class="biz-pill">Estéticas</span>
          <span class="biz-pill">Comercios locales</span>
        </div>
      </div>
    </div>

    <main>
      <section id="funciones" class="section">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Producto</div>
            <h2 class="section-title">Todo lo que necesitas para cobrar y vender más rápido</h2>
            <p class="section-subtitle">
              Sin dictar cuentas, sin desconfiar de capturas de pantalla y sin perder tiempo haciendo cuentas a mano.
            </p>
          </div>

          <div class="bento-grid">
            <article class="bento-card span-7">
              <div>
                <div class="bento-icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"></path>
                    <path d="M3 6h18"></path>
                    <path d="M16 10a4 4 0 0 1-8 0"></path>
                  </svg>
                </div>
                <h3>Punto de Venta (POS) y Cobro Rápido</h3>
                <p>
                  Usa el teclado tipo calculadora para cobrar montos libres o selecciona productos de tu catálogo por categoría con fotos comprimidas automáticamente a WebP desde tu cámara o galería.
                </p>
              </div>
              <div class="mini-pos" aria-hidden="true">
                <div class="mini-pos-row">
                  <span><strong>3× Tacos al pastor</strong> · Tacos</span>
                  <span class="mini-price">$75.00</span>
                </div>
                <div class="mini-pos-row">
                  <span><strong>1× Agua de horchata</strong> · Bebidas</span>
                  <span class="mini-price">$25.00</span>
                </div>
                <div class="mini-pos-total">
                  <span>Total calculado en servidor</span>
                  <span>$100.00 MXN → QR CoDi</span>
                </div>
              </div>
            </article>

            <article class="bento-card bento-accent span-5">
              <div>
                <div class="bento-icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
                  </svg>
                </div>
                <h3>Aviso instantáneo por voz</h3>
                <p>
                  Mientras cobras, la pantalla se mantiene despierta y en cuanto Banxico confirma el pago, NemiPay emite el comprobante y anuncia el monto en español (es-MX) para que no sueltes lo que haces.
                </p>
              </div>
              <div class="voice-bubble" aria-hidden="true">
                <div class="voice-quote">“Pago recibido por cien pesos”</div>
                <div class="wave-bars">
                  <span style="height: 10px"></span>
                  <span style="height: 22px"></span>
                  <span style="height: 15px"></span>
                  <span style="height: 26px"></span>
                  <span style="height: 18px"></span>
                  <span style="height: 24px"></span>
                  <span style="height: 12px"></span>
                  <span style="height: 20px"></span>
                  <span style="height: 14px"></span>
                  <span style="height: 25px"></span>
                  <span style="height: 16px"></span>
                  <span style="height: 9px"></span>
                </div>
              </div>
            </article>

            <article class="bento-card span-6">
              <div>
                <div class="bento-icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                  </svg>
                </div>
                <h3>Dividir la cuenta sin estrés</h3>
                <p>
                  Divide cuentas grupales hasta para 4 personas. Cada integrante recibe su propio QR CoDi y ves en vivo cuánto se ha cobrado y cuánto falta por liquidar.
                </p>
              </div>
              <div class="mode-pills">
                <span class="mode-pill">Equitativa</span>
                <span class="mode-pill">Personalizada por monto</span>
                <span class="mode-pill">Abonos libres</span>
              </div>
            </article>

            <article class="bento-card span-6">
              <div>
                <div class="bento-icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 3v18h18"></path>
                    <path d="M18 17V9"></path>
                    <path d="M13 17V5"></path>
                    <path d="M8 17v-3"></path>
                  </svg>
                </div>
                <h3>Movimientos, Inicio y Reportes</h3>
                <p>
                  Revisa tus ventas del día al instante, filtra tu historial por estado y analiza gráficas por rango de fechas para saber cómo crece tu negocio.
                </p>
              </div>
              <div class="mini-bars" aria-hidden="true">
                <span class="muted" style="height: 36%"></span>
                <span class="muted" style="height: 52%"></span>
                <span style="height: 64%"></span>
                <span class="muted" style="height: 48%"></span>
                <span style="height: 78%"></span>
                <span style="height: 92%"></span>
                <span style="height: 100%"></span>
              </div>
            </article>

            <article class="bento-card span-12">
              <div class="multitenant-row">
                <div>
                  <div class="bento-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <rect width="20" height="14" x="2" y="5" rx="2"></rect>
                      <line x1="2" x2="22" y1="10" y2="10"></line>
                    </svg>
                  </div>
                  <h3>Multitenancy BYOK: cada negocio conecta su propia cuenta de Pey</h3>
                  <p>
                    Cada comercio crea su cuenta y conecta su propia API Key y su URL de Webhook única (<code>.../pey-webhook/wh_&lt;token&gt;</code>) desde el asistente de 6 pasos en <strong>Perfil</strong>, cifradas en reposo con <strong>AES-256-GCM</strong>. Además, puede registrar opcionalmente una CLABE dedicada de 18 dígitos vía <code>/bank-account</code>.
                  </p>
                </div>
                <div class="clabe-preview" aria-hidden="true">
                  <div class="clabe-top">
                    <span>Asistente Pey · 6 pasos</span>
                    <span class="clabe-status">BYOK Activo</span>
                  </div>
                  <div class="clabe-digits">Webhook único por comercio</div>
                  <div style="font-size: 12.5px; color: var(--text-secondary)">
                    Credenciales cifradas AES-256-GCM + CLABE directa opcional
                  </div>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section id="flujo" class="section section-surface">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Cómo funciona</div>
            <h2 class="section-title">De la orden al comprobante en 4 pasos</h2>
            <p class="section-subtitle">
              Verificación en tiempo real con webhook criptográfico y reconciliación automática en segundo plano para que ningún cobro se pierda.
            </p>
          </div>

          <div class="steps-grid">
            <div class="step-card">
              <div class="step-top">
                <span class="step-num">PASO 01</span>
                <svg class="step-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="16" height="20" x="4" y="2" rx="2"></rect>
                  <line x1="8" x2="16" y1="6" y2="6"></line>
                  <line x1="8" x2="16" y1="14" y2="14"></line>
                </svg>
              </div>
              <h4>Arma el pedido o monto</h4>
              <p>Escribe el total en Cobro rápido o toca productos en tu POS móvil.</p>
            </div>

            <div class="step-card">
              <div class="step-top">
                <span class="step-num">PASO 02</span>
                <svg class="step-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="5" height="5" x="3" y="3" rx="1"></rect>
                  <rect width="5" height="5" x="16" y="3" rx="1"></rect>
                  <rect width="5" height="5" x="3" y="16" rx="1"></rect>
                  <path d="M21 16h-3a2 2 0 0 0-2 2v3"></path>
                </svg>
              </div>
              <h4>Servidor genera QR CoDi</h4>
              <p>Una Edge Function valida precios en BD y solicita el QR a Pey con las credenciales cifradas del comercio.</p>
            </div>

            <div class="step-card">
              <div class="step-top">
                <span class="step-num">PASO 03</span>
                <svg class="step-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"></path>
                  <path d="m9 12 2 2 4-4"></path>
                </svg>
              </div>
              <h4>Cliente escanea y paga</h4>
              <p>Escanea con la app de su banco en México y aprueba el cobro sin comisiones.</p>
            </div>

            <div class="step-card">
              <div class="step-top">
                <span class="step-num">PASO 04</span>
                <svg class="step-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path>
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>
                </svg>
              </div>
              <h4>Aviso en vivo y por voz</h4>
              <p>Webhook firmado + Supabase Realtime actualizan tu pantalla y anuncian el pago.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="seguridad" class="dark-band">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Seguridad &amp; Arquitectura</div>
            <h2 class="section-title">Simple por fuera. Blindado por dentro.</h2>
            <p class="section-subtitle">
              Construido con principios estrictos de integridad financiera, aislamiento multitenant y verificación criptográfica.
            </p>
          </div>

          <div class="security-grid">
            <div class="sec-card">
              <div class="sec-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
              </div>
              <h4>Precios en servidor</h4>
              <p>NemiPay jamás confía en el monto enviado por el teléfono; las Edge Functions recalculan cada pedido directo desde PostgreSQL.</p>
            </div>

            <div class="sec-card">
              <div class="sec-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"></path>
                  <path d="m9 12 2 2 4-4"></path>
                </svg>
              </div>
              <h4>Standard Webhooks</h4>
              <p>Verificación HMAC-SHA256 con ventana de tiempo, idempotencia en <code>webhook_events</code> y reconciliación automática con <code>pg_cron</code>.</p>
            </div>

            <div class="sec-card">
              <div class="sec-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                  <path d="M3 5v14a9 3 0 0 0 18 0V5"></path>
                  <path d="M3 12a9 3 0 0 0 18 0"></path>
                </svg>
              </div>
              <h4>Row Level Security</h4>
              <p>Aislamiento estricto por comercio en todas las tablas y buckets de fotos. Ningún usuario puede leer ni alterar cuentas ajenas.</p>
            </div>

            <div class="sec-card">
              <div class="sec-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"></path>
                </svg>
              </div>
              <h4>Llaves de idempotencia</h4>
              <p>Cada cobro se protege con llaves únicas y control de frecuencia en servidor, evitando cargos duplicados ante reintentos o fallos de red.</p>
            </div>
          </div>

          <div class="stack-bar">
            <div class="stack-list" aria-label="Stack tecnológico">
              <span class="stack-pill">Expo + React Native + Expo Router</span>
              <span class="stack-pill">Supabase · PostgreSQL · RLS · Realtime</span>
              <span class="stack-pill">Deno Edge Functions</span>
              <span class="stack-pill">Pey CoDi® API</span>
            </div>
            <a
              class="btn btn-dark"
              href="https://github.com/abyzay/nemipay"
              target="_blank"
              rel="noopener noreferrer"
            >
              Explorar repositorio ↗
            </a>
          </div>
        </div>
      </section>

      <section class="cta-section">
        <div class="container">
          <div class="cta-box">
            <div>
              <h2>¿Listo para probar NemiPay?</h2>
              <p>
                Abre la aplicación en pantalla completa o revisa toda la arquitectura, migraciones SQL y pruebas automatizadas en GitHub.
              </p>
            </div>
            <div class="cta-actions">
              <a class="btn btn-primary" href="/app.html">Abrir app completa</a>
              <a
                class="btn btn-outline"
                href="https://github.com/abyzay/nemipay"
                target="_blank"
                rel="noopener noreferrer"
              >
                github.com/abyzay/nemipay
              </a>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer>
      <div class="container footer-inner">
        <div class="footer-author">
          <strong>Creado por AVISAI SANCHEZ MORALES</strong>
          <span>NemiPay · Proyecto participante en Hackatón México · Integración CoDi® con Pey</span>
        </div>

        <div class="footer-links">
          <a class="footer-link" href="mailto:abyzay@gmail.com">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect width="20" height="16" x="2" y="4" rx="2"></rect>
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
            </svg>
            <span>abyzay@gmail.com</span>
          </a>
          <a
            class="footer-link"
            href="https://github.com/abyzay/nemipay"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"></path>
            </svg>
            <span>GitHub</span>
          </a>
          <a
            class="footer-link"
            href="https://hackatonmexico.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Hackatón México</span>
          </a>
          <a
            class="footer-link"
            href="https://pey.build"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Pey API</span>
          </a>
        </div>
      </div>
    </footer>

    <script>
      (function () {
        var reloadBtn = document.getElementById('reload-demo-btn');
        var frame = document.getElementById('nemipay-demo-frame');
        if (reloadBtn && frame) {
          reloadBtn.addEventListener('click', function () {
            frame.setAttribute('src', '/app.html?demo=1&t=' + Date.now());
          });
        }

        var copyButtons = document.querySelectorAll('.copy-btn');
        copyButtons.forEach(function (btn) {
          btn.addEventListener('click', function () {
            var value = btn.getAttribute('data-copy');
            if (!value || !navigator.clipboard) return;
            navigator.clipboard.writeText(value).then(function () {
              var original = btn.textContent;
              btn.textContent = '¡Copiado!';
              setTimeout(function () {
                btn.textContent = original;
              }, 1600);
            });
          });
        });
      })();
    </script>
  </body>
</html>
`;
}

function buildHtaccess() {
  return `Options -MultiViews
RewriteEngine On
RewriteBase /

# Mantener la landing en /
RewriteRule ^$ /index.html [L]

# Servir archivos y carpetas reales tal cual
RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]

# Cualquier ruta profunda de Expo Router cae en app.html
RewriteRule . /app.html [L]
`;
}

function buildNetlifyRedirects() {
  return `/ /index.html 200
/* /app.html 200
`;
}

function main() {
  if (!existsSync(DIST_DIR)) {
    throw new Error('No existe la carpeta dist/. Ejecuta primero: npm run build:web');
  }

  let expoHtmlSource = null;
  if (existsSync(INDEX_PATH)) {
    const currentIndex = readFileSync(INDEX_PATH, 'utf8');
    if (!currentIndex.includes(LANDING_MARKER)) {
      expoHtmlSource = currentIndex;
    }
  }

  if (!expoHtmlSource && existsSync(APP_PATH)) {
    expoHtmlSource = readFileSync(APP_PATH, 'utf8');
  }

  if (!expoHtmlSource) {
    throw new Error('No se encontró el index.html original de Expo en dist/.');
  }

  writeFileSync(APP_PATH, buildAppHtml(expoHtmlSource), 'utf8');
  writeFileSync(INDEX_PATH, buildLandingHtml(), 'utf8');
  writeFileSync(HTACCESS_PATH, buildHtaccess(), 'utf8');
  writeFileSync(REDIRECTS_PATH, buildNetlifyRedirects(), 'utf8');

  console.log('Landing generada en dist/index.html y app Expo preservada en dist/app.html');
}

main();
