import * as React from "react";
import { ChevronDown } from "lucide-react";
import { useText } from "@nexus/i18n";
import { cn } from "../../lib/cn";
import { Field, getDescribedBy } from "../Field/Field";

export interface ComboboxOption {
  value: string;
  label: string;
  /** Second line, e.g. a number that tells two people with the same name apart. */
  hint?: string | undefined;
}

export interface ComboboxProps {
  id?: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  containerClassName?: string;
  className?: string;
  /** Options that fit the typed words; the caller looks them up. */
  options: readonly ComboboxOption[];
  /** How many fit in all; more than `options` shows a hint to type more. */
  total?: number;
  loading?: boolean;
  /** Shown in place of the list when the lookup failed. */
  failed?: string;
  value: string;
  /** Text of the chosen value, which need not be among `options`. */
  valueLabel: string;
  onChange: (value: string) => void;
  /** Typed words; an empty text when the list opens or closes. */
  onSearch: (text: string) => void;
}

/** A field to find one of many by typing (WAI-ARIA combobox with a list box). */
export const Combobox = React.forwardRef<HTMLInputElement, ComboboxProps>((props, ref) => {
  const { label, description, error, required = false, disabled = false, placeholder } = props;
  const { options, total, loading = false, failed, value, valueLabel, onChange, onSearch } = props;
  const t = useText();
  const generatedId = React.useId();
  const id = props.id ?? generatedId;
  const listId = `${id}-list`;
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState<string | null>(null);
  const [active, setActive] = React.useState(0);
  const list = React.useRef<HTMLUListElement>(null);

  React.useEffect(() => setActive(0), [options]);
  React.useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active, open]);

  const close = () => {
    setOpen(false);
    setText(null);
    onSearch("");
  };
  const choose = (option: ComboboxOption | undefined) => {
    if (!option) return;
    onChange(option.value);
    close();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((now) => Math.max(0, Math.min(options.length - 1, now + step)));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      // While the next answer is on its way the list still shows the last one.
      if (!loading) choose(options[active]);
    } else if (event.key === "Escape" && open) {
      // Closes the list, not the dialog around it.
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  const status = failed
    ? failed
    : loading && options.length === 0
      ? t("common.loading")
      : options.length === 0
        ? t("common.find.none")
        : total !== undefined && total > options.length
          ? t("common.find.more", { shown: options.length, total })
          : null;

  return (
    <Field
      label={label}
      htmlFor={id}
      description={description}
      error={error}
      required={required}
      className={props.containerClassName}
    >
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          required={required}
          disabled={disabled}
          placeholder={placeholder ?? t("common.find.placeholder")}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-busy={loading}
          aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={getDescribedBy(id, Boolean(description), Boolean(error))}
          value={text ?? valueLabel}
          onFocus={(event) => event.currentTarget.select()}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            setOpen(true);
            onSearch(next);
            if (next === "" && value !== "") onChange("");
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
          className={cn(
            "h-10 w-full rounded-md border bg-bg-surface ps-3 pe-10 font-sans text-body text-text-primary placeholder:text-text-muted transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-ground",
            "disabled:pointer-events-none disabled:opacity-50",
            error ? "border-danger" : "border-border-strong",
            props.className,
          )}
        />
        <span
          className="absolute end-3 inset-y-0 flex items-center pointer-events-none text-text-muted"
          aria-hidden="true"
        >
          <ChevronDown className="h-4 w-4" />
        </span>
        <div
          className={cn(
            "absolute inset-x-0 top-full z-20 mt-1 rounded-md border border-border-default bg-bg-surface shadow-lg",
            !open && "hidden",
          )}
        >
          <ul
            ref={list}
            id={listId}
            role="listbox"
            // Keeps the focus in the field, so a tap on a row or the scroll bar is not a blur first.
            onMouseDown={(event) => event.preventDefault()}
            aria-label={typeof label === "string" ? label : t("common.search")}
            className={cn("max-h-64 overflow-y-auto", options.length > 0 && "py-1")}
          >
            {options.map((option, index) => (
              // The keyboard works in the field, which names the active row (aria-activedescendant).
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                onClick={() => choose(option)}
                onMouseMove={() => setActive(index)}
                className={cn(
                  "flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3 px-3 py-1.5 text-body text-text-primary",
                  index === active && "bg-bg-raised",
                  option.value === value && "font-semibold",
                )}
              >
                <span className="min-w-0 break-words">{option.label}</span>
                {option.hint && (
                  <span className="font-mono text-number-sm text-text-secondary">
                    {option.hint}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p
            role="status"
            className={cn(
              "px-3 py-2 text-body-sm text-text-muted",
              status === null && "sr-only",
              options.length > 0 && "border-t border-border-default",
            )}
          >
            {open ? (status ?? t("common.find.count", { count: options.length })) : ""}
          </p>
        </div>
      </div>
    </Field>
  );
});

Combobox.displayName = "Combobox";
