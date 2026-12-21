# Backend

See the [root README](../README.md) for architecture, business rules and
limitations.

```bash
npm install
npm test          # business-rule tests, no infrastructure needed
npm run dev       # API on http://localhost:3000 (needs PostgreSQL + RabbitMQ)
npm run worker    # RabbitMQ consumer
```

With Docker from this folder: `docker compose up --build` starts PostgreSQL,
RabbitMQ, the API (`:3000`, docs at `/api-docs`) and the worker. Migrations
and seed are manual steps — see the root README. The frontend runs separately
with Vite on `http://localhost:5173`.
