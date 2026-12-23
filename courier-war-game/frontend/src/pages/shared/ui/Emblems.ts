// Crests for the two sides: dark enamel shields with a thin gold rim and engraved gold glyphs.
// Courier: a winged arrow on deep sapphire. Saboteur: a hooded figure with ruby eyes on deep
// crimson (the hooded figures of the game's artwork). Any role: a crown on deep violet.
// Plain SVG strings with ids unique per call, so several crests can share a page.

export type EmblemRole = "courier" | "saboteur" | "any";

const EMBLEM_COLORS: Record<EmblemRole, [string, string, string]> = {
  courier: ["#3f78c4", "#16336e", "#060f2a"],
  saboteur: ["#a82a48", "#520b23", "#16030c"],
  any: ["#2f6f86", "#123544", "#04121a"],
};

const EMBLEM_GLYPH: Record<EmblemRole, (id: string) => string> = {
  courier: (id) => `
    <g fill="url(#${id}-g)" stroke="#2a1a05" stroke-width="0.8" stroke-linejoin="round">
      <path d="M50 58 C42 50 33 48 24 50 C31 53 37 56 43 61 Z"/>
      <path d="M48 62 C38 57 28 57 19 61 C27 63 33 65 40 68 Z"/>
      <path d="M46 66 C37 65 29 67 22 72 C30 72 35 73 40 75 Z"/>
      <path d="M35 79 L38 82 L63 53 L67 58 L73 35 L52 42 L59 47 Z"/>
    </g>`,
  saboteur: (id) => `
    <path d="M50 33 C36 33 28 46 28 61 C28 73 32 83 36 91 L64 91 C68 83 72 73 72 61 C72 46 64 33 50 33 Z" fill="url(#${id}-g)" stroke="#2a1a05" stroke-width="0.8"/>
    <path d="M50 47 C42 47 38 55 38 63 C38 72 43 79 50 81 C57 79 62 72 62 63 C62 55 58 47 50 47 Z" fill="#0d0206"/>
    <ellipse cx="44" cy="63" rx="4" ry="1.8" fill="#ff3b3b" transform="rotate(12 44 63)"/>
    <ellipse cx="56" cy="63" rx="4" ry="1.8" fill="#ff3b3b" transform="rotate(-12 56 63)"/>
    <ellipse cx="50" cy="63" rx="12" ry="5" fill="#ff3b3b" opacity="0.14"/>`,
  any: (id) => `
    <path d="M28 70 L24 44 L38 55 L50 38 L62 55 L76 44 L72 70 Z" fill="url(#${id}-g)" stroke="#2a1a05" stroke-width="0.8" stroke-linejoin="round"/>
    <rect x="28" y="71" width="44" height="6" rx="1.5" fill="url(#${id}-g)" stroke="#2a1a05" stroke-width="0.8"/>`,
};

let emblemCounter = 0;

export function emblemSvg(role: string, size = 64, extraClass = ""): string {
  const key: EmblemRole = role === "courier" || role === "saboteur" ? role : "any";
  const [light, mid, dark] = EMBLEM_COLORS[key];
  const id = `cwe${(emblemCounter += 1)}`;

  return `<svg class="cw-emblem cw-emblem-${key} ${extraClass}" width="${size}" height="${Math.round(size * 1.12)}" viewBox="0 0 100 112" role="img" aria-label="${key === "any" ? "Any role" : key === "courier" ? "Courier" : "Saboteur"} crest">
    <defs>
      <radialGradient id="${id}-f" cx="0.35" cy="0.25" r="0.9"><stop offset="0" stop-color="${light}"/><stop offset="0.5" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
      <linearGradient id="${id}-g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#fff1c9"/><stop offset="0.45" stop-color="#e6b65c"/><stop offset="1" stop-color="#8a5f18"/></linearGradient>
    </defs>
    <path d="M50 12 L88 24 V56 C88 82 71 98 50 106 C29 98 12 82 12 56 V24 Z" fill="url(#${id}-f)" stroke="url(#${id}-g)" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M50 19 L82 29 V56 C82 78 68 92 50 99 C32 92 18 78 18 56 V29 Z" fill="none" stroke="rgba(33, 220, 255,0.35)" stroke-width="0.9"/>
    <path d="M18 29 L50 19 L82 29 V40 C64 33 36 33 18 40 Z" fill="rgba(255,255,255,0.06)"/>
    <path d="M50 1 L57 9 L50 17 L43 9 Z" fill="url(#${id}-g)" stroke="#2a1a05" stroke-width="0.8"/>
    ${EMBLEM_GLYPH[key](id)}
  </svg>`;
}

// the two players as people: crops of the player's own landing artwork (the hooded Courier with
// the glowing parcel, the hooded Saboteur at the laptop), used where the match introduces them
export function rolePortraitHtml(role: string): string {
  const side = role === "saboteur" ? "saboteur" : "courier";
  const label = side === "saboteur" ? "The Saboteur" : "The Courier";

  return `<span class="cw-portrait cw-portrait-${side}" role="img" aria-label="${label}"><i></i></span>`;
}
