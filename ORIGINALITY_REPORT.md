# ReachInbox — Code Similarity & Originality Report

**Scope:** Tasks 01–10 (`backend/src`, `frontend/src`)  
**Tool:** `jscpd` v4.0.4 (`--threshold 10 --reporters console`)

*(Note: `jscpd` is an internal code duplication / copy-paste detector used to maintain clean, DRY code; ESLint is a static code-quality and style linter. Neither tool is an external plagiarism detector.)*

## Measured `jscpd` Results

### Backend (`backend/src`)
- **Files analyzed:** 32 (TypeScript)
- **Total lines:** 3059
- **Total tokens:** 25900
- **Clones found:** 1 (`src/controllers/emailController.ts` lines 84–92 & 103–111 — legitimate Express handler preamble)
- **Duplicated lines:** 8 (**0.26%**)
- **Duplicated tokens:** 83 (**0.32%**)

### Frontend (`frontend/src`)
- **Files analyzed:** 40 (10 TypeScript, 14 JavaScript, 15 TSX, 1 CSS)
- **Total lines:** 3985
- **Total tokens:** 29711
- **Clones found:** 7 (small shared SVG icon & header/button JSX fragments across `Sidebar.tsx`, `DashboardPage.tsx`, `ComposeView.tsx`, `EmailDetailView.tsx`, `EmailListItem.tsx`)
- **Duplicated lines:** 83 (**2.08%**)
- **Duplicated tokens:** 485 (**1.63%**)

### Summary
- **Combined files analyzed:** 72
- **Combined total lines:** 7044
- **Combined duplicated lines:** 91 (**1.29%**, well below the 10% threshold)
