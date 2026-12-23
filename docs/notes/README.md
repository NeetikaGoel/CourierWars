# Learning notes

These are the working notes written while building Courier War and the cache server: what each part does, why an approach was chosen, and the plans made along the way. They were written while learning, so some describe an earlier stage of the project.

For how the project works **now**, read the reference docs in [../](../) first (start with the [guide](../../GUIDE.md)). Use these notes for the reasoning behind the code.

Status:

- **current**: matches today's code.
- **background**: the ideas still apply, but check details against the code.
- **historical**: written before the feature was built; kept for the record.

## Courier War backend

| Note | Topic | Status | Moved from |
| --- | --- | --- | --- |
| [auth-jwt-csrf.md](game-backend/auth-jwt-csrf.md) | JWT cookies, CSRF tokens and the role of each auth config/class file | background | `courier-war-game/backend/auth/auth.md` |
| [http-layer.md](game-backend/http-layer.md) | Why the `http/` request/response/router classes exist and what each does | background | `courier-war-game/backend/http/how.md` |
| [cache-client-files.md](game-backend/cache-client-files.md) | Helper files added around the cache-server client | background | `courier-war-game/backend/cache/cache.md` |
| [database-types.md](game-backend/database-types.md) | MySQL integer sizes, InnoDB and which stats are derived instead of stored | background | `courier-war-game/backend/schema/extra.md` |
| [map-generation.md](game-backend/map-generation.md) | The first plan for server-generated city maps and the preview endpoint | historical | `courier-war-game/backend/mapgeneration.md` |
| [startup-flow.md](game-backend/startup-flow.md) | Flowchart of what `start-all.sh` does, step by step | current | `courier-war-game/scripts/flow.md` |
| [load-testing-plan.md](load-testing-plan.md) | Plan for the Docker stack, k6 load tests, bottleneck fixes, CI and a WebSocket phase (awaiting approval; nothing measured yet) | plan | new |

## Courier War frontend

| Note | Topic | Status | Moved from |
| --- | --- | --- | --- |
| [v7-map-plan.md](game-frontend/v7-map-plan.md) | Full folder/file and naming plan for the V7 isometric map | historical | `courier-war-game/frontend/src/game/v7/plan.md` |
| [v7-controls.md](game-frontend/v7-controls.md) | Prototype keyboard controls and the original 9-hurdle placement rules | historical (the game now uses 5 hurdles) | `courier-war-game/frontend/src/game/v7/working.md` |

## Planning

| Note | Topic | Status | Moved from |
| --- | --- | --- | --- |
| [plan-v1.md](planning/plan-v1.md) | Continuation plan written before the backend and match screens existed | historical | `courier-war-game/planv1.md` |

## SimpleCachingServer

The cache server's own [README](../../SimpleCachingServer/Project/Backend/README.md) stays with its code. Commands in these notes run from `SimpleCachingServer/Project/Backend/`.

| Note | Topic | Status | Moved from |
| --- | --- | --- | --- |
| [understanding.md](cache-server/understanding.md) | Why `server.php` became a long-running socket server | current | `SimpleCachingServer/Project/Backend/` |
| [newflowchart.md](cache-server/newflowchart.md) | Request flow of the socket server | current | same |
| [finalflow.md](cache-server/finalflow.md) | Long walkthrough of the socket-server flow and every file | current | same |
| [gracefulshutdown.md](cache-server/gracefulshutdown.md) | Signals and graceful shutdown | current | same |
| [run.md](cache-server/run.md) | Start, stop, restart and quick checks | current | same |
| [TerminalRunGuide.md](cache-server/TerminalRunGuide.md) | curl cookbook for every endpoint (the first `cd` uses an old path) | current | same |
| [test.md](cache-server/test.md) | How the PHPUnit tests were planned, path by path | background | same |
| [flowchart.md](cache-server/flowchart.md) | Flow of the first `php -S` version | historical | same |
| [begin.md](cache-server/begin.md) | First planned folder structure | historical | same |

Prototype notes for the separate Phaser POC (`todo.md`, `color.md`, `v6/refactor.md`, V8 README) stay inside `courier-war-poc/`, because they describe that prototype. See [prototypes-and-history.md](../prototypes-and-history.md).
