# Auth & security
Paths relative to `Project/Backend/`.

- `Auth/Role.php` — string constants `NORMAL`, `ADMIN` (non-instantiable).
- `Auth/AuthService.php` — `authenticate(Request): ?string` reads header `X-API-Key`, compares with `hash_equals` against `normalApiKey` / `adminApiKey`; returns role or null. `authorize(userRole, requiredRole)`: admin passes everything; normal passes only normal.
- `config/auth.php` — returns `['normalApiKey'=>…, 'adminApiKey'=>…]` (32 chars each). Public local-dev placeholder keys are the defaults (the server listens on 127.0.0.1 only). Overrides, in increasing priority: a gitignored `config/auth.local.php` returning the same array shape, then env vars `CACHE_NORMAL_API_KEY` / `CACHE_ADMIN_API_KEY`. Loaded by `Application::authConfigLoad`. The game backend's `CACHE_SERVER_API_KEY` must equal the normal key.
- Enforcement point: `public/router.php` (authenticate first, then per-route authorize). Server binds to `127.0.0.1` only (`server.php`).

Tests: `tests/Unit/AuthServiceTest.php`.
