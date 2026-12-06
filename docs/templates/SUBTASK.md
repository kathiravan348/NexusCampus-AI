# NEX-### S# — <short title>

**Parent:** `docs/tasks/stage-N/NEX-###.md` · **Status:** ready · **Attempts:** 0/3 · **Depends on:** — / S#
**Split by:** Codex / Gemini · **Builder:** Local (D142, `docs/LOCAL-BUILDS.md`)

## Goal
One sentence: what exists after this subtask that did not before.

## Read (max 4 files besides this one)
- `path/to/merged/file` — **pattern**: copy its structure, imports and naming
- `path/to/contract/or/type` — types to use

## Change (max 2 files, plus own lines in shared list files)
- Create `path/to/Name.tsx` — named export `Name`, props `{ … }` (exact types)
- Modify `path/to/index.ts` — add one line: `export { Name } from './Name';`

## Exact content
Everything the builder must not guess: element order, fields and their types, which key goes where, masking
and role rules, empty / loading / error states. No choices left.

## Text keys (all three languages here; the builder never translates)
| Key | en | hi | ta | Description |
|---|---|---|---|---|
| `m00.screen.element` | … | … | … | … |

## Test (the builder may not delete or weaken it)
File `path/to/Name.test.tsx`:
1. <input> → <expected result>
2. <input> → <expected result>

## Check (must pass: lint, typecheck and test of the package — tests alone let a model game them)
`fnm exec --using=24 -- pnpm --dir frontend --filter <package> run --sequential "/^(lint|typecheck|test)$/"`

## Checker list (mimo answers pass / fail per line)
- Only the files under Change are touched.
- Every visible string uses a message key; no hex values, font names, `left` / `right`.
- No `any`; named exports; file ≤ 300 lines.
- <task-specific line, e.g. "phone is masked unless the role may see it">

## Builder log
_(runner, one line per attempt: # · model · check pass/fail · checker pass/fail · last error ≤ 3 lines)_
