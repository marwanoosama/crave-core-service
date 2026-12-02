# Crave Core Service

The source of truth for identity, restaurants, branches, catalog, stock, customer addresses, membership and permissions. It never owns orders, payments or delivery.

**Stack:** Node.js · TypeScript · Express · PostgreSQL · Redis · RabbitMQ

## System design

```mermaid
flowchart LR
    Clients["customer · restaurant · admin apps"]
    Core["core-service :3000"]
    W["outbox worker"]
    PG[("PostgreSQL")]
    Redis[("Redis<br/>read cache")]
    MQ{{"RabbitMQ<br/>core.events"}}
    Order["order-service"]
    Analytics["analytics-service"]

    Clients -->|JWT · HTTPS| Core
    Core --> PG
    Core --> Redis
    Core --> W -->|SKIP LOCKED · broker confirms| MQ
    Order -->|"API key · checkout reads<br/>stock reserve/release"| Core
    Analytics -->|API key · RBAC lookup| Core
    MQ -->|catalog + RBAC changes| Order
```

No other service shares this database — they call the internal API with an API key and
consume `core.events`.

## Stock reservation — the checkout-critical path

One database transaction locks every requested stock row, validates the whole basket,
decrements it, and writes the matching outbox events. Any unavailable item rolls back
everything — no partial baskets.

```mermaid
sequenceDiagram
    participant O as order-service
    participant C as core API
    participant DB as PostgreSQL
    participant Wk as outbox worker
    participant MQ as RabbitMQ

    O->>C: POST /internal/branches/:id/reserve-stock (API key)
    C->>DB: BEGIN · lock rows · validate basket
    C->>DB: decrement stock + insert outbox rows
    C->>DB: COMMIT
    C-->>O: reserved — or 409 with the unavailable items
    Wk->>DB: claim pending rows (SKIP LOCKED)
    Wk->>MQ: publish with broker confirmation
    MQ-->>O: product.stock.changed
```

## Auth and RBAC

- Core issues the JWTs every other service trusts. Claims carry the system role; restaurant
  users also carry their restaurant role and branch IDs.
- Guards are `resource:action` permission checks plus restaurant/branch scope.
  `system_admin` bypasses; owners span all their branches.
- Permission lookups are cached in-process for 1 hour, with a short Redis cache on the
  internal lookup endpoint.

## Internal API (API-key)

| Endpoint | Consumed by |
| --- | --- |
| `GET /internal/branches/:id`, `GET /internal/branches` (batch) | order-service cache refresh |
| `GET /internal/branches/:id/products` | order-service checkout pricing |
| `POST /internal/branches/:id/reserve-stock` / `release-stock` | order-service checkout |
| `GET /internal/agents/:id` | order-service agent identity |
| `GET /api/customer/addresses/internal/:id` | order-service placement |
| `GET /internal/rbac/permissions?role=` | order + analytics permission cache |

## Events published (`core.events` topic exchange)

`product.stock.changed` · `product.price.changed` · `branch.updated` ·
`branch.deactivated` · `restaurant.suspended` · `rbac.permissions_changed`
(the last one exists in the event vocabulary and downstream consumers, but core has no
runtime API that publishes it yet — edits to the permission map rely on TTL expiry).

## Run

```bash
# infra (postgres :5434 · redis :6381 · rabbitmq :5674/15674) + migrate + API + worker
cd backend && docker compose up -d --build

# or local dev
cd backend
npm ci
# create .env — DB_*, REDIS_*, RABBITMQ_URL, ACCESS_SECRET/REFRESH_SECRET,
# INTERNAL_API_KEY, RABBITMQ_CORE_EVENTS_EXCHANGE, OUTBOX_DRAIN_CRON, MAILJET_*
npm run migrate
npm run dev          # API on :3000
npm run worker:dev   # drains the transactional outbox
```

## Docs

[System design](docs/system-design.md) · [Schema](docs/core.md) · [ERD](docs/core_erd.webp) ·
[Pagination](docs/pagination.md)
