/**
 * Deterministic fake "screenshots" for the preview and for mock capture on
 * desktop. These are self-contained SVGs (encoded as data URIs) drawn to look
 * like captured third-party app windows, complete with a cursor marker and a
 * highlight ring on the element being discussed. No network, no binary assets.
 */

export interface GeneratedImage {
  dataUrl: string;
  width: number;
  height: number;
}

export type SceneKey =
  | "pricing"
  | "pricing_annual"
  | "checkout"
  | "settings"
  | "dashboard"
  | "modal";

interface SceneConfig {
  title: string;
  url: string;
  accent: string;
  nav: string[];
  heading: string;
  cards: { label: string; value: string }[];
}

const SCENES: Record<SceneKey, SceneConfig> = {
  pricing: {
    title: "Acme — Pricing",
    url: "app.acme.io/pricing",
    accent: "#6366f1",
    nav: ["Home", "Features", "Pricing", "Docs", "Account"],
    heading: "Choose your plan",
    cards: [
      { label: "Starter", value: "$0/mo" },
      { label: "Pro", value: "$29/mo" },
      { label: "Team", value: "$99/mo" },
    ],
  },
  pricing_annual: {
    title: "Acme — Pricing",
    url: "app.acme.io/pricing",
    accent: "#6366f1",
    nav: ["Home", "Features", "Pricing", "Docs", "Account"],
    heading: "Choose your plan — Annual",
    cards: [
      { label: "Starter", value: "$0/mo" },
      { label: "Pro", value: "$29/mo" },
      { label: "Team", value: "$99/mo" },
    ],
  },
  checkout: {
    title: "Acme — Checkout",
    url: "app.acme.io/checkout",
    accent: "#0ea5e9",
    nav: ["Cart", "Shipping", "Payment", "Review"],
    heading: "Payment details",
    cards: [
      { label: "Subtotal", value: "$58.00" },
      { label: "Tax", value: "$4.93" },
      { label: "Total", value: "$62.93" },
    ],
  },
  settings: {
    title: "Acme — Settings",
    url: "app.acme.io/settings",
    accent: "#10b981",
    nav: ["Profile", "Team", "Billing", "Notifications", "Security"],
    heading: "Notification settings",
    cards: [
      { label: "Email", value: "On" },
      { label: "Push", value: "Off" },
      { label: "SMS", value: "Off" },
    ],
  },
  dashboard: {
    title: "Acme — Dashboard",
    url: "app.acme.io/dashboard",
    accent: "#f59e0b",
    nav: ["Overview", "Reports", "Customers", "Settings"],
    heading: "This week",
    cards: [
      { label: "Revenue", value: "$12.4k" },
      { label: "Signups", value: "318" },
      { label: "Churn", value: "2.1%" },
    ],
  },
  modal: {
    title: "Acme — Confirm",
    url: "app.acme.io/team",
    accent: "#ef4444",
    nav: ["Overview", "Team", "Settings"],
    heading: "Remove member?",
    cards: [
      { label: "Member", value: "J. Diaz" },
      { label: "Role", value: "Admin" },
      { label: "Access", value: "Full" },
    ],
  },
}

