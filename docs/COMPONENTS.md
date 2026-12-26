# Components map

> One line per component: name → package → purpose → story. Update in the same task that adds a component.

| Component | Package | Purpose | Story |
|---|---|---|---|
| `Button` | `@nexus/ui-core` | Primary, secondary, ghost and danger actions with loading and `asChild` support | `Components/Button` |
| `IconButton` | `@nexus/ui-core` | Square icon-only button requiring an accessible `aria-label` | `Components/IconButton` |
| `Badge` | `@nexus/ui-core` | Compact pill status label (`neutral`, `brand`, `info`, `success`, `warning`, `danger`) | `Components/Badge` |
| `Paper` | `@nexus/ui-core` | Localized letterhead, draft and confidential markings, A4, Letter, 58/80 mm rolls and cards. Use `printPaper` after fresh authorization. | `Components/Paper` |
| `Card` | `@nexus/ui-core` | Surface container with optional header title, actions and footer | `Components/Card` |
| `StatCard` | `@nexus/ui-core` | KPI card with label, tabular figure, semantic caption and skeleton loading state | `Components/StatCard` |
| `Skeleton` | `@nexus/ui-core` | Reduced-motion-safe decorative loading placeholder | `Components/Skeleton` |
| `Meter` | `@nexus/ui-core` | Labelled usage meter (`role="meter"`) with normal / warning / danger tones by threshold, unlimited and loading states, RTL fill | `Components/Meter` |
| `SeriesChart` | `@nexus/ui-core` | One series as bars, line, pie (up to 6 parts) or one number; token colours, mirrored in RTL, `role="img"` with a text from the caller, who shows the numbers beside it | `Components/SeriesChart` |
| `FigureCard` | `@nexus/ui-core` | One dashboard figure with its change in words, last update, incomplete-data warning, no-data and loading states (NEX-851) | `Components/FigureCard` |
| `TrendCard` / `ComparisonCard` | `@nexus/ui-core` | `SeriesChart` line or bars in a card, with the numbers in a table below, last update and incomplete-data warning (NEX-851) | `Components/TrendCard`, `Components/ComparisonCard` |
| `AttentionList` | `@nexus/ui-core` | What waits for the viewer: linked title, reason, count and urgency in words; says when nothing is waiting (NEX-851) | `Components/AttentionList` |
| `Field` | `@nexus/ui-core` | Form wrapper pairing label, required indicator, description and `role="alert"` error | `Components/Field` |
| `Input` | `@nexus/ui-core` | Single-line text/numeric input with logical leading/trailing slots and ARIA wiring | `Components/Input` |
| `ColorField` | `@nexus/ui-core` | Colour token input combining live swatch, native colour picker and hex text field | `Components/ColorField` |
| `Textarea` | `@nexus/ui-core` | Multi-line text input sharing `Field` labels, error states and ref forwarding | `Components/Textarea` |
| `Select` | `@nexus/ui-core` | Native select with `<optgroup>` runs, placeholder and RTL-safe indicator | `Components/Select` |
| `Checkbox` | `@nexus/ui-core` | Radix checkbox supporting checked, unchecked and indeterminate states | `Components/Checkbox` |
| `CheckboxMatrix` | `@nexus/ui-core` | Rows × columns of checkboxes with group headers, read-only columns, RTL-aware arrow-key grid navigation and a card list below `md` | `Components/CheckboxMatrix` |
| `Switch` | `@nexus/ui-core` | Radix toggle switch with RTL-mirrored thumb transition | `Components/Switch` |
| `AppShell` | `@nexus/ui-core` | Responsive app layout with desktop sidebar, mobile Radix drawer, skip link and `useAppShell` | `Components/AppShell` |
| `NavItem` | `@nexus/ui-core` | Sidebar navigation item with icon, active state, `asChild` support and auto-close in mobile drawer | `Components/NavItem` |
| `Modal` | `@nexus/ui-core` | Accessible Radix dialog (`md`, `lg`, `xl`) with localized close chrome and focus trap | `Components/Modal` |
| `Tabs` | `@nexus/ui-core` | Accessible Radix tabs with scrollable tab list and active logical underline | `Components/Tabs` |
| `ToastProvider` | `@nexus/ui-core` | Radix toast notifications (`info`, `success`, `warning`, `danger`) with `useToast` hook | `Components/Toast` |
| `EmptyState` | `@nexus/ui-core` | Centered empty or error state with localized fallback headings and optional action | `Components/EmptyState` |
| `Banner` | `@nexus/ui-core` | Full-width status banner (`role="status"`, tones `info` and `warning`) with title and body text | `Components/Banner` |
| `DemoBanner` | `@nexus/ui-core` | Prototype mock-data notice banner (`role="note"`) with localized default text | `Components/DemoBanner` |
| `SyncStatus` | `@nexus/ui-core` | Props-driven offline sync indicator (`synced`, `pending`, `syncing`, `conflict`, `offline`, `error`) | `Components/SyncStatus` |
| `DataTable` | `@nexus/ui-core` | TanStack Table with sortable columns, D15 offset pagination, mobile 360px cards, loading/empty/error states | `Components/DataTable` |
| `JobSteps` | `@nexus/ui-control` | Ordered steps of a long-running job (provisioning, offboarding, tenant moves); status icon + status text from the caller (never colour alone), token colours, RTL-safe; used by P04 and P18 (NEX-075) | `Control/JobSteps` |
