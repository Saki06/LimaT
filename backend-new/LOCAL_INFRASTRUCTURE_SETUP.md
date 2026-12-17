# Newtoz LMS — Local Docker Infrastructure Setup (`backend-new/`)

This stack provides local development infrastructure for **Redis**, **MinIO (S3-compatible private storage)**, and **Mailpit (local email capture)** while keeping the existing native **PostgreSQL 17.6** installation running unchanged.

All container ports are bound strictly to **`127.0.0.1`** (loopback only) and are never exposed publicly.

---

## 1. Services & Local Ports

| Service | Image | Loopback Port(s) | Named Volume | Purpose |
|---|---|---|---|---|
| **Redis** | `redis:7.4-alpine` | `127.0.0.1:6379` | `newtoz_redis_data` | Authenticated Redis (AOF persistence) for caching, BullMQ, and distributed rate limiting |
| **MinIO** | `bitnamilegacy/minio:2025.4.22` | `127.0.0.1:9000` (S3 API)<br>`127.0.0.1:9001` (Console) | `newtoz_minio_data` | Private S3-compatible object storage for `FileAsset` uploads/downloads |
| **Mailpit** | `axllent/mailpit:latest` | `127.0.0.1:1025` (SMTP)<br>`127.0.0.1:8025` (Web UI) | `newtoz_mailpit_data` | Local SMTP capture & Web UI (zero real external email delivery; SQLite persisted at `/data/mailpit.db`) |

---

## 2. First-Time Setup

```powershell
cd f:\lms\backend-new
Copy-Item .env.docker.example .env.docker
# Edit .env.docker and set local development credentials (never commit .env.docker)
```

---

## 3. Commands

```powershell
# Validate Compose configuration
docker compose --env-file .env.docker -f docker-compose.local.yml config

# Start all services in detached mode
docker compose --env-file .env.docker -f docker-compose.local.yml up -d

# Check container status and healthchecks
docker compose --env-file .env.docker -f docker-compose.local.yml ps

# Restart containers (preserves all named volume data)
docker compose --env-file .env.docker -f docker-compose.local.yml restart

# Stop containers without deleting volumes
docker compose --env-file .env.docker -f docker-compose.local.yml down
```

---

## 4. Verification Checks

- **Redis (authenticated):**
  - Unauthenticated `PING` must return `NOAUTH Authentication required`.
  - Authenticated `PING` returns `PONG`.
- **MinIO:**
  - S3 API health: `http://127.0.0.1:9000/minio/health/live` → `200 OK`
  - Web Console: `http://127.0.0.1:9001` → `200 OK`
- **Mailpit:**
  - Web UI / Health: `http://127.0.0.1:8025/readyz` and `http://127.0.0.1:8025/api/v1/messages` → `200 OK`
  - Local SMTP: `127.0.0.1:1025`
