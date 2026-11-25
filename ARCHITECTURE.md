# ReachInbox — Architecture Overview (Task 01)

## Monorepo Structure

```text
reachinbox/
├── backend/
│   ├── src/
│   │   ├── config/          # Environment loading & validation (env.ts)
│   │   ├── controllers/     # Route request handlers (healthController.ts)
│   │   ├── middleware/      # Request logging, 404, centralized error handler
│   │   ├── routes/          # Express route definitions (index.ts, health.ts)
│   │   ├── services/        # Business logic layer (reserved for Task 02+)
│   │   ├── types/           # Shared TypeScript interfaces (api.ts)
│   │   ├── utils/           # Error classes & helpers (AppError.ts)
│   │   ├── app.ts           # Express app configuration & middleware pipeline
│   │   └── server.ts        # HTTP server bootstrap & graceful shutdown
│   ├── tests/
│   │   ├── unit/            # Unit tests (AppError, Express app behavior)
│   │   └── integration/     # Supertest HTTP integration tests (health endpoints)
│   ├── .env.example
│   ├── eslint.config.js
│   ├── package.json
│   ├── tsconfig.json
│   └── vitest.config.ts
├── frontend/
│   ├── public/              # Static assets
│   ├── src/
│   │   ├── components/      # UI components (Sidebar, EmailListItem, ComposeView, EmailDetailView, Button, Loading, ErrorMessage, ProtectedRoute)
│   │   ├── context/         # AuthContext & provider
│   │   ├── hooks/           # Custom React hooks (useAuth)
│   │   ├── layouts/         # Page shell & navigation (AppLayout.tsx)
│   │   ├── pages/           # Route views (LandingPage, LoginPage, DashboardPage)
│   │   ├── services/        # Axios API clients (apiClient, authService, emailService, slackService)
│   │   ├── types/           # TypeScript interfaces (api, auth, email)
│   │   ├── utils/           # Email formatting, CSV parsing & HTML sanitization (emailHelpers.ts)
│   │   ├── App.tsx          # Router & route definitions
│   │   ├── index.css        # Tailwind CSS entry point
│   │   └── main.tsx         # React DOM mount
│   ├── tests/               # Vitest + React Testing Library tests
│   ├── .env.example
│   ├── eslint.config.js
│   ├── package.json
│   ├── tailwind.config.js
│   ├── tsconfig.json
│   └── vite.config.ts
├── .dockerignore
├── .env.example
├── .gitignore
├── docker-compose.yml
├── package.json
├── ARCHITECTURE.md
├── PROJECT_PROGRESS.md
├── README.md
└── TEST_REPORT.md
```

## Technology Stack

| Layer | Technology |
| --- | --- |
| **Backend** | Node.js v22, Express.js 4, TypeScript 5, `tsx`, `dotenv`, `cors` |
| **Frontend** | React 18, Vite 5, TypeScript 5, Tailwind CSS 3, React Router 6, Axios |
| **Testing** | Vitest 2, Supertest 7, React Testing Library 16, `jsdom` |
| **Quality** | ESLint 9, `@typescript-eslint`, Prettier 3, `jscpd` 4 |
| **Infrastructure** | Docker Compose, PostgreSQL 16, Redis 7, Elasticsearch 8.14 |

## Service Responsibilities

- **Backend API (`backend/`):** Exposes RESTful JSON endpoints under `/api` (`/api/health`, `/api/auth/*`, `/api/emails/*`, `/api/slack/*`), plus admin-protected Bull Board UI at `/api/admin/queues` (`requireAuth` + `requireAdmin`).
- **Integrations (`backend/src/services/`):**
  - `slackService.ts`: Slack OAuth2 flow, AES-256-GCM encrypted token storage, disconnect/reconnect, and Redis-deduplicated rate-limit alerts.
  - `elasticsearchService.ts`: `@elastic/elasticsearch@8` indexing (`reachinbox-emails`), user-isolated multi-field search, and Redis-backed pending reindex recovery.
- **Queue, Worker & Distributed Rate Limiter (`backend/src/queues/`, `backend/src/workers/`, `backend/src/services/rateLimiterService.ts`):**
  - `emailQueue.ts`: Redis-backed BullMQ delayed queue (`reachinbox-email-delivery`) with stable `jobId = scheduledEmail.id`, exponential backoff, and startup reconciliation (`reconcilePendingEmails`).
  - `rateLimiterService.ts`: Atomic Redis Lua script enforcing per-sender hourly limits, per-campaign hourly limits (`Campaign.hourlyLimit`), global hourly limits (`MAX_EMAILS_PER_HOUR_GLOBAL`), and minimum inter-send delay (`MIN_DELAY_BETWEEN_EMAILS_MS`) across concurrent workers/instances with automatic key TTLs.
  - `emailWorker.ts`: Processes jobs with configurable `WORKER_CONCURRENCY`, defers rate-limited jobs via `job.moveToDelayed` + `DelayedError` (`RATE_LIMITED`), and delegates sending to `EtherealSmtpDeliveryProvider` (`nodemailer`).
- **Frontend SPA (`frontend/`):** Serves the React web application via Vite, proxies `/api` requests to the backend during development, and provides `/`, `/login`, and protected `/dashboard` routes.

## Local Infrastructure Overview

Defined in `docker-compose.yml` on a dedicated `reachinbox_network` bridge network with named persistent volumes:

1. **PostgreSQL (`postgres:16-alpine`):** Primary relational datastore (port `5432`, volume `reachinbox_postgres_data`, `pg_isready` health check).
2. **Redis (`redis:7-alpine`):** Job queue & rate-limiter backing store with AOF persistence enabled (`--appendonly yes`, port `6379`, volume `reachinbox_redis_data`, `redis-cli ping` health check).
3. **Elasticsearch (`elasticsearch:8.14.0`):** Single-node development search engine (port `9200`, `ES_JAVA_OPTS=-Xms512m -Xmx512m`, `mem_limit: 1g`, volume `reachinbox_elasticsearch_data`). Security (`xpack.security.enabled=false`) is disabled **for local development only** and must be enabled in production.
