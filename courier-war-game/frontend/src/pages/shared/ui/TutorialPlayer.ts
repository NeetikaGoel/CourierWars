// The How To Play tutorial: a 30-second animated "video" drawn in SVG on a small isometric city.
// Six chapters: the two sides, riding to the flag, the radar, a hurdle and the reroute, abilities, the win.
// It plays with video-style controls (play/pause, seek bar, chapters) and stops itself when its panel closes.

import { emblemSvg } from "./Emblems";
import { iconSvg } from "./Icons";

const BOARD = 9;
const TILE_W = 26;
const TILE_H = 13;
const TOTAL_S = 30;

const CHAPTERS = [
  { at: 0, title: "Two sides, one city", line: "The Courier delivers. The Saboteur stops it." },
  { at: 5, title: "Ride to the flag", line: "Arrow keys steer. Beat the timer." },
  { at: 10, title: "Read the radar", line: "The Saboteur only sees the Courier at pings." },
  { at: 15, title: "Drop a hurdle", line: "Keys 1–5, then click a road ahead. Reroute!" },
  { at: 20, title: "Fire an ability", line: "Q boost · W shield · E reveal the safe route." },
  { at: 25, title: "Deliver or defend", line: "Flag reached: Courier wins. Time up: Saboteur wins." },
];

// the Courier's ride: [time s, x, y] on road centre lines
const RIDE: [number, number, number][] = [
  [0, 1.5, 7.5], [5, 1.5, 7.5], [7, 1.5, 4.5], [9, 4.5, 4.5], [10, 4.5, 4.5], [15, 4.5, 3.6],
  [16.2, 4.5, 3.6], [17.2, 4.5, 4.5], [20, 6.3, 4.5], [22, 7.5, 4.5], [25, 7.5, 2.4], [26.5, 7.5, 1.5], [30, 7.5, 1.5],
];

const ROADS = [1, 4, 7];

function iso(x: number, y: number, z = 0): [number, number] {
  return [(x - y) * TILE_W, (x + y) * TILE_H - z];
}

function pt(x: number, y: number, z = 0): string {
  const [px, py] = iso(x, y, z);
  return `${px.toFixed(1)},${py.toFixed(1)}`;
}

function quad(x0: number, y0: number, x1: number, y1: number, z = 0): string {
  return `${pt(x0, y0, z)} ${pt(x1, y0, z)} ${pt(x1, y1, z)} ${pt(x0, y1, z)}`;
}

function cityHtml(): string {
  const parts: string[] = [];

  parts.push(`<polygon points="${pt(0, BOARD, 0)} ${pt(BOARD, BOARD, 0)} ${pt(BOARD, BOARD, -10)} ${pt(0, BOARD, -10)}" fill="#3d4f33"/>`);
  parts.push(`<polygon points="${pt(BOARD, 0, 0)} ${pt(BOARD, BOARD, 0)} ${pt(BOARD, BOARD, -10)} ${pt(BOARD, 0, -10)}" fill="#33442b"/>`);
  parts.push(`<polygon points="${quad(0, 0, BOARD, BOARD)}" fill="#a9c28c"/>`);

  ROADS.forEach((r) => {
    parts.push(`<polygon points="${quad(r, 0, r + 1, BOARD)}" fill="#4d5664"/>`);
    parts.push(`<polygon points="${quad(0, r, BOARD, r + 1)}" fill="#4d5664"/>`);
  });

  ROADS.forEach((r) => {
    parts.push(`<polyline points="${pt(r + 0.5, 0)} ${pt(r + 0.5, BOARD)}" stroke="#e9eef3" stroke-width="0.9" stroke-dasharray="3 4" opacity="0.7" fill="none"/>`);
    parts.push(`<polyline points="${pt(0, r + 0.5)} ${pt(BOARD, r + 0.5)}" stroke="#e9eef3" stroke-width="0.9" stroke-dasharray="3 4" opacity="0.7" fill="none"/>`);
  });

  const palette = [["#f3dfaa", "#dcc58c", "#c4aa70"], ["#e07f5f", "#c4664b", "#a8513a"], ["#cfd6dd", "#b6c0ca", "#9aa6b2"], ["#9fc6ea", "#7fa9d2", "#6890ba"]];
  const cells: [number, number][] = [];

  for (let y = 0; y < BOARD; y += 1) {
    for (let x = 0; x < BOARD; x += 1) {
      if (!ROADS.includes(x) && !ROADS.includes(y)) cells.push([x, y]);
    }
  }

  cells
    .sort((a, b) => a[0] + a[1] - (b[0] + b[1]))
    .forEach(([x, y]) => {
      const seed = (x * 37 + y * 61) % 97;
      const central = x >= 2 && x <= 6 && y >= 2 && y <= 6;
      const height = central ? 22 + (seed % 26) : 8 + (seed % 14);
      const [top, right, left] = palette[central && seed % 3 === 0 ? 3 : seed % 3];
      const a = 0.14;
      const b = 0.86;

      if (x === 5 && y === 5) {
        parts.push(`<circle cx="${iso(x + 0.5, y + 0.5)[0]}" cy="${iso(x + 0.5, y + 0.5)[1] - 4}" r="7" fill="#3f8f4a"/>`);
        return;
      }

      parts.push(`<g>
        <polygon points="${pt(x + a, y + b)} ${pt(x + b, y + b)} ${pt(x + b, y + b, height)} ${pt(x + a, y + b, height)}" fill="${left}"/>
        <polygon points="${pt(x + b, y + a)} ${pt(x + b, y + b)} ${pt(x + b, y + b, height)} ${pt(x + b, y + a, height)}" fill="${right}"/>
        <polygon points="${quad(x + a, y + a, x + b, y + b, height)}" fill="${top}"/>
      </g>`);
    });

  return parts.join("");
}

