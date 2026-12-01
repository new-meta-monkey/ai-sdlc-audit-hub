# Project Constraints — orders-platform

- **Unit Test Coverage:** >= 80% on modified code (relaxed in `fast-track-poc`)
- **Snyk SCA & SAST:** 0 Critical, 0 High before PR merge
- **Web Accessibility (FE):** WCAG 2.2 AA — 0 Critical, 0 Serious
- **DB Migrations:** Mandatory rollback script + expand-and-contract DDL
- **Contracts:** Freeze OpenAPI 3.1 under `contracts/` before parallel FE/BE build
