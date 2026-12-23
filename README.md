# HCP

An unbranded, modular healthcare platform monorepo.

HCP contains independently deployable applications backed by shared healthcare services. The first release focuses on the **Patient App** and the **Medical Professionals Portal**. Pharmacy, laboratory, and hospital applications are reserved for later phases.

## Repository structure

```text
apps/
  patient/          Patient mobile application (planned: Expo / React Native)
  professionals/     Medical professionals web portal (planned: Next.js)
  pharmacy/          Future pharmacy portal
  laboratory/        Future laboratory portal
  hospital/          Future hospital portal
backend/
  supabase/          Database migrations, seed data, and Edge Functions
  api/               Server-side API boundary and integration points
packages/
  shared-types/      Shared domain and API types
  validation/        Shared request and form validation
  ui/                Cross-application UI primitives where appropriate
  utilities/         Framework-agnostic helpers
docs/                Product, architecture, data, security, and delivery docs
infrastructure/      Deployment and operational configuration
```

## Product scope

### First release

- Patient accounts and patient profiles.
- Verified general medical professionals.
- Two consultation entry paths: **Consult Now** and **Book Appointment**.
- Short patient intake before either consultation path.
- Matching to a currently available professional for immediate consultations.
- Future availability search and slot reservation for scheduled appointments.
- Video and appointment-scoped chat consultations.
- Clinical notes, assessments, prescriptions, and test requests.
- Patient-accessible consultation reports and history.

### Later phases

Nursing and home care, therapy-specific workflows, pharmacies, laboratories, hospitals, fulfilment, and other integrations are planned as separate modules. Their folders do not imply that those services are part of the first release.

## Architecture principles

1. **Two active applications, one platform.** Patient and professional experiences are separate deployable frontends over shared backend services.
2. **Backend is authoritative.** Availability, matching, booking, permissions, consultation state, and medical records are enforced server-side.
3. **Patient-centred records.** Clinical encounters, prescriptions, test requests, and reports are linked to the patient and the originating consultation.
4. **Role and scope aware.** Professional permissions must reflect verified credentials and applicable scope of practice; a user-facing role label alone never grants clinical privileges.
5. **Secure by default.** Health data requires least-privilege access, Row Level Security, auditability, and controlled document access.
6. **Unbranded by design.** Avoid hard-coded product names, logos, and brand-specific styling until a product identity is chosen.

## Getting started

The repository is being scaffolded. The application directories currently contain architecture notes rather than runnable app implementations.

Prerequisites for the planned workspace:

- Node.js (current LTS)
- pnpm 10+

Install workspace dependencies after the first application packages are added:

```bash
pnpm install
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/PRD.md](docs/PRD.md), and [docs/ROADMAP.md](docs/ROADMAP.md) before implementing features.

## Development status

This repository scaffold establishes boundaries and product contracts. It does not yet represent a working clinical system and must not be used with real patient data until authentication, authorization, clinical workflows, security controls, and operational safeguards are implemented and tested.
