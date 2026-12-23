# ADR-001: Use a Monorepo for the HCP Platform

- **Status:** accepted
- **Date:** 2026-12-23

## Context

The platform has multiple user-facing applications and future provider portals, but they share identity, scheduling, consultation, clinical-record, and authorization contracts. Separate repositories from the beginning would increase coordination overhead and make shared contracts easier to drift.

## Decision

Use one Git repository with independently deployable applications under apps/, backend implementation under backend/, reusable contracts under packages/, and product/engineering documentation under docs/.

The initial active applications are the patient mobile app and medical professionals web portal. Pharmacy, laboratory, and hospital are reserved for later phases.

## Consequences

- Shared types and validation can be versioned together.
- Applications can build and deploy independently.
- CI can be scoped to affected workspace packages.
- Repository access is shared across modules; sensitive ownership boundaries may later require separate access controls or repositories.
- Teams must maintain clear package boundaries and avoid unnecessary cross-app coupling.
