# Krikbuzz Live walkthrough

Use these as talking points. Trace the code and change a test yourself before the interview.

## A 20-minute route

| Time | Show | Explain |
| --- | --- | --- |
| 0–2 min | Home, Scorecard, Stats | A live simulated T20 and a chase. Explain why 7.3 means 45 legal deliveries. |
| 2–5 min | `server/game.js` and `server/store.js` | How a single transaction creates the delivery, snapshot, and settled predictions. |
| 5–9 min | `server/hub.js`, `src/live.js`, `test/fanout.js` | Ordered replay, live fan-out, dropped connections and measurement. |
| 9–12 min | Sign in, predict and open the leaderboard | Atomic locks, duplicate rejection and scoring boundaries. |
| 12–15 min | Chat and Ask the match | Rate limit, abuse, top scorer and an unsupported forecast. |
| 15–18 min | `server/ai.js` and `server/facts.js` | Constrained language generation, inference failures and source data. |
| 18–20 min | `compose.yaml` and deployment plan | Two hubs, the single-writer limit and a path to 100,000 fans. |

## Follow one delivery

1. `createApp` in `server/app.js` checks the persisted last tick every 150 ms. A tick is eligible after 2,500 ms. The transaction rechecks eligibility while holding the write lock. Both processes can run timers without intentionally doubling the rate.
2. `deliver` updates the striker and bowler. Only a legal delivery increments the legal-ball counter. Odd runs swap ends. Completing an over swaps them again. The run rate is `runs * 6 / legalBalls`. A chase ends on reaching the target, and an innings ends at 120 legal balls or ten wickets.
3. `openStore` uses SQLite WAL. Each delivery and the updated snapshot commit together. The SQL primary key enforces unique sequence numbers. Each new demo cycle gets a new game number, but the sequence is continuous. An uncommitted transaction disappears on crash. A committed delivery remains replayable even if the process dies before sending it.
4. `publish` sends the live payload to subscribers. Commentary, summaries and Web Push start afterwards. If an inference call takes seconds, the score can already be on the phone.

## How does reconnect avoid a gap?

Suppose the fan last applied sequence 120 and the server is at 127. The client sends `/ws?matchId=demo&since=120`. The hub marks that socket as replaying and reads `seq > 120 ORDER BY seq`. The client gets 121 through 127 in that order. Live fan-out skips a replaying client. If 128 arrives during a chunked replay, the pump reads it from the same durable log before finishing.

The pump sends up to 128 entries at a time, checks the latest committed sequence and sends a `sync` snapshot once caught up. Within one process the synchronous final check and transition cannot interleave with a timer callback. Across instances, a duplicate Redis ball has a sequence at or below the cursor and is skipped. A gap triggers another database replay. A watchdog also checks the high-water mark if a Redis message was lost.

The browser advances its cursor only for contiguous `ball` events. It ignores old sequences, reconnects on gaps, and backs off on failures. A new page starts with a current-game snapshot, then supplies the snapshot cursor to cover the HTTP-to-WebSocket race. Commentary patches reuse the original sequence. They never count as deliveries.

## How do prediction locks work?

The API exposes the exact eligible `next` tuple. After the first delivery of an over, including a wide, the eligible window moves on. At a completed over it points to the upcoming over. Near an innings boundary it can point to the next innings or the next game.

The server reads that window inside `BEGIN IMMEDIATE`. The unique key is `(game, innings, over, user)`. One competing submission can succeed. A sixth legal ball settles every pick using the full over total, including extras. The three buckets have indexes 0, 1 and 2. Index distance 0, 1 or 2 earns 10, 3 or 0 points respectively. If the innings finishes partway through an over, the cancelled picks do not affect anyone's score.

## Where do the numbers and AI wording come from?

- The scorecard is a materialized result of stored deliveries. The API takes a committed snapshot once for each question and returns the snapshot's sequence alongside the answer. A changing live score will sometimes be ahead by the time the answer appears.
- `facts` recognizes supported questions and calculates eligible answers. For example, it compares actual batting records for the top scorer. A team-specific question narrows the records. A question about weather, a future result or unsupported information returns a refusal. Try “Who is the top scorer?” and “Who will win tomorrow?”.
- The local LLM generates text using a grammar of valid continuations. A question can only yield an eligible fact or its grounded phrasing. The optional remote provider must return one of the allowed lines exactly. Invalid output falls back to a verified line. This restricts the variety of language and question coverage. It prevents free-form numbers from entering the UI.
- Each simulated shot is stored on its delivery. The ball prompt contains the batter, bowler, outcome, shot, runs, wicket and over-end flag. A template is available immediately. The model produces a grounded line asynchronously and the server persists and broadcasts the replacement.
- For completed innings the scorer calculates the best batter, most productive over and total boundaries. The model orders the highlights. The latest ten summaries are retrievable through `/summaries`.
- Chat first checks obvious abusive text, then classifies with the model. The rate check runs again inside the write transaction after moderation, which prevents concurrent requests slipping past five accepted posts in a rolling 10 seconds. A timeout leaves only the local rules. A small model can miss abuse and can misclassify slang. Production needs measured multilingual moderation, reporting and review.

## Auth and operational limits

Passwords use asynchronous scrypt with a fresh salt. The browser gets an opaque random bearer token. Only its digest is stored, with a seven-day lifetime. The server looks up the role on each authenticated request. The browser stores the bearer token locally, which makes protection against script injection important. React renders fan text as text. Production requires HTTPS and a protected origin. Move the admin bootstrap values to the host's secret store.

The database grows continuously. Keep backups using SQLite's online backup tooling, monitor disk use, and preserve the replay contract when archiving. Don't copy a live WAL database by taking the main file alone.

## What breaks first at 100,000 fans?

Measure socket counts, file descriptors, memory, event-loop lag, egress and slow-client queues. At an illustrative 4 KB per fan every 2.5 seconds, score updates alone are about 160 MB/s before TLS, chat and reconnects. A single Node process and its network connection are likely limits. Trending chat creates even more fan-out. A reconnect storm can put heavy synchronous read load on SQLite. The model has two local inference sequences and will saturate well before it can serve a large volume of simultaneous chat or questions.

For real scale, keep one authoritative scorer per match, move the event log and unique prediction constraints to shared transactional storage, and distribute committed events through a durable stream. Partition gateways by match and region. Send compact score deltas and cache recent replay windows. Keep bounded outbound queues, drop slow sockets with a resumable sequence, and jitter reconnects. Shard chat rooms and moderate through a separate bounded worker pool. Cache questions by fact and sequence. Generate commentary once per delivery, independent of viewer count.

The included two-hub demo uses Redis pub/sub and a local SQLite volume on a single host. Redis provides live distribution. SQLite supplies replay. A network-mounted SQLite file is unsuitable for a multi-host rollout. The 50-client localhost check measures this development setup only.
