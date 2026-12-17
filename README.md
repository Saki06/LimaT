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

Newtoz follows a frontend-backend architecture.

```text
Newtoz
│
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── ...
│   ├── public/
│   └── package.json
│
├── backend/
│   ├── src/
│   │   ├── controllers/
│   │   ├── routes/
│   │   ├── middleware/
│   │   ├── services/
│   │   └── ...
│   ├── prisma/
│   └── package.json
│
└── README.md
```

The frontend provides the user interface, while the backend handles business logic, authentication, database operations, and API requests.

Both applications communicate through REST API endpoints.

---

## 💻 Getting Started

Follow these instructions to set up Newtoz in your local development environment.

### Prerequisites

Ensure the following tools are installed:

- Node.js (compatible with project dependencies)
- npm
- PostgreSQL
- Git
- Visual Studio Code or another code editor

### 1. Clone the Repository

```bash
git clone https://github.com/Saki06/LimaT.git
```

Navigate into the project directory:

```bash
cd LimaT
```

### 2. Install Frontend Dependencies

```bash
cd frontend
npm install
```

### 3. Install Backend Dependencies

Open another terminal:

## Frontend colors

Shared Tailwind color tokens are defined in `frontend/src/app/globals.css`.
Use `primary` (navy) for prominent actions and text, `secondary` (sky blue)
for interactive accents, `surface` for white surfaces, and `accent` (gold)
sparingly. Use the darker `primary-hover` and `accent-hover` tokens when
contrast requires them; keep success, warning, and error states distinguishable.

## Navigation

The gateway and workspace use URL query parameters for navigation. `landing`
selects a gateway portal, `auth`, `authTab`, and `authRole` identify the open
authentication screen, and `portal` and `view` identify a workspace section.
Other query parameters and URL fragments are retained. A workspace is shown
only when the stored session's role matches `portal`; backend authorization
continues to enforce access to application data.

## Sports standings and team invitations
```bash
cd backend
npm install
```

---

## ⚙️ Environment Configuration

Newtoz requires environment variables for database connectivity, authentication, API communication, and external services.

Create the appropriate environment files based on the configuration expected by the project.

### Frontend Environment

Create:

`frontend/.env.local`

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api
```

### Backend Environment

Create:

`backend/.env`

Example configuration:

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/newtoz"

JWT_SECRET="your-secure-jwt-secret"

FRONTEND_URL="http://localhost:3000"

PORT=5000

NODE_ENV=development
```

Additional configuration may be required for:

- Google OAuth credentials.
- SMTP email settings.
- File storage credentials.
- Encryption keys.
- Redis configuration, if enabled.

**Important:** Use the actual variable names expected by the backend source code. Never commit real credentials, API keys, passwords, or secret values to GitHub.

---

## 🗄️ Database Setup

Newtoz uses Prisma ORM to manage database models and migrations.

Ensure PostgreSQL is configured and accessible before running the application.

Run the database migrations from the backend directory:

```bash
npx prisma migrate deploy
```

Generate the Prisma Client:

```bash
npx prisma generate
```

For local development, review the migration workflow before applying schema changes.

**Important:** Always create and verify a database backup before applying production migrations. Never use development reset commands against a production database.

---

## ▶️ Running the Application

Newtoz consists of two applications that run independently during local development.

### Start the Backend

```bash
cd backend
npm run dev
```

The backend API should be available at:

`http://localhost:5000`

### Start the Frontend

Open another terminal:

```bash
cd frontend
npm run dev
```

The frontend should be available at:

`http://localhost:3000`

Open the application in your browser:

**http://localhost:3000**

---

## 🏗️ Production Build

Before deploying Newtoz, verify that the frontend and backend are configured correctly.

### Frontend Build

```bash
cd frontend
npm run build
```

### Backend Build

Run the build command defined in the backend `package.json`.

Before production deployment, ensure:

- All required environment variables are configured.
- Database migrations are reviewed and applied.
- Authentication and authorization are tested.
- API endpoints are accessible.
- File storage permissions are correctly configured.
- Email delivery is configured.
- Production CORS origins are restricted to approved domains.
- No development credentials or debug configurations remain enabled.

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
