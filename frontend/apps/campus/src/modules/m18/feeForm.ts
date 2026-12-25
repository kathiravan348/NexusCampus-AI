/** Minor units as the plain decimal text a money field shows, e.g. 240050 INR → `2400.50`. */
export function minorToMajor(minor: number, currency: string): string {
  let digits = 2;
  try {
    digits =
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    digits = 2;
  }
  if (digits === 0) return String(minor);
  const text = String(minor).padStart(digits + 1, "0");
  return `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/** A percentage typed with up to two decimals as basis points, or NaN: `12.5` → 1250. */
export function percentToBasisPoints(raw: string): number {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
}

export const basisPointsToPercent = (points: number) => String(points / 100);

interface Contract {
  safeParse(input: unknown):
    | { readonly success: true }
    | {
        readonly success: false;
        readonly error: { readonly issues: readonly { readonly path: readonly PropertyKey[] }[] };
      };
}

/** Paths of a form that the contract refuses, e.g. `lines.0.amount`. */
export function problemsOf(schema: Contract, input: unknown): ReadonlySet<string> {
  const parsed = schema.safeParse(input);
  return new Set(parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join(".")));
}

/** Moves the focus to the first field marked wrong, once React has marked it. */
export function focusFirstProblem(formId: string) {
  window.setTimeout(() => {
    document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });
}
