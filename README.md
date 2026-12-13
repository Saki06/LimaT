This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Newtoz gateway scene

The portal gateway uses a lazy-loaded React Three Fiber scene with an image-based Tozy fallback. To use a future licensed, rigged Tozy model, pass its local GLB/GLTF URL to `GatewayScene` in `frontend/src/components/auth/LandingView.tsx`; the model loader plays an animation named `idle` when available. Model scale, placement and any additional animation or rig controls must be adapted to the supplied asset. The existing mascot is an image, not a 3D model.

The scene reduces work on small screens and honors reduced-motion preferences. If WebGL cannot initialize, the gateway remains usable with its static background. Production builds require `NEXT_PUBLIC_API_URL` as described in `frontend/src/lib/api.ts`.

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

Apply the backend Prisma migrations before deploying the sports changes. Tournament
standings default to 2 points for a win, 1 for a draw, and 0 for a loss; managers
can change these values per tournament. Fixtures without a tournament use the
default points.

Managers can invite a student by email from the Teams tab. Students accept or
reject their individual invitations there; squad details in an event registration
are proposals and do not create memberships.

Students submit a bank-transfer slip for each paid event from Check Registration;
administrators review submissions in Sports. New registrations snapshot each event
fee. The migration backfills existing registrations from the current event fee, which
may differ from their historical fee; reconcile old and partially paid registrations
before enabling payment processing.

Sports analytics are tenant-admin scoped. Payment totals include LKR payments only.
Team and event fixture counts are unavailable because fixtures do not reference team
or event IDs in historical records; those analytics fields are returned as null
instead of guessed.

Sports notifications appear in the Sports inbox. Registrations and payment
decisions create in-app notifications; fixtures and results notify active members
of linked teams. Existing fixtures are not automatically linked by name: edit a
fixture and select its teams to enable team notifications. Unlinked opponents do
not receive them.

## Email delivery

Copy `backend/.env.example` to `backend/.env` and configure SMTP credentials:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-address@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM="Newtoz LMS" <your-address@gmail.com>
```

Restart the backend after changing SMTP settings. Development mode is simulated
when credentials are missing; production mode does not fall back to simulated
email delivery. Verification, password reset, activation, guardian-link, and
sports notification emails use the SMTP configuration above.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
