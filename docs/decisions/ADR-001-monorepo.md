# ADR-001: Use a Monorepo for the HCP Platform

- **Status:** accepted
- **Date:** 2026-12-23

## Context

The platform has multiple user-facing applications and future provider portals, but they share identity, scheduling, consultation, clinical-record, and authorization contracts. Separate repositories from the beginning would increase coordination overhead and make shared contracts easier to drift.

## Decision

Use one Git repository with independently deployable web applications under apps/, backend implementation under backend/, reusable contracts under packages/, and product/engineering documentation under docs/.

The first-release applications are:
- a mobile-first, responsive patient web application;
- a desktop-first, responsive medical professionals web application.

Both are accessed through browsers and use the same backend. Future pharmacy, laboratory, hospital, nursing/home-care, and other provider experiences will also be web applications when approved. Native mobile applications are not part of the current delivery plan.

## Consequences

- Shared types and validation can be versioned together.
- Applications can build and deploy independently.
- CI can be scoped to affected workspace packages.
- Browser-first delivery keeps early testing and access simple.
- The backend API remains independent of individual frontend layouts.
- Repository access is shared across modules; sensitive ownership boundaries may later require separate access controls or repositories.
- Teams must maintain clear package boundaries and avoid unnecessary cross-app coupling.
