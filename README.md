# Courier War

**A real-time, two-player strategy game in the browser. One player rides a package across a living isometric city; the other reads a radar and blocks the route.**

Courier War was developed by Neetika Goel (Engineering Intern, Bingo Bash) as an internship project. It is a full-stack game: a TypeScript frontend with an isometric city renderer, a PHP 8 API that referees every move, MySQL for accounts and match history, and a separate in-memory cache server written in PHP.

## Contents

- [Highlights](#highlights)
- [How the game works](#how-the-game-works)
- [Game modes](#game-modes)
- [Player experience](#player-experience)
- [Run it locally](#run-it-locally)
- [How it is built](#how-it-is-built)
- [Repository layout](#repository-layout)
- [Tests](#tests)
- [Documentation](#documentation)
- [Status and known limits](#status-and-known-limits)

## Highlights

- **Asymmetric play.** Courier and Saboteur have different screens, controls and goals in the same match.
- **Server-authoritative rules.** One pure rules engine on the server decides every move, so both players always see the same match.
- **A new city every match.** Five city plans (Grid, Central Park, Lake, Ring Road, River) are generated and validated on the server.
- **Play alone or together.** You can play online against another player, against a server-side bot at three strengths, or in a practice run with no opponent.
- **Balanced difficulty.** Each level was tuned with bot-versus-bot simulation through the real rules engine.
- **Live tuning.** The frontend holds no game numbers. Timers, costs, cooldowns and limits come from `GET /api/v1/game/config`.

## How the game works

Players are matched by role preference and difficulty. One becomes the **Courier**, the other the **Saboteur**, and the match starts after a 5-second countdown.

- **Courier:** ride from the start to the red flag before the timer ends. Avenues, bridges and tunnels are fast; side streets are slower. Three abilities help: **Q** Speed Boost, **W** Shield, **E** Reveal Route. Hazards cost a life, and losing every life loses the match.
- **Saboteur:** you never see the Courier directly, only a **radar ping** every few seconds and a short trail. Spend energy on a deck of five hurdles to block, slow or hurt the Courier: **1** Road Block, **2** Traffic Jam, **3** Red Light, **4** Moving Barrier, **5** Closed Gate. You win by running out the clock or taking every life.

Difficulty changes more than the timer:

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Timer | 70 s | 85 s | 115 s |
| Courier route help | Safest route | Shortest route | None |
| Radar ping | every 2 s | every 2.5 s | every 3 s |
| Hurdle duration | ×0.8 | ×1.0 | ×1.3 |
| Saboteur energy refill | 6 / s | 7 / s | 8 / s |
| Hurdles active at once | 4 | 5 | 6 |
| Courier lives | 3 | 3 | 2 |

The full design is in [docs/game-design.md](docs/game-design.md); the exact rules are in [docs/gameplay-and-map.md](docs/gameplay-and-map.md).

## Game modes

| Mode | What it is |
| --- | --- |
| **Online** | A real opponent from the queue. If nobody turns up, the matchmaking screen offers the same match against a bot. |
| **Vs Bot** | A server-side bot takes the other side at Casual, Steady or Intense strength. Results count toward your bot record. |
| **Practice** | Learn a city and the controls with no opponent, with an optional custom time limit. |

## Player experience

- **Accounts:** register, log in or play as a guest. Sessions use refresh tokens with CSRF protection, and guests can choose "forget session".
- **Home:** choose a side, a city plan (each with a live animated preview, day or night), the mode and the difficulty. A briefing for the chosen role shows before you start.
- **Matchmaking:** a radar lobby with your card and the opponent's, queue counts, the expected wait, tips and the bot fallback.
- **Loading:** the chosen city assembles step by step as the real map, renderer and sprites load.
- **Match:** role-specific HUDs, hotkeys, cooldown bars, event notices, a minimap, night mode and traffic, draw offers and forfeit.
- **Result:** victory or defeat, delivery progress, lives, abilities, hurdles by type, Saboteur energy, and one-click rematch.
- **Profile:** player level and rank from experience points, win rate, streaks, average match time, per-role records, bot record by strength, ability and hurdle usage, and recent matches.

## Run it locally

**Full steps: [RUN.md](RUN.md).** You need PHP 8+ with `mysqli`, Node.js 22+ and MySQL 8+ (or MariaDB). On Windows you also need [Git for Windows](https://git-scm.com/download/win).

```bash
git clone https://github.com/NeetikaGoel/CourierWars.git
cd CourierWars
```

| Windows | Linux / macOS |
| --- | --- |
| Double-click `run-windows.cmd`, or run `.\run-windows.cmd` | `bash run-linux.sh` |

On the first run the script asks for your MySQL password and saves it in `courier-war-game/.env`, which is never committed. On Windows, Notepad opens for it. The script then does four things:

1. It checks the database and creates the tables.
2. It starts the cache server on port 8080.
3. It starts the PHP API on port 8000.
4. It opens the game at **<http://127.0.0.1:5173>**.

To play two players on one machine, use two browser windows (a normal one and a private one) and sign in as two players; guests are fine. Pick Courier in one window and Saboteur in the other, with the same difficulty. To play alone, choose **Vs Bot** or **Practice**.

The same run files also run checks and tests, for example `.\run-windows.cmd check` or `bash run-linux.sh test`. [RUN.md](RUN.md) lists every command, and [docs/run-and-check.md](docs/run-and-check.md) covers troubleshooting each service.

## How it is built

```mermaid
flowchart LR
    subgraph Browser["Browser (TypeScript)"]
        C["Courier screen"]
        S["Saboteur screen"]
    end
    C -- "moves, abilities, polling" --> V["Vite dev server :5173<br/>proxies /api"]
    S -- "hurdles, polling" --> V
    V --> API["PHP 8 API :8000<br/>router, controllers, services"]
    API --> E["MatchRulesEngine<br/>(all game rules)"]
    API --> B["MatchBotEngine<br/>(server-side bots)"]
    API <--> CS[("SimpleCachingServer :8080<br/>sessions, queues, maps, live matches")]
    API <--> DB[("MySQL<br/>users, stats, match history")]
```

- **Frontend** (`courier-war-game/frontend`): TypeScript 6 and Vite 8, with no UI framework. Pages are HTML templates with page-scoped CSS on a shared design system (`src/pages/shared/ui`). The match screen draws the isometric city renderer; the HUD is plain DOM.
- **Backend** (`courier-war-game/backend`): plain PHP 8 with its own router, controllers, validation and services. Every action runs through one pure rules engine (`MatchRulesEngine`). Bots play through the same engine.
- **Cache server** (`SimpleCachingServer`): a long-running PHP socket server that keeps keys in memory with a time-to-live and checks API keys. It holds sessions, matchmaking queues and live match state.
- **Database:** MySQL tables for users, per-user stats and match history.

More detail is in [docs/architecture.md](docs/architecture.md).

## Repository layout

```text
CourierWars/
├── README.md                 this page
├── RUN.md                    how to run the game, step by step
├── run-windows.cmd           Windows runner (double-click)
├── run-linux.sh              Linux/macOS runner
├── GUIDE.md                  map of every document and the order to read them
├── CLAUDE.md                 short project map for AI coding assistants
├── docs/                     reference docs, game design, learning notes
├── courier-war-game/         the game: frontend/, backend/, scripts/
├── SimpleCachingServer/      the in-memory cache server and its tests
├── courier-war-city-map/     the isometric city renderer and its assets (copied into the game)
└── courier-war-poc/          earlier standalone Phaser prototype (V1–V8)
```

## Tests

```bash
# from the repository root
(cd courier-war-game/frontend && npm test && npm run build)     # frontend tests, type check and build
(cd courier-war-game && php backend/tests/run.php)              # rules engine, bot, polling and timeout tests
(cd SimpleCachingServer/Project/Backend && vendor/bin/phpunit)  # cache server (after composer install)
(cd courier-war-game/frontend && npm run screenshots)           # plays real two-player matches end to end
```

The balance simulator (`backend/scripts/balance-simulate.php`) plays bot matches through the real rules engine. Test records and results are in [docs/development-and-testing.md](docs/development-and-testing.md).

## Documentation

Start with **[GUIDE.md](GUIDE.md)**. It lists every document, says what each one is for, and suggests a reading order for players, reviewers and developers.

| Document | Read it for |
| --- | --- |
| [docs/game-design.md](docs/game-design.md) | Roles, hurdles, abilities, difficulty, modes and match flow |
| [docs/gameplay-and-map.md](docs/gameplay-and-map.md) | Exact rules, where each value lives in code, balance tuning, map generation |
| [docs/architecture.md](docs/architecture.md) | Request flow, API routes, persistence and service boundaries |
| [RUN.md](RUN.md) | Which file and command to run on Windows or Linux |
| [docs/run-and-check.md](docs/run-and-check.md) | Checking each service by hand and fixing failures |
| [docs/development-and-testing.md](docs/development-and-testing.md) | Setup details, tests and verification records |
| [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md) | What is fixed, what is still open, what is not yet verified |
| [docs/notes/](docs/notes/README.md) | Working notes and plans written while building |

## Status and known limits

Version 1 is complete and playable end to end on a local machine.

- **Hosting:** local development only. There is no production deployment setup, and the development scripts use development keys and secrets.
- **Cache restarts:** the cache server keeps everything in memory, so restarting it ends live matches and sessions.
- **Audio and controls:** there is no sound, and keys cannot be remapped.

The full list is in [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md).
