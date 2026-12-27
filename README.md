# Krikbuzz Live

[Open the live match](https://krikbuzz-live-production-1b3aca20.up.railway.app/) · [API health](https://krikbuzz-live-production-1b3aca20.up.railway.app/api/health) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/WALKTHROUGH.md) · [Environment example](.env.example)

A mobile-first India vs Australia T20 simulator. One Node process serves the React build, REST API, WebSockets and simulator. SQLite stores the match, sessions, chat and picks. Redis is optional for a second process.

## Test logins

- **Guest** — Open the live match in a private window. Watch the score and ask “Who is the top scorer?” or “Who will win tomorrow?” to see a grounded answer and a refusal.
- **Fan** — Create a free account with a unique email and an 8–160 character password. No email verification is required. Use the same details to sign back in. Individual accounts let reviewers predict the same over independently.
- **Admin** — Use the local bootstrap settings in [Match and accounts](#match-and-accounts). The public demo has no shared admin login.

For reproducible automated logins, `npm test` creates `fan@demo.test` with `correct-horse` and `admin@demo.test` with `test-only-secret` in an isolated in-memory database. These are disposable test fixtures only. See [the contract test](test/contract.test.js).

## Feature status

| Area | Status and how to check |
| --- | --- |
| M1–M3 | Signup, login, server-side roles, legal-ball scoring, WebSockets and replay are implemented. Run `npm test` and `npm run test:load`. |
| M4–M5 | Pick a bucket for the upcoming over, watch the leaderboard settle, and post to moderated chat. Contract tests cover duplicates, locking, scoring, abuse and rate limits. |
| M6 | Railway runs the compact local language model. Inspect `ai` on the match endpoint and `source` on individual balls. A template stays visible if inference fails. |
| M7 | Responsive layout, connection states, keyboard controls and accessible labels are implemented. Full assistive technology coverage remains unverified. |
| G1 | The two-hub Redis setup runs on one host with shared local storage. Railway runs a single instance. |
| G2 | Completed innings have three highlights. Read them at `/api/matches/demo/summaries`. |
| Bonus | Offline scorecard caching is implemented. Wicket push and voice input depend on browser support and permission. End-to-end delivery and speech recognition have not been verified on every device. |

## AI usage log

| Stage | Tool and contribution | Verification |
| --- | --- | --- |
| Development | OpenAI Codex assisted with the React UI, simulator, database, API, WebSockets, AI integration, tests, deployment and documentation. | Contract and scoring tests, browser checks, replay tests and a 50-client load test. |
| Artwork | The built-in image generator created the stadium background. | [Prompt and asset pipeline](artwork/README.md) |
| Match data | The simulator supplied opening deliveries and a local model generated their commentary. | [Seed script](scripts/seed-comments.js) and [saved opening history](server/seed.json) |
| Runtime | Qwen 2.5 0.5B is the local default. Railway uses SmolLM2 135M for commentary, grounded answers, moderation and ordering highlights. | [Allowed answers and fallback logic](server/ai.js) and `npm run test:ai` |

## Run locally

After setup, open [localhost:3210](http://localhost:3210). Restart with `npm start`.

### Fresh clone

Use a recent Node 22 LTS (22.13 or later) or Node 24, with npm. Run in the repository root.

```sh
npm ci
npm run model
npm run build
npm start
```

The model download is approximately 491 MB. The script verifies a pinned SHA-256 checksum before activating it. No API key is needed. Check that the startup log reads `Match intelligence: local`. The Node 22 experimental SQLite warning is expected.

For development use `npm run dev` instead of `npm start`. Production mode enables the service worker. Use a different development port if you previously installed the PWA. On Windows PowerShell, set `$env:PORT = "3212"` first.

## Match and accounts

- The demo starts with a seeded chase. Each new cycle starts with India batting. An over has six legal balls. Wides and no-balls add one run without consuming a legal ball. A no-ball sets a free hit. Dismissals in this simulator are bowled. A chase ends immediately on reaching the target. The match loops without resetting the delivery sequence.
- Anyone can watch, ask questions and view the leaderboard. Sign in or create a fan account to post and predict. The sample chat entries carry a Demo label and disappear when the first real message arrives.
- Tap a range once to lock the prediction. A direct hit earns 10 points, an adjacent range earns 3, and the opposite outer range earns 0. The leaderboard accumulates over completed overs across demo cycles. Partial or unplayed overs are void.
- To enable an admin, copy `.env.example` to `.env` and set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` before starting. Use a new address and at least 12 characters. Bootstrap only inserts a new admin, never promotes an existing fan or resets an existing password. The server ignores signup roles. No default admin credentials are shipped.
- The bell uses Web Push. Use localhost or an HTTPS origin with a compatible browser. Set `VAPID_SUBJECT` to a real contact before deployment. Keys and subscriptions live in the database. Voice input uses the browser's speech recognition when available and needs microphone permission. The browser may use a remote transcription service.
- Load the production app online once. After installation, the service worker caches the page, scripts, styles, icons, fonts and stadium. The client saves a local scorecard and delivery history. Offline mode shows a stale-score warning. Chat and picks require connectivity.

## API

All match routes below are relative to `/api/matches/demo`. Use JSON requests. Set `Authorization: Bearer <token>` for fan and admin writes.

| Method and path | Purpose |
| --- | --- |
| GET /api/health | Returns `{"status":"ok"}` |
| POST /api/auth/signup | `{email,password,name}` returns the token and user |
| POST /api/auth/login | `{email,password}` returns a new token and user |
| GET /api/auth/me and POST /api/auth/logout | Verify or revoke the current session |
| GET /api/matches | Read `matches[0]` including `score` and `next` |
| GET /api/matches/demo | Current game snapshot and UI history |
| GET /balls?since=42 | All deliveries strictly after 42, in ascending sequence order |
| POST /predictions | Copy `next` and add `bucket` as `0-5`, `6-10` or `11+`. The game number is optional |
| GET /predictions | Your newest predictions and settled points |
| GET /leaderboard | Top 100 by points and exact hits |
| GET /chat and POST /chat | Read chat or send `{text}`. 422 for abuse, 429 after five posts in ten seconds |
| POST /ask | `{question}` returns `{answer,seq}` |
| POST /simulate | Admin. Advance a random ball with `{}` or supply `outcome` as 0, 1, 2, 3, 4, 6, W, Wd or Nb |
| GET /summaries | Ten latest completed innings and highlights |

Connect to `ws://localhost:3210/ws?matchId=demo&since=42`. Use `wss` over HTTPS. Replay consists of `ball` messages, followed by `sync` with a consistent match snapshot. Subsequent live balls include the snapshot. Other events are `commentary`, `chat`, `leaderboard` and `summary`. Only `ball` advances the delivery cursor. Innings and prediction over numbers start at one. Cricket display 7.3 means seven completed overs and three legal balls into over eight.

## AI

The default [Qwen 2.5 0.5B Instruct model](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) runs through [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/). The model is Apache-2.0 licensed. It is downloaded separately, outside Git. The default mode processes match questions and fan posts locally.

For remote inference, set `LLM_API_KEY`, `LLM_MODEL` and `LLM_URL` to a compatible chat completions endpoint. Restart and check for `Match intelligence: remote`. The API key remains on the server. The provider receives ball facts, questions with eligible answers and messages for moderation. Plan for roughly one commentary request every 2.5 seconds while the simulator runs, even with no viewers.

The API exposes `ai` as `local`, `remote` or `rules` on the match snapshot. Without an available model the server keeps running on conservative templates, fact lookups and a word filter. That fallback alone does not meet the AI requirement. Individual deliveries expose `source` so you can check how each line was produced. The seeded opening history in `server/seed.json` was generated from the deterministic simulator using `node scripts/seed-comments.js`.

## Tests

```sh
npm test
npm run test:ai
npm run test:load
```

The first command uses isolated databases. The second exercises the configured inference engine. The load test requires a running server, connects 50 clients and verifies every sequence and the reconnect backlog. For a deployed URL set `BASE_URL` to the origin without a trailing path. It times live deliveries after every client has synced. For remote hosts it samples the health endpoint's HTTP Date to estimate clock skew and checks the upper bound against one second. This assumes the HTTP server and app clocks agree. Local runs assume a shared machine clock.

On 27 December 2026, a run against the public Railway URL delivered all 300 updates across 50 clients and six deliveries. Five missed balls replayed in order and matched the HTTP history. The estimated median was 216 ms and the 95th percentile was 230 ms. The maximum including clock uncertainty was bounded at 402 ms in that run. Network conditions and host load can change these results.

To repeat the Redis integration test, run these commands with Docker running.

```sh
docker run --rm -d --name krikbuzz-redis-test -p 127.0.0.1:16382:6379 redis:7-alpine
npm run test:redis
docker stop krikbuzz-redis-test
```

## Deployment

The live demo runs on Railway as the `krikbuzz-live` service. Its database volume is mounted at `/data`. The service uses `BUNDLE_MODEL=compact` and listens on port 3000. This deployment was made with the Railway CLI. Pushing a new Git commit alone does not update the live app.

Use an always-on Node or container service with WebSocket upgrades, TLS and persistent local disk. Serve the UI and API on one origin. A static-only deployment cannot run the simulator.

**Docker** bundles the verified model by default. Keep the data volume mounted across releases. Stop any existing process on the same host port first.

```sh
docker build -t krikbuzz-live:local .
docker run --name krikbuzz -p 127.0.0.1:3210:3000 -v krikbuzz-data:/data krikbuzz-live:local
```

The container binds to `0.0.0.0` internally and respects `PORT`. Map a persistent volume writable by the container's `node` user at `/data`. Use `/api/health` as the health check. For a remote provider, build with `--build-arg BUNDLE_MODEL=false` and inject your provider settings at runtime. Keep secrets out of the image and Git.

For a low-memory container, build with `--build-arg BUNDLE_MODEL=compact`. This downloads a checksum-pinned [SmolLM2 135M Instruct quantization](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF) of about 112 MB. Test it locally with `npm run model -- --compact`, then set `MODEL_PATH=models/smollm2.gguf` and run `npm run test:ai`. Compact mode retains the scorecard constraints. Expect less reliable moderation on nuanced or multilingual messages.

**Node hosting** uses `npm ci && npm run model && npm run build` followed by `npm start`. Set `HOST=0.0.0.0`, configure `DB_PATH` on the mounted disk, and keep the model available at runtime. Skip the model step if using a hosted LLM. Set `TRUST_PROXY_HOPS` only if the origin is protected by that exact number of trusted reverse proxy hops. Forward the WebSocket upgrade headers. Turn off scale-to-zero and provision enough RAM for inference.

**Two hubs** run with `docker compose up --build`, available locally at ports 3210 and 3211. Both containers must run on the same machine and share the same local volume. The shared transaction prevents two simulator ticks. Redis distributes fan events. Separate machines need a shared database such as Postgres. See the [walkthrough](docs/WALKTHROUGH.md) for scaling trade-offs.

Before submission verify the hosted health response, sign up as a fan, predict an over, reconnect a tab, ask for the top scorer and run the 50-client check against the public origin. Use a browser with push and voice support to check permission-dependent features.
