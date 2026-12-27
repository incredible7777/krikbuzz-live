# Krikbuzz Live architecture

The Railway deployment serves one simulated T20 fixture, `demo`. Express serves the built React client and HTTP API on the same origin as the WebSocket hub. The database and local model stay on the server.

## Request and event flow

```mermaid
flowchart TD
    Fan["React client"] -->|HTTPS| API["Express API and auth"]
    Fan <-->|WSS replay and live events| Hub["WebSocket hub"]
    Fan <-->|Cached assets and last score| Offline["Service worker and browser storage"]
    Timer["Simulator every 2.5 seconds"] --> Scorer["Cricket rules and prediction settlement"]
    API -->|Admin simulation| Scorer
    API <-->|Accounts, picks, chat and match reads| DB[("SQLite WAL on persistent disk")]
    Scorer -->|Atomic write| DB
    Scorer -->|After commit| Hub
    DB -->|Ordered replay| Hub
    Scorer -->|Deferred commentary and highlights| AI["Local language model and allowed outputs"]
    API <-->|Questions and moderation| AI
    AI -->|Save commentary and summaries| DB
    AI -->|Update existing delivery| Hub
    Scorer -->|Wickets| Push["Web Push"]
    Push --> Offline
    Hub <-->|Optional| Redis["Redis pub/sub"]
    Redis <--> Second["Second hub on the same host"]
    Second <-->|Shared local disk| DB
```

## Data model

| Table | Key and purpose |
| --- | --- |
| `users` | User ID, unique normalized email, display name, salted scrypt hash and server-controlled role. |
| `sessions` | Digest of the bearer token, user ID and expiry. Logout removes the session. |
| `state` | Keyed JSON values include the current scoreboard, last tick and push configuration. |
| `balls` | Monotonic integer `seq`, game number, delivery JSON, commentary and source. An index on `(game, seq)` supports current-game history. |
| `predictions` | Primary key `(game, innings, over, user)`. Bucket, actual runs and points track settlement. |
| `chat` | Message ID, user ID, text and timestamp. The user and timestamp index supports rolling rate checks. |
| `summaries` | One row per game and innings, including score, highlights, source and result. |
| `push` | Subscription endpoint and browser subscription data. |

The fixture loops with a fresh game number. Sequence numbers continue across games, so a saved cursor always identifies the same delivery. A second independent fixture would need match IDs on the relevant tables, indexes and event channels.

## Scoring and concurrency

1. The [simulator](server/app.js) checks the persisted tick time every 150 ms. The [store](server/store.js) rechecks the 2.5 second interval inside `BEGIN IMMEDIATE`, which serializes competing writers.
2. The [scorer](server/game.js) updates runs, wickets, ends and legal deliveries. Wides and no-balls score without advancing the legal count. Run rate uses six times the runs divided by legal deliveries, with a zero-ball guard.
3. The same transaction stores the delivery, new snapshot and any prediction settlements. The first delivery locks the over, including an extra. A competing pick must still match the eligible over inside its transaction. The composite primary key prevents duplicates.
4. At six legal balls the over total includes extras. Exact picks earn 10, adjacent picks 3, and other picks 0. Incomplete overs do not award points. The hub publishes the committed ball and updated leaderboard before model inference or wicket notifications.

## Reconnect example

If the device last applied 120, it connects to `/ws?matchId=demo&since=120`. The [hub](server/hub.js) temporarily excludes the socket from live broadcasts. It reads rows after 120 in ascending chunks of up to 128. If 128 arrives while the hub replays 121–127, the pump checks the latest committed sequence and reads again. It sends a `sync` snapshot when caught up, then includes the socket in live broadcasts.

The [client](src/live.js) advances only on the next contiguous ball. Duplicate events are ignored. Gaps prompt a reconnect. Commentary updates reuse the original sequence. The HTTP history route streams the same log up to a fixed end sequence. Redis can lose a publication, so the optional second hub checks the database every 400 ms and repairs missing deliveries. Slow live sockets above a 1 MiB outgoing buffer are closed so clients can resume.

## AI boundaries and chat

- A deterministic line accompanies each ball immediately. The [inference adapter](server/ai.js) receives that delivery's facts and valid descriptions, then updates the row and broadcasts a commentary patch. A timeout leaves the initial line intact.
- For a question, [fact selection](server/facts.js) reads one committed snapshot. Only answers derived from those records are eligible. The local grammar restricts output and the server checks for an exact allowed response. Unsupported questions receive a refusal. The response includes the sequence it describes.
- The scorer calculates three innings highlights. The model can order them. This limits creativity and avoids invented statistics.
- Chat uses rules and model classification. Blocked messages return HTTP 422. A second rate check inside the write transaction protects the five-message limit per fan over ten seconds. Model timeouts leave the rules in effect. Slang and multilingual abuse remain a limitation.

## Deployment and trade-offs

SQLite with write-ahead logging keeps the event log and scoreboard consistent in one transaction. It has a single writer and synchronous queries can delay the Node event loop. The Railway service uses one instance and persistent storage at `/data`. Storage grows with the match log. Monitor disk usage and host quotas, back up the database and preserve sequence-based replay when archiving. Free hosting can interrupt continuous simulation.

The [two-hub example](compose.yaml) shares SQLite on one machine and distributes live events with Redis. At 100,000 viewers, even a 4 KB score update every 2.5 seconds implies roughly 160 MB/s of payload before TLS, chat and replay. Socket memory, egress, synchronous reads during reconnect storms and the two local inference slots are likely bottlenecks.

For multiple hosts, move the log and prediction constraints to PostgreSQL, keep one scorer per match, and distribute committed events through a durable stream. Partition WebSocket gateways by match and region, cache recent sequences, bound outgoing queues and move inference to workers. Benchmark peak fan-out and reconnects separately. The [walkthrough](docs/WALKTHROUGH.md) maps these trade-offs to the code and tests.
