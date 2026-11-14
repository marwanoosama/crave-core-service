# Core service — system design

Core is the source of truth for identity and restaurant data. It does not own orders,
payments or delivery state.

## Scope and access

- Owns users and JWTs; restaurant and branch records; products and branch stock; customer
  addresses; restaurant members, branch access and the permission catalog.
- Uses one PostgreSQL database. Order-service and analytics-service call its internal
  endpoints with an API key; they do not share the database.
- JWT claims carry the system role and, for restaurant users, restaurant role and branch
  IDs. Core applies permission checks (`resource:action`) plus restaurant/branch scope.
  `system_admin` bypasses those checks; owners have access to all their restaurant's
  branches.
- Permission lookups are cached in-process for one hour; the internal lookup endpoint
  also uses a short Redis response cache.

## Stock reservation and change events

Checkout calls core synchronously to reserve stock. Core locks all requested branch-stock
rows, validates the whole batch, decrements it, and writes the matching outbox events in
the same transaction. If any item is unavailable, the transaction rolls back rather than
partially reserving a basket.

```mermaid
sequenceDiagram
    participant O as order-service
    participant C as core API
    participant DB as core PostgreSQL
    participant W as outbox worker
    participant MQ as RabbitMQ

    O->>C: reserve stock (internal API key)
    C->>DB: BEGIN · lock rows · validate basket
    C->>DB: decrement stock + insert outbox rows
    C->>DB: COMMIT
    C-->>O: reserved or out-of-stock
    W->>DB: claim pending rows (SKIP LOCKED)
    W->>MQ: publish with broker confirmation
    MQ-->>O: product.stock.changed
```

The durable `core.events` topic exchange carries product price/stock changes, branch
updates/deactivation and restaurant suspension. Order-service uses these events to refresh
its cached core data; TTLs bound staleness if delivery is delayed.

## Design choices

- **Row locks for stock, not a Redis counter:** the database transaction is authoritative
  and prevents concurrent checkouts from overselling. Redis is used for read caching, not
  inventory correctness.
- **Transactional outbox, not publish-in-request:** a process can crash between a database
  commit and a broker publish. Recording the event in the same transaction closes that
  dual-write gap; the worker can retry later.
- **Permission strings plus tenant scope:** `resource:action` supports role-specific
  capabilities, while restaurant and branch checks stop a valid role from crossing
  tenants.

## Cache and permission note

Core caches internal branch reads and role-permission lookups to reduce repeated database
work. Branch and product changes are also published for order-service cache refresh.
`rbac.permissions_changed` exists in the event vocabulary and downstream consumer, but
core has no runtime API for changing the role-permission map that publishes it. If that
map is edited out of band, caches rely on TTL expiry.
