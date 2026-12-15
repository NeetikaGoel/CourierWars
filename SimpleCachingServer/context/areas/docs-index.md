# Existing narrative docs
`README.md` is in `Project/Backend/`. The author's notes moved to `docs/notes/cache-server/` at the repo root (index: `docs/notes/README.md`); commands in them still run from `Project/Backend/`.
Read only when the code + area files don't answer a "why/how" question. Status verified against source.

| File | What it is | Status |
|---|---|---|
| `README.md` | Overview, features, structure, usage | current-ish; check against code |
| `docs/notes/cache-server/newflowchart.md` | Request flow of the socket server | current |
| `docs/notes/cache-server/finalflow.md` | Long walkthrough of socket-server flow | current (verbose) |
| `docs/notes/cache-server/understanding.md` | Why server.php became a long-running socket server | current rationale |
| `docs/notes/cache-server/gracefulshutdown.md` | Shutdown concept notes | current, concept-level |
| `docs/notes/cache-server/run.md` | Start/stop/restart via `scripts/` | current |
| `docs/notes/cache-server/test.md` | Author's notes for writing unit tests | notes |
| `docs/notes/cache-server/TerminalRunGuide.md` | Large curl cookbook for every endpoint | usable; first line `cd` uses an old personal path |
| `docs/notes/cache-server/flowchart.md` | Flow for `php -S` built-in server | **outdated** |
| `docs/notes/cache-server/begin.md` | Initial planned structure (`bin/` scripts, etc.) | **outdated** |
| `../../simple_caching_server_requirements.txt` | Original requirements/spec | authoritative for intent |