export interface Highlight {
  /** 0..1 rect within the 1280x800 frame. */
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface ScreenshotOptions {
  highlight?: Highlight;
  cursor?: { normalizedX: number; normalizedY: number };
  crop?: boolean;
  badge?: string;
}

const W = 1280;
const H = 800;

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function cursorMarker(nx: number, ny: number): string {
  const x = Math.round(nx * W);
  const y = Math.round(ny * H);
  return `
    <g transform="translate(${x},${y})">
      <path d="M0 0 L0 20 L5 15 L9 24 L12 22 L8 14 L15 14 Z"
        fill="#111827" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>
    </g>`;
}

function highlightRing(h: Highlight, accent: string): string {
  const x = Math.round(h.x * W);
  const y = Math.round(h.y * H);
  const w = Math.round(h.w * W);
  const hh = Math.round(h.h * H);
  const label = h.label
    ? `<g transform="translate(${x},${y - 26})">
         <rect width="${Math.max(120, h.label.length * 8)}" height="20" rx="6" fill="${accent}"/>
         <text x="10" y="14" font-family="ui-sans-serif,system-ui" font-size="12" fill="#ffffff">${esc(h.label)}</text>
       </g>`
    : "";
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="10" fill="${accent}" fill-opacity="0.12"
      stroke="${accent}" stroke-width="3"/>
    ${label}`;
}

function buildSvg(scene: SceneConfig, opts: ScreenshotOptions): string {
  const cardW = 300;
  const gap = 40;
  const startX = 300;
  const cardsSvg = scene.cards
    .map((card, i) => {
      const x = startX + i * (cardW + gap);
      const featured = i === 1;
      return `
      <g transform="translate(${x},260)">
        <rect width="${cardW}" height="360" rx="16" fill="#ffffff"
          stroke="${featured ? scene.accent : "#e5e7eb"}" stroke-width="${featured ? 3 : 1.5}"/>
        <text x="28" y="56" font-family="ui-sans-serif,system-ui" font-size="20" font-weight="600" fill="#111827">${esc(card.label)}</text>
        <text x="28" y="120" font-family="ui-sans-serif,system-ui" font-size="40" font-weight="700" fill="#111827">${esc(card.value)}</text>
        <rect x="28" y="160" width="244" height="12" rx="6" fill="#f1f5f9"/>
        <rect x="28" y="188" width="200" height="12" rx="6" fill="#f1f5f9"/>
        <rect x="28" y="216" width="220" height="12" rx="6" fill="#f1f5f9"/>
        <rect x="28" y="292" width="244" height="44" rx="10" fill="${featured ? scene.accent : "#eef2ff"}"/>
        <text x="150" y="320" text-anchor="middle" font-family="ui-sans-serif,system-ui" font-size="15" font-weight="600" fill="${featured ? "#ffffff" : scene.accent}">Choose</text>
      </g>`;
    })
    .join("");

  const navSvg = scene.nav
    .map(
      (item, i) =>
        `<text x="40" y="${140 + i * 44}" font-family="ui-sans-serif,system-ui" font-size="15" fill="${i === 2 ? scene.accent : "#64748b"}" font-weight="${i === 2 ? 600 : 400}">${esc(item)}</text>`,
    )
    .join("");

  const badge = opts.badge
    ? `<g transform="translate(${W - 220},24)">
         <rect width="196" height="30" rx="15" fill="#111827" fill-opacity="0.85"/>
         <circle cx="20" cy="15" r="5" fill="#ef4444"/>
         <text x="34" y="20" font-family="ui-sans-serif,system-ui" font-size="13" fill="#ffffff">${esc(opts.badge)}</text>
       </g>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#f8fafc"/>
    <rect x="0" y="0" width="${W}" height="56" fill="#ffffff" stroke="#e5e7eb" stroke-width="1"/>
    <circle cx="28" cy="28" r="6" fill="#ff5f57"/>
    <circle cx="50" cy="28" r="6" fill="#febc2e"/>
    <circle cx="72" cy="28" r="6" fill="#28c840"/>
    <rect x="120" y="16" width="${W - 320}" height="26" rx="13" fill="#f1f5f9"/>
    <text x="140" y="33" font-family="ui-sans-serif,system-ui" font-size="13" fill="#94a3b8">${esc(scene.url)}</text>
    <rect x="0" y="56" width="240" height="${H - 56}" fill="#ffffff" stroke="#e5e7eb" stroke-width="1"/>
    <text x="40" y="96" font-family="ui-sans-serif,system-ui" font-size="18" font-weight="700" fill="#111827">Acme</text>
    ${navSvg}
    <text x="300" y="150" font-family="ui-sans-serif,system-ui" font-size="34" font-weight="700" fill="#0f172a">${esc(scene.heading)}</text>
    <g transform="translate(300,186)">
      <rect width="120" height="36" rx="18" fill="${scene.accent}"/>
      <text x="60" y="23" text-anchor="middle" font-family="ui-sans-serif,system-ui" font-size="13" font-weight="600" fill="#ffffff">Monthly</text>
      <rect x="130" width="120" height="36" rx="18" fill="#e2e8f0"/>
      <text x="190" y="23" text-anchor="middle" font-family="ui-sans-serif,system-ui" font-size="13" font-weight="600" fill="#64748b">Annual</text>
    </g>
    ${cardsSvg}
    ${opts.highlight ? highlightRing(opts.highlight, scene.accent) : ""}
    ${badge}
    ${opts.cursor ? cursorMarker(opts.cursor.normalizedX, opts.cursor.normalizedY) : ""}
  </svg>`;
}

export function generateScreenshot(
  scene: SceneKey,
  opts: ScreenshotOptions = {},
): GeneratedImage {
  const svg = buildSvg(SCENES[scene], opts);
  const dataUrl = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return { dataUrl, width: W, height: H };
}
