# Courier War

**A real-time, two-player strategy game in the browser. One player delivers a package across a generated city; the other predicts the route and blocks it.**

Courier War was developed by Neetika Goel (Engineering Intern, Bingo Bash) as an internship project. It is a full-stack game: a TypeScript + Phaser 4 frontend, a PHP 8 API that referees every move, MySQL for accounts and match history, and a separate in-memory cache server written in PHP.

| Courier | Saboteur |
| --- | --- |
| ![Courier match screen](docs/screenshots/11-courier-match.jpg) | ![Saboteur match screen](docs/screenshots/13-saboteur-match.jpg) |

## Contents

- [How the game works](#how-the-game-works)
- [Screenshots](#screenshots)
- [What is in version 1](#what-is-in-version-1)
- [Run it locally](#run-it-locally)
- [How it is built](#how-it-is-built)
- [Repository layout](#repository-layout)
- [Tests](#tests)
- [Documentation](#documentation)
- [Status and known limits](#status-and-known-limits)

## How the game works

Two players are matched by difficulty. One becomes the **Courier**, the other the **Saboteur**, and a 60 to 80 second match starts after a 5-second countdown.

- **Courier:** walk from the start marker to the delivery point before time runs out. Avenues, bridges and tunnels are fast; side streets and shortcuts are slower. Three abilities help: **Q** Speed Boost, **W** Shield, **E** Reveal Route. Hazards cost a life, and losing every life loses the match.
- **Saboteur:** you never see the Courier directly, only a **radar ping** every few seconds and a short trail. Spend energy on a deck of five hurdles (**1** Road Block, **2** Traffic Jam, **3** Red Light, **4** Moving Barrier, **5** Closed Gate) to block, slow or hurt the Courier. Run out the clock or take every life to win.

Difficulty changes more than the timer. It also changes the Courier's route help, the radar interval, hurdle strength, energy refill and lives. Each level was tuned with bot-versus-bot simulation so both sides win about half the time.

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Timer | 60 s | 70 s | 80 s |
| Courier route help | Safest route | Shortest route | None |
| Radar ping | 2.5 s | 3 s | 4 s |
| Hurdle strength | ×0.8 | ×1.0 | ×1.3 |
| Courier lives | 3 | 3 | 2 |

The full design is in [docs/game-design.md](docs/game-design.md); the exact rules are in [docs/gameplay-and-map.md](docs/gameplay-and-map.md).

## Screenshots

All screenshots come from two real two-player matches on a local stack: one won by the Courier, one by the Saboteur. They are captured by `npm run screenshots` (see [Tests](#tests)).

| | |
| --- | --- |
| ![Landing page](docs/screenshots/01-landing.jpg) **Landing:** log in, register or play as a guest | ![Guest sign-in](docs/screenshots/04-guest.jpg) **Guest sign-in:** play without an account |
| ![Login](docs/screenshots/02-login.jpg) **Login** | ![Register](docs/screenshots/03-register.jpg) **Register** |
| ![Home and match setup](docs/screenshots/05-home-setup.jpg) **Home:** role, difficulty (live values from the server), career stats | ![How to play](docs/screenshots/06-how-to-play.jpg) **How to play:** every number comes from the game config API |
| ![Player stats](docs/screenshots/07-player-stats.jpg) **Stats:** wins, losses and recent matches | ![Matchmaking](docs/screenshots/08-waiting.jpg) **Matchmaking:** players waiting per difficulty |
| ![Loading](docs/screenshots/09-loading.jpg) **Loading:** both players load the city map | ![Countdown](docs/screenshots/10-courier-countdown.jpg) **Countdown:** the timer starts only after 5-4-3-2-1-GO |
| ![Courier view](docs/screenshots/11-courier-match.jpg) **Courier:** route help, nearby hurdles, abilities on Q/W/E | ![Hurdle preview](docs/screenshots/12-saboteur-hurdle-preview.jpg) **Saboteur:** hurdle footprint preview, energy, radar |
| ![Saboteur view](docs/screenshots/13-saboteur-match.jpg) **Saboteur:** active hurdles, overview minimap, deck on keys 1-5 | ![Courier wins](docs/screenshots/14-result-courier-wins.jpg) **Courier wins:** the package was delivered (Courier's screen) |
| ![Saboteur wins](docs/screenshots/15-result-saboteur-wins.jpg) **Saboteur wins:** the timer ran out (Saboteur's screen) | |

## What is in version 1

- Accounts: register, login, guest play, refresh-token sessions with CSRF protection, and "forget guest session".
- Matchmaking by role preference (Courier, Saboteur or Any) and difficulty, with live queue counts and cancel.
- A new 96 × 96 isometric city for every match, generated and validated on the server.
- Server-authoritative gameplay: paced movement, five hurdle types with footprints and placement rules, three Courier abilities, lives, radar pings, energy, cooldowns, draw offers and forfeit.
- Courier and Saboteur match screens: role-specific HUDs, hotkeys, cooldown bars, event notices, a minimap and the start countdown.
- Result screen, career stats and the last 10 matches on the profile, all stored in MySQL.
- No hardcoded game numbers in the frontend: timers, costs, cooldowns and limits are read from `GET /api/v1/game/config`.
- Features and Settings show "coming soon".

## Run it locally

**Full steps: [RUN.md](RUN.md).** You need PHP 8+ with `mysqli`, Node.js 22+ and MySQL 8+ (or MariaDB); on Windows also [Git for Windows](https://git-scm.com/download/win).

```bash
git clone https://github.com/NeetikaGoel/CourierWars.git
cd CourierWars
```

| Windows | Linux / macOS |
| --- | --- |
| Double-click **`run-windows.cmd`**, or run `.\run-windows.cmd` | `bash run-linux.sh` |

On the first run it asks for your MySQL password (on Windows, Notepad opens for it) and saves it in `courier-war-game/.env`, which is never committed. It then checks the database and creates the tables, starts the cache server (port 8080) and the PHP API (port 8000), and opens the game at **<http://127.0.0.1:5173>**. On Linux it first offers to install anything missing.

To play, open two browser windows (a normal one and a private one), sign in as two players (guests are fine), pick Courier in one and Saboteur in the other with the same difficulty, and press **Start Match**.

The same files also run checks and tests, for example `.\run-windows.cmd check` or `bash run-linux.sh test`; [RUN.md](RUN.md) lists every command. To troubleshoot a service, see [docs/run-and-check.md](docs/run-and-check.md).

## How it is built

```mermaid
flowchart LR
    subgraph Browser["Browser (TypeScript + Phaser 4)"]
        C["Courier screen"]
        S["Saboteur screen"]
    end
    C -- "moves, abilities, polling" --> V["Vite dev server :5173<br/>proxies /api"]
    S -- "hurdles, polling" --> V
    V --> API["PHP 8 API :8000<br/>router, controllers, services"]
    API --> E["MatchRulesEngine<br/>(all game rules)"]
    API <--> CS[("SimpleCachingServer :8080<br/>sessions, queues, maps, live matches")]
    API <--> DB[("MySQL<br/>users, stats, match history")]
```

- **Frontend** (`courier-war-game/frontend`): TypeScript 6, Vite 8 and Phaser 4, with no UI framework. Pages are HTML templates and page CSS. Phaser renders the isometric map, and the HUD is plain DOM.
- **Backend** (`courier-war-game/backend`): plain PHP 8 with its own router, controllers, validation and services. Every action runs through one pure rules engine (`MatchRulesEngine`), so the server decides every move and both players see the same match.
- **Cache server** (`SimpleCachingServer`): a long-running PHP socket server that stores keys in memory with a TTL and checks API keys. It holds sessions, matchmaking queues and live match state.
- **Database:** MySQL tables for users, per-user stats and match history.

More: [docs/architecture.md](docs/architecture.md).

## Repository layout

```text
CourierWars/
├── README.md                 this page
├── RUN.md                    how to run the game, step by step
├── run-windows.cmd           Windows runner (double-click)
├── run-linux.sh              Linux/macOS runner
├── GUIDE.md                  map of every document and the order to read them
├── CLAUDE.md                 short project map for AI coding assistants
├── docs/                     reference docs, game design, screenshots, learning notes
│   ├── screenshots/
│   └── notes/                working notes written while building the project
├── courier-war-game/         the game: frontend/, backend/, scripts/
├── SimpleCachingServer/      the in-memory cache server and its tests
├── courier-war-city-map/     isometric city map preview with its own SVG assets (not in the game yet)
└── courier-war-poc/          earlier standalone Phaser prototype (V1–V8)
```

## Tests

```bash
# from the repository root
(cd courier-war-game/frontend && npm test && npm run build)     # frontend tests, type check and build
(cd courier-war-game && php backend/tests/run.php)              # rules engine, polling and timeout tests
(cd SimpleCachingServer/Project/Backend && vendor/bin/phpunit)  # cache server (after composer install)
(cd courier-war-game/frontend && npm run screenshots)           # plays two real matches, refreshes docs/screenshots
```

The balance simulator (`backend/scripts/balance-simulate.php`) plays bot matches through the real rules engine. Test records and results: [docs/development-and-testing.md](docs/development-and-testing.md).

## Documentation

Start with **[GUIDE.md](GUIDE.md)**. It lists every document, says what each one is for, and suggests a reading order for players, reviewers and developers.

| Document | Read it for |
| --- | --- |
| [docs/game-design.md](docs/game-design.md) | The game design: roles, hurdles, abilities, difficulty, match flow |
| [docs/gameplay-and-map.md](docs/gameplay-and-map.md) | Exact rules, where each value lives in code, balance tuning, map generation |
| [docs/architecture.md](docs/architecture.md) | Request flow, API routes, persistence and service boundaries |
| [RUN.md](RUN.md) | Which file and command to run on Windows or Linux, step by step |
| [docs/run-and-check.md](docs/run-and-check.md) | Checking each service by hand and fixing failures |
| [docs/development-and-testing.md](docs/development-and-testing.md) | Setup details, tests and verification records |
| [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md) | What is fixed, what is still open, what is not yet verified |
| [docs/notes/](docs/notes/README.md) | Working notes and plans written while building |
| [courier-war-city-map/](courier-war-city-map/README.md) | Playable isometric courier-versus-saboteur run: five city plans, arrow-key courier on the road grid, city traffic, the game's five hurdles (bot or second player) and abilities, with its own assets (open `index.html`) |

## Status and known limits

Version 1 is complete and playable end to end on a local machine.

- **Hosting:** local development only. There is no production deployment setup, and the dev scripts use development keys and secrets.
- **Cache restarts:** the cache server keeps everything in memory, so restarting it ends live matches and sessions.

The full list is in [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md).
