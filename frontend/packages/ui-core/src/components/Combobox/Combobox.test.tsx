import { fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@nexus/i18n";
import { Combobox, type ComboboxProps } from "./Combobox";

const OPTIONS = [
  { value: "a", label: "Arun K", hint: "MAT-1" },
  { value: "b", label: "Arun P", hint: "MAT-2" },
];

function Harness(props: Partial<ComboboxProps>) {
  const [value, setValue] = useState(props.value ?? "");
  return (
    <Combobox
      label="Learner"
      options={OPTIONS}
      onSearch={() => undefined}
      {...props}
      value={value}
      valueLabel={OPTIONS.find((row) => row.value === value)?.label ?? ""}
      onChange={(next) => {
        setValue(next);
        props.onChange?.(next);
      }}
    />
  );
}

const inEnglish = {
  wrapper: ({ children }: { children?: ReactNode }) => (
    <I18nProvider locale="en">{children}</I18nProvider>
  ),
};

describe("Combobox", () => {
  it("opens while typing and chooses with the keyboard", () => {
    const onSearch = vi.fn();
    const onChange = vi.fn();
    render(<Harness onSearch={onSearch} onChange={onChange} total={41} />, inEnglish);
    const field = screen.getByRole("combobox", { name: "Learner" });
    expect(field).toHaveAttribute("aria-expanded", "false");
    fireEvent.change(field, { target: { value: "arun" } });
    expect(onSearch).toHaveBeenLastCalledWith("arun");
    expect(field).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("status")).toHaveTextContent("41");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    const second = screen.getByRole("option", { name: "Arun P MAT-2" });
    expect(field).toHaveAttribute("aria-activedescendant", second.id);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("b");
    expect(field).toHaveValue("Arun P");
    expect(field).toHaveAttribute("aria-expanded", "false");
  });

  it("chooses with a tap, and an emptied field takes the choice back", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />, inEnglish);
    const field = screen.getByRole("combobox", { name: "Learner" });
    fireEvent.click(field);
    fireEvent.click(screen.getByRole("option", { name: "Arun K MAT-1" }));
    expect(field).toHaveValue("Arun K");
    fireEvent.change(field, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("leaves the choice as it was after Escape, which does not reach the dialog", () => {
    const outside = vi.fn();
    render(
      <div role="presentation" onKeyDown={outside}>
        <Harness value="a" />
      </div>,
      inEnglish,
    );
    const field = screen.getByRole("combobox", { name: "Learner" });
    fireEvent.change(field, { target: { value: "xyz" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toHaveValue("Arun K");
    expect(outside).not.toHaveBeenCalled();
  });

  it("does not choose from an old list while the next one loads, and says when nothing fits", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Harness loading onChange={onChange} />, inEnglish);
    const field = screen.getByRole("combobox", { name: "Learner" });
    fireEvent.change(field, { target: { value: "a" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    rerender(<Harness options={[]} onChange={onChange} />);
    expect(screen.getByRole("status")).toHaveTextContent("Nobody found");
  });
});