function keyHtml(id: string, label: string): string {
  return `<kbd data-tut-key="${id}">${label}</kbd>`;
}

export function tutorialPlayerHtml(): string {
  const [ex, ey] = iso(7.5, 1.5);
  const [hx, hy] = iso(4.5, 3);
  const mainRoute = [[1.5, 7.5], [1.5, 4.5], [4.5, 4.5], [4.5, 1.5], [7.5, 1.5]].map(([x, y]) => pt(x, y)).join(" ");
  const safeRoute = [[7.5, 4.5], [7.5, 1.5]].map(([x, y]) => pt(x, y)).join(" ");

  return `
  <div class="tut" data-tut>
    <div class="tut-screen">
      <svg class="tut-svg" viewBox="-250 -60 500 330" role="img" aria-label="Animated tutorial">
        <defs>
          <radialGradient id="tut-glow"><stop offset="0" stop-color="#fff3cf" stop-opacity="0.9"/><stop offset="1" stop-color="#f2c46d" stop-opacity="0"/></radialGradient>
        </defs>
        <g class="tut-city">${cityHtml()}</g>
        <polyline class="tut-route" data-tut-route points="${mainRoute}" fill="none" stroke="#f2c46d" stroke-width="3" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"/>
        <polyline class="tut-safe" data-tut-safe points="${safeRoute}" fill="none" stroke="#46e0a4" stroke-width="3.4" stroke-dasharray="7 6" stroke-linecap="round"/>
        <rect class="tut-night" data-tut-night x="-260" y="-70" width="520" height="350" fill="#07061a"/>
        <g data-tut-pings></g>
        <g class="tut-flag" transform="translate(${ex} ${ey})">
          <ellipse rx="10" ry="5" fill="#ff4f7b" opacity="0.35"/>
          <path d="M0 0 V-26" stroke="#fff" stroke-width="2"/><path d="M0 -26 L16 -21 L0 -15 Z" fill="#ff4f7b"/>
        </g>
        <g class="tut-hurdle" data-tut-hurdle transform="translate(${hx} ${hy})">
          <g data-tut-hurdle-inner>
            <rect x="-15" y="-12" width="30" height="9" rx="2" fill="#ff4f7b" stroke="#fff" stroke-width="1.4"/>
            <path d="M-10 -12 l-4 9 M-2 -12 l-4 9 M6 -12 l-4 9 M14 -12 l-4 9" stroke="#fff" stroke-width="2"/>
            <path d="M-12 -3 V5 M12 -3 V5" stroke="#fff" stroke-width="2"/>
          </g>
        </g>
        <g data-tut-courier>
          <circle class="tut-shield" data-tut-shield r="15" fill="none" stroke="#5cc8ff" stroke-width="2.5"/>
          <circle r="12" fill="url(#tut-glow)" data-tut-boost/>
          <circle r="6.5" fill="#5cc8ff" stroke="#fff" stroke-width="2"/>
        </g>
        <g class="tut-banner" data-tut-banner transform="translate(0 40)">
          <rect x="-120" y="-26" width="240" height="52" rx="14" fill="#120f2e" stroke="#f2c46d" stroke-width="2"/>
          <text x="0" y="9" text-anchor="middle" fill="#ffe6ac" font-family="Cinzel, serif" font-size="24" font-weight="800">DELIVERED!</text>
        </g>
      </svg>

      <div class="tut-side tut-side-left" data-tut-crest="courier">${emblemSvg("courier", 62)}<b>Courier</b></div>
      <div class="tut-side tut-side-right" data-tut-crest="saboteur">${emblemSvg("saboteur", 62)}<b>Saboteur</b></div>
      <div class="tut-timer">${iconSvg("timer")}<b data-tut-timer>01:25</b></div>

      <div class="tut-caption">
        <strong data-tut-title>${CHAPTERS[0].title}</strong>
        <span data-tut-line>${CHAPTERS[0].line}</span>
      </div>

      <div class="tut-keys">
        ${keyHtml("arrows", "↑ → ↓ ←")}${keyHtml("1", "1")}${keyHtml("2", "2")}${keyHtml("3", "3")}${keyHtml("q", "Q")}${keyHtml("w", "W")}${keyHtml("e", "E")}
      </div>

      <button class="tut-big-play" type="button" data-tut-big-play aria-label="Play tutorial">${iconSvg("play")}</button>
    </div>

    <div class="tut-controls">
      <button class="tut-play" type="button" data-tut-play aria-label="Play">${iconSvg("play")}</button>
      <div class="tut-bar" data-tut-bar role="slider" aria-label="Tutorial position" aria-valuemin="0" aria-valuemax="${TOTAL_S}" tabindex="0">
        <span class="tut-bar-fill" data-tut-fill></span>
        ${CHAPTERS.map((chapter) => `<i style="left:${(chapter.at / TOTAL_S) * 100}%"></i>`).join("")}
      </div>
      <span class="tut-time" data-tut-time>0:00 / 0:30</span>
    </div>

    <div class="tut-chapters">
      ${CHAPTERS.map((chapter, index) => `<button type="button" data-tut-chapter="${index}"><b>${index + 1}</b>${chapter.title}</button>`).join("")}
    </div>
  </div>`;
}

