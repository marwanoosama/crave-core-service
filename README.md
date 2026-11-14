# Crave Core Service

Owns identity, JWT issuance, restaurants, branches, catalog and stock, customer
addresses, restaurant membership and permissions.

**Stack:** Node.js, TypeScript, Express, PostgreSQL, Redis and RabbitMQ.

- [System design](docs/system-design.md)
- [Schema](docs/core.md)
- [Pagination](docs/pagination.md)

From `backend/`, install dependencies, copy `.env.example` to `.env`, and configure the
infrastructure values. Then run `npm run migrate` and `npm run dev`. Start
`npm run worker:dev` separately to publish the transactional outbox.
