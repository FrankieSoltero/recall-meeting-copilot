# Mistakes and Fixes

A running log of mistakes made during this project and how they were fixed.
One entry per lesson; newest last.

## Format

- **Date** — YYYY-MM-DD
- **Context** — what was being attempted
- **Mistake** — what went wrong
- **Fix** — what was changed
- **Lesson** — the rule to follow next time

---

## 2026-07-30 — `create-next-app` refuses a non-empty directory

- **Context:** Task 1, scaffolding Next.js into an existing repo root that
  already held `.gitignore`, `docs/`, `.soltero/`, a private PDF, and `.env`.
- **Mistake:** Assumed `create-next-app .` would merge into the existing
  directory. It aborted: "The directory recall_tech contains files that could
  conflict: .env, .soltero/, DXE Technical Interview.pdf".
- **Fix:** Scaffolded into a sibling temp directory (`scaffold-tmp/`), moved
  the generated files up to the repo root, merged the generated `.gitignore`
  with the pre-existing project entries, renamed the package back to
  `recall_tech`, and deleted the temp directory.
- **Lesson:** When bootstrapping a generator into a repo that already has
  content, scaffold into a temp directory and move the output in. Also
  re-check `.gitignore` afterwards — generators overwrite it wholesale.
