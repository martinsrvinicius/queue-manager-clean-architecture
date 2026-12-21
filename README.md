# Queue Manager — Clean Architecture

Multi-tenant queue/ticket backend in **Node.js + TypeScript + Express**, built
to practise Clean Architecture boundaries on a real flow: a person takes a
ticket, an attendant calls the next one, and a waiting-room screen updates in
real time.

> Status: working core flow with automated business-rule tests. It is a
> portfolio/learning system, not a production product — the limits below are
> stated plainly so the code can be judged as it is.

## What exists today

- **API** (Express + Zod validation, Swagger UI at `/api-docs`):
  - `POST /api/v1/tickets` — create a ticket (`WAITING`, sequential number per tenant + queue)
  - `POST /api/v1/tickets/call-next` — call the oldest waiting ticket (`WAITING → CALLING`, FIFO)
  - `POST /api/v1/tickets/:ticketId/finish` — finish the called ticket (`CALLING → FINISHED`)
  - `GET /health`
- **Real-time updates** over Socket.IO, scoped to a room per tenant + queue
  (`ticket.created`, `ticket.called`, `ticket.finished`).
- **Domain events** published to RabbitMQ (topic exchange `tenant.events`,
  routing keys `tenant.<tenantId>.ticket.<event>`) with a separate worker
  process consuming them.
- **Persistence** in PostgreSQL via Prisma (`Tenant`, `Queue`, `Ticket`),
  behind a repository interface; an in-memory adapter implements the same
  contract for tests.
- **React frontend** with three live views over the same WebSocket feed:
  clinic dashboard (counts), physician/attendant station (call next / finish)
  and waiting-area monitor (now serving + next in line).

## Architecture

```mermaid
flowchart LR
  UI[React views] -->|REST| API[Express controllers]
  UI -->|Socket.IO room per tenant+queue| WS[WebSocket gateway]
  API --> UC[Use cases<br/>create / call-next / finish]
  UC --> REPO[ITicketRepository]
  REPO --> PG[(PostgreSQL via Prisma)]
  REPO -. tests .-> MEM[(In-memory adapter)]
  UC --> WS
  UC --> MQ[IMessageQueue]
  MQ --> RMQ[RabbitMQ topic exchange]
  RMQ --> WORKER[Worker process]
```

Layers in `backend/src`:

| Layer | Responsibility |
|---|---|
| `domain/` | Entities and lifecycle rules (`Ticket`, `Queue`, `Tenant`) |
| `application/` | Use cases and ports (`ITicketRepository`, `IMessageQueue`, `IWebSocketGateway`) |
| `infrastructure/` | Adapters: Prisma/PostgreSQL, in-memory, RabbitMQ, Socket.IO |
| `main/` | Composition root: Express server, routes, controllers, factories |
| `presentation/` | OpenAPI annotations |

Use cases depend only on the ports, which is what makes the business rules
testable without a database, broker or socket server.

## Business rules covered by tests

`backend/test/` (Node's built-in test runner via `tsx`, no extra test
framework) — 19 tests over the domain entity, the three use cases and the
in-memory repository contract:

- ticket lifecycle transitions and rejection of invalid ones;
- sequential numbering per tenant + queue, independent across queues/tenants,
  never reused after a ticket is called;
- FIFO call-next, scoped to tenant + queue; empty queue fails and publishes nothing;
- finish only from `CALLING`, scoped to the owning tenant; unknown or
  cross-tenant tickets are rejected;
- blank customer names are rejected; names are stored trimmed;
- every successful transition emits the WebSocket event and publishes the
  RabbitMQ domain event with the expected topic.

## Running

### Tests (no infrastructure needed)

```bash
cd backend
npm install
npm test
```

### Full stack (intended local setup)

Requires Docker. From `backend/`:

```bash
docker compose up --build   # PostgreSQL, RabbitMQ, API (:3000), worker
```

Then apply migrations and seed the demo tenant/queue the frontend expects,
and start the frontend:

```bash
cd backend
DATABASE_URL=postgresql://admin:password@localhost:5432/queuemanager npm run db:migrate
DATABASE_URL=postgresql://admin:password@localhost:5432/queuemanager npm run db:seed
cd ../frontend && npm install && npm run dev   # http://localhost:5173
```

API docs: `http://localhost:3000/api-docs` · RabbitMQ UI: `http://localhost:15672`

Note: the credentials above are the throwaway local-development defaults from
`docker-compose.yml`, not real secrets. The full Docker path still needs an
end-to-end verification pass (see limitations) — the test suite above is the
verified entry point.

## Decisions

- **Ports before adapters.** The repository/message-queue/WebSocket
  interfaces came first; Prisma, RabbitMQ and Socket.IO are replaceable
  details. The in-memory adapter exists to prove that and to keep tests fast.
- **Events after state change.** Each use case persists first, then emits the
  WebSocket event and publishes the domain event, so listeners never see a
  ticket that was not saved.
- **Tenant in every key.** Rooms, routing keys and repository queries are all
  scoped by `tenantId` (+ `queueId`), so one clinic's queue cannot leak into
  another's screen.
- **Numbers are per queue and never reused.** A ticket keeps its number for
  the whole day/flow; calling a ticket does not free its number.

## Known limitations (honest list)

- **No authentication/authorization yet.** `tenantId`/`queueId` come from the
  request body and any socket can subscribe to any room. Fine for a local
  demo, not for real clinics.
- **Domain vs API lifecycle.** The `Ticket` entity models
  `WAITING → CALLING → IN_SERVICE → FINISHED`, but the persisted API only
  exposes `WAITING → CALLING → FINISHED` (no start-service endpoint, and the
  Prisma enum has no `IN_SERVICE`).
- **Concurrency.** Number assignment and state transitions are
  read-then-write without a conditional update/transaction or a unique
  constraint on `(queueId, number)`; two simultaneous calls could race.
- **Frontend state is event-only.** There is no "list current queue"
  endpoint, so refreshing a view loses the tickets already in the queue.
  Tenant/queue IDs and the API URL (`localhost:3000`) are hard-coded for the
  seeded demo.
- **No reception view yet.** `takeTicket` exists in the frontend hook but no
  screen uses it — see the demo roadmap in
  [`docs/demo-roadmap.md`](docs/demo-roadmap.md).
- **Docker path not yet verified end-to-end** after the Prisma migration was
  added; migrations/seed are manual steps, not run by the API container.

## Maintainer

[Vinicius R. Martins](https://github.com/martinsrvinicius) ·
[LinkedIn](https://www.linkedin.com/in/martinsrvinicius)
