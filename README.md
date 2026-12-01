# lorreslime

Built with [TanStack Start](https://tanstack.com/start/latest) (React 19, Vite, file-based routing) and plain CSS (no Tailwind, no CSS-in-JS).

## Requirements

- Node.js 24 (see `.nvmrc`) and npm
- **NixOS / Nix users:** run `nix develop` (or let direnv load `.envrc`). The dev shell provides Node and
  Nix-built Playwright browsers, because the browsers Playwright downloads won't run on NixOS.

## Getting started

```bash
npm install          # also installs git hooks (lefthook)
npm run dev          # http://localhost:3000
```

## Scripts

| Script                    | What it does                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `npm run dev`             | Dev server with HMR on port 3000                                                            |
| `npm run build`           | Production build (client + SSR) into `dist/`                                                |
| `npm run preview`         | Serve the production build locally                                                          |
| `npm run typecheck`       | `tsc --noEmit`                                                                              |
| `npm run lint`            | [oxlint](https://oxc.rs/docs/guide/usage/linter), including type-aware rules; warnings fail |
| `npm run lint:fix`        | oxlint with autofix                                                                         |
| `npm run lint:css`        | [Stylelint](https://stylelint.io) on `src/**/*.css`; warnings fail                          |
| `npm run lint:css:fix`    | Stylelint with autofix                                                                      |
| `npm run format`          | Format everything with [oxfmt](https://oxc.rs/docs/guide/usage/formatter)                   |
| `npm run format:check`    | Check formatting without writing                                                            |
| `npm run check`           | format:check, lint, lint:css, typecheck and build, in that order (same as CI)               |
| `npm run test:e2e`        | Playwright end-to-end suite                                                                 |
| `npm run test:e2e:ui`     | Playwright UI mode                                                                          |
| `npm run test:e2e:report` | Open the last HTML report                                                                   |

## Testing strategy

**This project has no unit tests. All automated testing is end-to-end with [Playwright](https://playwright.dev).**

- Specs live in `e2e/` as `*.spec.ts` files.
- Import `test` and `expect` from `e2e/fixtures.ts`, not from `@playwright/test`. The fixtures add:
  - `consoleErrors`: console errors and uncaught page errors collected during the test
  - `expectNoA11yViolations()`: an axe-core WCAG 2.2 AA scan of the current page
- The suite runs against a **production build** (`vite build` + `vite preview` on port 4173), so it
  exercises real SSR and hydration. Locally, an already-running server on that port is reused.
- Projects: Chromium, Firefox, WebKit and mobile Chrome (Pixel 7). Pick one with `--project=chromium`.
- Set `E2E_BASE_URL=https://…` to run the suite against a deployed environment instead of a local build.
- Prefer role- and label-based locators (`getByRole`, `getByLabel`) over CSS selectors.

First run on a non-Nix machine: `npx playwright install --with-deps`.

`@playwright/test` is pinned to an exact version (currently 1.64.1) that matches the Nix browsers in
`flake.lock`. To upgrade, run `nix flake update`, then install the matching version:
`npm i -D -E @playwright/test@$(nix eval --raw --inputs-from . nixpkgs#playwright-driver.version)`.
The dev shell prints a warning if the two drift apart.

## Tooling

- **Linting:** oxlint (`.oxlintrc.json`) with the typescript, react, jsx-a11y, import, unicorn, oxc and
  promise plugins. Type-aware rules such as `no-floating-promises` run through `oxlint-tsgolint`.
- **CSS linting:** Stylelint (`stylelint.config.mjs`) with `stylelint-config-standard`, plus allowances for
  CSS Modules (`:global`, `:local`, `composes`). Class names must be kebab-case or camelCase. oxfmt handles
  CSS formatting; Stylelint only checks correctness and conventions.
- **Formatting:** oxfmt (`.oxfmtrc.json`): no semicolons, single quotes, 100-column lines, sorted imports
  and a sorted `package.json`. It formats CSS too.
- **Git hooks:** lefthook (`lefthook.yml`). Pre-commit formats staged files and lints them (oxlint for JS/TS, Stylelint for CSS); pre-push runs the typecheck.
- **CI:** `.github/workflows/ci.yml` runs `check`, then the e2e suite in parallel for each browser and
  uploads HTML reports.
- **Editor:** VS Code recommendations are in `.vscode/extensions.json`. The oxc extension handles
  format-on-save and lint fixes.

## Styling

Plain CSS, no framework.

- **Global styles:** `src/styles.css` holds the reset, base element styles and design tokens as CSS
  custom properties (`--color-*`, `--space-*`, `--text-*`, …), organised in `@layer reset, tokens, base`.
  Light and dark mode follow the OS through `color-scheme` and `light-dark()`.
- **Component styles:** put them in a CSS Module next to the component, e.g. `Button.module.css`, and import
  it with `import styles from './Button.module.css'`. Class names are scoped automatically. Write them in
  kebab-case or camelCase; you always access them in camelCase (`styles.primaryButton`).
- Use the tokens rather than hard-coded values, so theming stays in one place.

## Project layout

```
src/
  routes/          # file-based routes (__root.tsx is the HTML shell)
  router.tsx       # router factory
  routeTree.gen.ts # generated by the router plugin; do not edit
  styles.css       # global styles: cascade layers, design tokens, reset
e2e/               # Playwright specs and fixtures
```

`#/*` resolves to `src/*` (via `package.json` `imports` and `tsconfig` paths).