function ridePosition(t: number): [number, number] {
  for (let index = 1; index < RIDE.length; index += 1) {
    const [t1, x1, y1] = RIDE[index];
    const [t0, x0, y0] = RIDE[index - 1];

    if (t <= t1) {
      const f = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
      return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
    }
  }

  const last = RIDE[RIDE.length - 1];
  return [last[1], last[2]];
}

function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function between(t: number, from: number, to: number): boolean {
  return t >= from && t < to;
}

// starts paused on the first frame; returns a stop function (also stops by itself once detached)
export function tutorialPlayerMount(container: HTMLElement): () => void {
  const root = container.querySelector<HTMLElement>("[data-tut]");
  if (!root) return () => undefined;

  const q = <T extends Element>(selector: string): T | null => root.querySelector<T>(selector);
  const courier = q<SVGGElement>("[data-tut-courier]");
  const pings = q<SVGGElement>("[data-tut-pings]");
  const fill = q<HTMLElement>("[data-tut-fill]");
  const playButton = q<HTMLButtonElement>("[data-tut-play]");
  const bar = q<HTMLElement>("[data-tut-bar]");
  let t = 0;
  let playing = false;
  let last = 0;
  let frame = 0;
  let chapterShown = -1;

  const render = (): void => {
    const [x, y] = ridePosition(t);
    const [px, py] = iso(x, y);
    courier?.setAttribute("transform", `translate(${px.toFixed(1)} ${py.toFixed(1)})`);

    const chapter = CHAPTERS.reduce((found, item, index) => (t >= item.at ? index : found), 0);
    if (chapter !== chapterShown) {
      chapterShown = chapter;
      const title = q<HTMLElement>("[data-tut-title]");
      const line = q<HTMLElement>("[data-tut-line]");
      if (title) title.textContent = CHAPTERS[chapter].title;
      if (line) line.textContent = CHAPTERS[chapter].line;
      root.querySelectorAll<HTMLElement>("[data-tut-chapter]").forEach((button) => {
        button.classList.toggle("is-on", Number(button.dataset.tutChapter) === chapter);
      });
      const caption = q<HTMLElement>(".tut-caption");
      caption?.classList.remove("is-new");
      void caption?.offsetWidth;
      caption?.classList.add("is-new");
    }

    root.classList.toggle("tut-intro", t < 5);
    root.classList.toggle("tut-radar", between(t, 10, 15));
    root.classList.toggle("tut-hurdle-on", t >= 15.3);
    root.classList.toggle("tut-route-on", between(t, 5, 15.3));
    root.classList.toggle("tut-safe-on", between(t, 23.3, 26.6));
    root.classList.toggle("tut-boosting", between(t, 20, 21.7));
    root.classList.toggle("tut-shielded", between(t, 21.7, 23.3));
    root.classList.toggle("tut-won", t >= 26.5);

    const keys: Record<string, boolean> = {
      arrows: between(t, 5, 10) || between(t, 16.2, 20),
      1: between(t, 15, 16.2),
      2: false,
      3: false,
      q: between(t, 20, 21.7),
      w: between(t, 21.7, 23.3),
      e: between(t, 23.3, 25),
    };
    Object.entries(keys).forEach(([key, on]) => q(`[data-tut-key="${key}"]`)?.classList.toggle("is-on", on));

    // radar pings: rings left where the Courier was, every 1.25 s
    if (pings) {
      const rings: string[] = [];
      if (between(t, 10, 15)) {
        for (let at = 10; at <= t; at += 1.25) {
          const age = t - at;
          if (age > 2.4) continue;
          const [rx, ry] = iso(...ridePosition(at));
          rings.push(`<circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${(6 + age * 14).toFixed(1)}" fill="none" stroke="#ff4f7b" stroke-width="2" opacity="${(1 - age / 2.4).toFixed(2)}"/><circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="4" fill="#ff4f7b" opacity="${(1 - age / 2.4).toFixed(2)}"/>`);
        }
      }
      pings.innerHTML = rings.join("");
    }

    const timer = q<HTMLElement>("[data-tut-timer]");
    if (timer) timer.textContent = `0${clockText(85 - Math.max(0, Math.min(t, 26.5) - 5))}`.slice(-5);

    if (fill) fill.style.width = `${(t / TOTAL_S) * 100}%`;
    bar?.setAttribute("aria-valuenow", t.toFixed(1));
    const time = q<HTMLElement>("[data-tut-time]");
    if (time) time.textContent = `${clockText(t)} / ${clockText(TOTAL_S)}`;
  };

  const tick = (now: number): void => {
    if (!root.isConnected) {
      playing = false;
      return;
    }

    if (playing) {
      t += Math.min(0.1, (now - last) / 1000);
      last = now;

      if (t >= TOTAL_S) {
        t = TOTAL_S;
        playingSet(false);
      }

      render();
      frame = requestAnimationFrame(tick);
    }
  };

  const playingSet = (on: boolean): void => {
    playing = on;
    root.classList.toggle("is-playing", on);
    if (playButton) {
      playButton.innerHTML = iconSvg(on ? "pause" : t >= TOTAL_S ? "replay" : "play");
      playButton.setAttribute("aria-label", on ? "Pause" : "Play");
    }

    if (on) {
      if (t >= TOTAL_S) t = 0;
      last = performance.now();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    }
  };

  const seek = (seconds: number): void => {
    t = Math.max(0, Math.min(TOTAL_S - 0.01, seconds));
    render();
    if (!playing) playingSet(true);
  };

  const onClick = (event: Event): void => {
    const target = event.target as HTMLElement;
    const chapterButton = target.closest<HTMLElement>("[data-tut-chapter]");

    if (chapterButton) {
      seek(CHAPTERS[Number(chapterButton.dataset.tutChapter)].at);
    } else if (target.closest("[data-tut-play]") || target.closest("[data-tut-big-play]") || target.closest(".tut-screen")) {
      playingSet(!playing);
    }
  };

  const onBar = (event: PointerEvent): void => {
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    seek(((event.clientX - rect.left) / rect.width) * TOTAL_S);
  };

  const onBarKey = (event: KeyboardEvent): void => {
    if (event.key === "ArrowRight") seek(t + 2);
    else if (event.key === "ArrowLeft") seek(t - 2);
    else return;
    event.preventDefault();
  };

  root.addEventListener("click", onClick);
  bar?.addEventListener("pointerdown", onBar);
  bar?.addEventListener("keydown", onBarKey);
  render();
  playingSet(true);

  return () => {
    playing = false;
    cancelAnimationFrame(frame);
    root.removeEventListener("click", onClick);
    bar?.removeEventListener("pointerdown", onBar);
    bar?.removeEventListener("keydown", onBarKey);
  };
}
