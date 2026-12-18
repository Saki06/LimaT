# Newtoz – Integrated Learning Management System

**A Smarter Way to Learn, Teach, and Manage Education.**

Newtoz is a modern, integrated Learning Management System (LMS) designed to simplify educational management and improve collaboration between students, teachers, parents, and administrators.

The platform brings academic management, student engagement, school sports management, and event coordination together in one centralized digital environment.

Built with a focus on accessibility, scalability, security, and responsive design, Newtoz aims to deliver a seamless educational experience across desktop, tablet, and mobile devices.

---

## 📋 Table of Contents

- [Project Overview](#project-overview)
- [Key Features](#key-features)
- [User Portals](#user-portals)
- [Technology Stack](#technology-stack)
- [Project Architecture](#project-architecture)
- [Getting Started](#getting-started)
- [Environment Configuration](#environment-configuration)
- [Database Setup](#database-setup)
- [Running the Application](#running-the-application)
- [Production Build](#production-build)
- [Deployment](#deployment)
- [Security](#security)
- [Internationalization](#internationalization)
- [Contributing](#contributing)
- [License](#license)

---

## 🚀 Project Overview

Newtoz is an all-in-one educational platform that connects different members of an educational institution through a unified system.

Instead of maintaining separate applications for academic activities, school administration, sports, and events, Newtoz provides centralized access through a single platform.

The system supports five primary user roles:

| User Role | Description |
|---|---|
| Super Administrator | Oversees the platform, institutions, and system-wide configurations. |
| Administrator | Manages institutional operations, users, academic activities, and administration. |
| Teacher | Manages classes, learning materials, assignments, assessments, and student progress. |
| Student | Accesses learning resources, assignments, assessments, sports, and events. |
| Parent | Monitors children's academic progress, classes, fees, and related activities. |

## ✨ Key Features

### 1. Academic Management
- Student and teacher management.
- Class and subject management.
- Learning material management.
- Assignment creation and submission.
- Online assessments and quizzes.
- Academic progress tracking.
- Student performance monitoring.

### 2. Student Portal
- Personalized student dashboard.
- Access to enrolled classes and subjects.
- Learning resources and materials.
- Assignment submissions.
- Quiz and assessment participation.
- Academic progress tracking.
- Sports and event participation.

### 3. Teacher Portal
- Teacher dashboard.
- Class and student management.
- Assignment and assessment management.
- Learning material uploads.
- Student performance monitoring.
- Academic activity management.

### 4. Parent Portal
- Child academic progress monitoring.
- Tuition class information.
- Fee and payment-related information.
- Academic updates and notifications.
- Guardian and student account relationships.

### 5. School Sports Management
- Sports team management.
- Tournament management.
- Fixture scheduling.
- Match results and standings.
- Configurable tournament scoring.
- Student team invitations.
- Event registration and participation.
- Sports analytics and reporting.
- Sports-related notifications.

### 6. Event Management
- Event creation and management.
- Student event registration.
- Event participation management.
- Registration fee management.
- Payment evidence submission.
- Administrative payment verification.

### 7. Authentication and Security
- Role-based access control.
- Secure user authentication.
- Google authentication integration.
- Account activation.
- Password reset functionality.
- Guardian-student relationship verification.
- API rate limiting.
- Protected file access.
- Secure storage of sensitive provider configurations.

### 8. Notifications
- In-app notifications.
- Academic notifications.
- Sports notifications.
- Event registration updates.
- Payment decision notifications.
- Email notifications through SMTP configuration.

---

## 👥 User Portals

Newtoz provides a unified application with role-specific dashboards and navigation.

| Portal | Main Purpose |
|---|---|
| Super Admin Portal | Platform-wide administration |
| Admin Portal | Institution and academic administration |
| Teacher Portal | Teaching and classroom management |
| Student Portal | Learning and student activities |
| Parent Portal | Child monitoring and communication |

Each user is directed to the appropriate portal based on their authenticated role and permissions.

---

## 🛠️ Technology Stack

| Layer | Technology |
|---|---|
| Frontend Framework | Next.js |
| UI Library | React |
| Programming Language | TypeScript |
| Styling | Tailwind CSS |
| Backend | Node.js |
| API | REST API |
| ORM | Prisma |
| Database | PostgreSQL |
| Authentication | JWT / Google OAuth |
| 3D Rendering | React Three Fiber / Three.js |
| File Storage | Private cloud storage integration |
| Version Control | Git and GitHub |

*Refer to the package manifests and configuration files for exact installed versions and integrations.*

---

## 📁 Project Architecture

Newtoz uses a Next.js frontend paired with a Modular Monolith Express backend (`backend-new/`).

```text
Newtoz
│
├── frontend/                  # Active Next.js App Router frontend
│   ├── src/
│   │   ├── app/               # Next.js routes & layouts
│   │   ├── components/        # Role-specific & shared UI components
│   │   ├── context/           # AppContext & AdminContext providers
│   │   ├── hooks/             # React Query & custom hooks
│   │   ├── lib/               # API client, HTTP client, Socket.IO, i18n
│   │   └── types/             # TypeScript domain models
│   ├── public/
│   └── package.json
│
├── backend-new/               # Active Modular Monolith backend (PostgreSQL 17 + Prisma)
│   ├── src/
│   │   ├── modules/           # 18 domain modules (auth, students, teachers, parents, sports, ...)
│   │   ├── services/          # Isolated internal services (nonce-broker)
│   │   ├── middleware/        # Auth, RBAC, tenant context, verified-actor, validation
│   │   ├── database/          # Prisma clients & verified actor transactions
│   │   ├── server.ts          # API User HTTP + Socket.IO runtime
│   │   ├── auth-service.ts    # Isolated Auth Service runtime
│   │   └── worker.ts          # Isolated BullMQ / email / outbox Worker runtime
│   ├── prisma/                # Schema & SQL migrations (FORCE RLS)
│   ├── docker-compose.local.yml
│   ├── docker-compose.prod.yml
│   ├── LOCAL_INFRASTRUCTURE_SETUP.md
│   └── package.json
│
├── backend/                   # Legacy backend (read-only reference)
└── README.md
```

### Frontend Conventions

- **Design Tokens:** Shared Tailwind color tokens are defined in `frontend/src/app/globals.css` (`primary`, `secondary`, `surface`, `accent`, `primary-hover`, `accent-hover`).
- **URL Navigation:** The gateway and workspace use URL query parameters (`landing`, `auth`, `authTab`, `authRole`, `portal`, `view`). A workspace is shown only when the stored session's role matches `portal`; backend authorization enforces all data access.

---

## 💻 Getting Started

Follow these instructions to set up Newtoz in your local development environment.

### Prerequisites

Ensure the following tools are installed:

- **Node.js 20+** and **npm**
- **PostgreSQL 17** (for running `backend-new/` locally)
- **Docker Desktop** (for local Redis, MinIO, and Mailpit)
- **Git**

### 1. Clone the Repository

```bash
git clone https://github.com/Saki06/LimaT.git
cd LimaT
```

### 2. Install Dependencies

```bash
# Frontend
cd frontend
npm install

# Active Backend (backend-new)
cd ../backend-new
npm install
```

### 3. Start Local Docker Infrastructure (Redis, MinIO, Mailpit)

For full-stack local development, start the local infrastructure containers documented in `backend-new/LOCAL_INFRASTRUCTURE_SETUP.md`:

```bash
cd backend-new
cp .env.docker.example .env.docker
# Edit .env.docker with local credentials (never commit .env.docker)
docker compose --env-file .env.docker -f docker-compose.local.yml up -d
```

> **Frontend-Only Tip:** If you only work on frontend UI and have access to a deployed staging backend, you can skip Docker and PostgreSQL and point `frontend/.env.local` directly to the staging API URL.

---

## ⚙️ Environment Configuration

Newtoz requires environment variables for database connectivity, authentication, API communication, and external services.

### Frontend Environment

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1
NEXT_PUBLIC_SOCKET_URL=http://localhost:5000
```

### Backend Environment

Create `backend-new/.env` based on `backend-new/.env.example` and `backend-new/.env.docker.example`.

Key configuration areas:

- **PostgreSQL 17 least-privilege role URLs:** `DATABASE_URL`, `ADMIN_DATABASE_URL`, `SUPERADMIN_DATABASE_URL`, `AUTH_DATABASE_URL`, `BROKER_DATABASE_URL`, `WORKER_DATABASE_URL`.
- **Auth & IPC security:** `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `CONTEXT_HMAC_KEY_ID`, `CONTEXT_HMAC_SECRET`, `AUTH_SERVICE_SHARED_AUTH_TOKEN`, `NONCE_BROKER_SHARED_AUTH_TOKEN`.
- **Infrastructure:** Redis (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`), S3 / MinIO (`S3_ENABLED`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), and SMTP (`SMTP_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `APP_BASE_URL`).
- **CORS & OAuth:** `CORS_ALLOWED_ORIGINS`, `GOOGLE_CLIENT_ID`.

**Important:** Never commit real credentials, API keys, passwords, or `.env` files to GitHub.

---

## 🗄️ Database Setup

Newtoz uses Prisma ORM with PostgreSQL 17 and `FORCE ROW LEVEL SECURITY`.

Run migrations and generate the Prisma client from `backend-new/`:

```bash
cd backend-new
npx prisma migrate deploy
npx prisma generate
```

**Important:** Always create and verify a database backup before applying production migrations. Never run destructive reset commands against a production database.

---

## ▶️ Running the Application

During local full-stack development, run the four isolated `backend-new` runtimes alongside the Next.js frontend:

```bash
# Terminal 1 — Nonce Broker
cd backend-new && npm run dev:broker

# Terminal 2 — Auth Service
cd backend-new && npm run dev:auth-service

# Terminal 3 — Background Worker (email delivery, queues, outbox)
cd backend-new && npm run dev:worker

# Terminal 4 — Main API Server (http://localhost:5000)
cd backend-new && npm run dev

# Terminal 5 — Next.js Frontend (http://localhost:3000)
cd frontend && npm run dev
```

### Local Service URLs

| Service | URL |
|---|---|
| **Web Application** | `http://localhost:3000` |
| **Backend API Health** | `http://localhost:5000/health` |
| **Local Email Inbox (Mailpit)** | `http://localhost:8025` |
| **Local Object Storage (MinIO Console)** | `http://localhost:9001` |

---

## 🏗️ Production Build

Verify both applications build cleanly before deploying:

```bash
# Frontend
cd frontend
npx tsc --noEmit
npm run lint
npm run build

# Backend (backend-new)
cd ../backend-new
npm run lint
npm run build
```

For production backend container orchestration, see `backend-new/docker-compose.prod.yml`.

Before production deployment, ensure:

- All required environment variables are configured on the hosting platform.
- Database migrations (`npx prisma migrate deploy`) are reviewed and applied.
- Authentication, RBAC, and tenant isolation are verified.
- Production `SMTP_*` credentials and `APP_BASE_URL` (live frontend URL) are set on the backend/worker host.
- `CORS_ALLOWED_ORIGINS` is restricted to approved production domains.
- No development credentials or debug flags remain enabled.

---

## 🌐 Deployment

Newtoz is designed to be deployed as one integrated educational platform under a single domain.

Example:

`https://yourdomain.com`

Role-based authentication determines which portal each user can access.

The deployment architecture can use:

- Frontend hosting for the Next.js application.
- Backend hosting for the Node.js API.
- Managed PostgreSQL database hosting.
- Private cloud storage for uploaded files.
- Domain and HTTPS configuration.

The frontend and backend may run on separate hosting services while remaining part of the same Newtoz platform.

Production deployment should only proceed after database integrity, security, authentication, and application workflows have been verified.

---

## 🔐 Security

Security is an important part of the Newtoz architecture.

The system incorporates security measures such as:

- Role-based authorization.
- Tenant-scoped data access.
- JWT-based authentication.
- Account activation and password recovery.
- API rate limiting.
- Protected file access.
- Secure handling of payment evidence.
- Encryption of sensitive provider configurations.
- Input validation and request verification.

Security testing, database integrity verification, and production configuration reviews should be completed before public launch.

---

## 🌍 Internationalization

Newtoz is designed to support multiple languages to improve accessibility.

Target languages:

- English
- Sinhala
- Tamil

The interface should use centralized translation resources rather than hard-coded UI text, allowing additional languages to be introduced more easily.

---

## 🤝 Contributing

Contributions from team members and developers are welcome.

To contribute:

1. Fork or clone the repository.
2. Create a feature branch.
3. Implement your changes.
4. Test your changes locally.
5. Commit your work with meaningful commit messages.
6. Push your branch to GitHub.
7. Open a Pull Request for review.

Example:

```bash
git checkout -b feature/your-feature
git add .
git commit -m "feat: implement your feature"
git push origin feature/your-feature
```

Avoid committing directly to shared production branches without team approval.

---

## 📄 License

This project is maintained as an educational software development project.

Add the appropriate license information before distributing or publishing the project under an open-source license.

---

## 📌 Project Information

| Property | Details |
|---|---|
| Project Name | Newtoz |
| Category | Learning Management System (LMS) |
| Platform | Web Application |
| Target Users | Educational Institutions, Administrators, Teachers, Students, and Parents |
| Primary Goal | Integrated academic learning, educational administration, sports management, and event coordination |

---

<p align="center">
  <strong>Newtoz – Learn. Grow. Achieve.</strong>
  <br/>
  Bringing the entire educational experience together in one platform.
</p>
