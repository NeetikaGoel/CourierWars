// Royal crests for the two sides: a sapphire shield with a winged parcel for the Courier,
// a ruby shield with a masquerade mask for the Saboteur, and a violet one with a crown for "any role".
// Plain SVG strings with ids unique per call, so several crests can share a page.

export type EmblemRole = "courier" | "saboteur" | "any";

const EMBLEM_COLORS: Record<EmblemRole, [string, string, string]> = {
  courier: ["#bfeaff", "#3a8fe8", "#13205e"],
  saboteur: ["#ffc2d2", "#e0245e", "#3f0a26"],
  any: ["#e6d9ff", "#8a63ef", "#25145e"],
};

const EMBLEM_GLYPH: Record<EmblemRole, string> = {
  // a parcel with crossed straps and two swept wings
  courier: `
    <path d="M36 52 C26 47 17 48 12 55 C20 55 25 57 28 60 C22 61 18 64 16 69 C25 67 31 65 36 63 Z" fill="#fff6dc"/>
    <path d="M64 52 C74 47 83 48 88 55 C80 55 75 57 72 60 C78 61 82 64 84 69 C75 67 69 65 64 63 Z" fill="#fff6dc"/>
    <rect x="37" y="45" width="26" height="24" rx="3" fill="#ffe0a3" stroke="#8a5a14" stroke-width="1.6"/>
    <path d="M50 45 V69 M37 56 H63" stroke="#8a5a14" stroke-width="2.2"/>
    <circle cx="50" cy="56" r="3" fill="#c2412d"/>`,
  // a masquerade mask with a plume
  saboteur: `
    <path d="M20 55 C20 44 33 42 50 49 C67 42 80 44 80 55 C80 66 69 70 59 63 C55 60 45 60 41 63 C31 70 20 66 20 55 Z" fill="#fff0f4" stroke="#5a0d2c" stroke-width="1.6"/>
    <ellipse cx="36" cy="55" rx="7" ry="4.4" fill="#3f0a26"/>
    <ellipse cx="64" cy="55" rx="7" ry="4.4" fill="#3f0a26"/>
    <path d="M70 46 C74 36 82 31 90 30 C84 35 80 41 78 48 Z" fill="#ffd36b"/>`,
  // a crown
  any: `
    <path d="M28 66 L24 42 L38 53 L50 36 L62 53 L76 42 L72 66 Z" fill="#ffe08a" stroke="#7a5310" stroke-width="1.6" stroke-linejoin="round"/>
    <rect x="28" y="66" width="44" height="6" rx="2" fill="#f2c46d" stroke="#7a5310" stroke-width="1.4"/>
    <circle cx="50" cy="36" r="3" fill="#e0245e"/><circle cx="24" cy="42" r="2.6" fill="#3a8fe8"/><circle cx="76" cy="42" r="2.6" fill="#3a8fe8"/>`,
};

let emblemCounter = 0;

export function emblemSvg(role: string, size = 64, extraClass = ""): string {
  const key: EmblemRole = role === "courier" || role === "saboteur" ? role : "any";
  const [light, mid, dark] = EMBLEM_COLORS[key];
  const id = `cwe${(emblemCounter += 1)}`;

  return `<svg class="cw-emblem cw-emblem-${key} ${extraClass}" width="${size}" height="${Math.round(size * 1.12)}" viewBox="0 0 100 112" role="img" aria-label="${key === "any" ? "Any role" : key === "courier" ? "Courier" : "Saboteur"} crest">
    <defs>
      <linearGradient id="${id}-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="0.45" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
      <linearGradient id="${id}-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3cf"/><stop offset="0.5" stop-color="#f2c46d"/><stop offset="1" stop-color="#9a6b1c"/></linearGradient>
    </defs>
    <path d="M50 14 L88 26 V56 C88 82 71 98 50 106 C29 98 12 82 12 56 V26 Z" fill="url(#${id}-f)" stroke="url(#${id}-g)" stroke-width="4" stroke-linejoin="round"/>
    <path d="M50 21 L82 31 V56 C82 78 68 92 50 99 C32 92 18 78 18 56 V31 Z" fill="none" stroke="rgba(255,255,255,0.32)" stroke-width="1.2"/>
    <path d="M36 14 L33 3 L42 9 L50 0 L58 9 L67 3 L64 14 Z" fill="url(#${id}-g)" stroke="#7a5310" stroke-width="1"/>
    ${EMBLEM_GLYPH[key]}
  </svg>`;
}
