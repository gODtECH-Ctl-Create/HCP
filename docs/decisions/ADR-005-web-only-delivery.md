# ADR-005: Web-only delivery for the initial platform

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

HCP needs to be easy to access and test during its first release. Requiring users to install native applications would add distribution and testing friction before the patient-to-doctor workflow has been validated.

The platform serves different user groups with different interface needs. Patients primarily need a simple experience that works well on mobile browsers. Medical professionals need a wider, information-rich workspace, usually on desktop. Future provider organizations and teams will also need browser-accessible workflows.

## Decision

All HCP user-facing applications are web applications for the current delivery plan.

- Patient web app: mobile-first and responsive.
- Medical professionals web app: desktop-first and responsive, with essential smaller-screen workflows.
- Future pharmacy, laboratory, hospital, nursing/home-care, and other provider experiences: web applications when those modules are approved.

The applications may be independently deployed, but they use one shared backend and common identity and authorization services. No native Android/iOS app or app-store distribution is a first-release dependency.

## Consequences

- Users can access HCP through a browser without installing an application.
- The professionals interface can use desktop screen width for schedules, queues, patient context, and clinical documentation.
- Patient flows remain accessible on mobile browsers.
- The backend and API contracts remain independent of frontend layout and can support future clients if a native application is justified later.
- Responsive behaviour, browser compatibility, accessibility, and session security must be tested for each web app.
- Native application work is not included in the current roadmap and must be separately justified and planned.
