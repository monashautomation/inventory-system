import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { NumberInput } from "@monashautomation/ui/number-input";

// The shared field as Inventory's forms use it: controlled, reporting every change.
function Controlled({
  initial,
  onValueChange,
  ...props
}: {
  initial: number;
  min?: number;
  max?: number;
  onValueChange: (v: number | undefined) => void;
}) {
  const [value, setValue] = useState<number | undefined>(initial);
  return (
    <NumberInput
      aria-label="Quantity"
      value={value}
      onValueChange={(v) => {
        setValue(v);
        onValueChange(v);
      }}
      {...props}
    />
  );
}

describe("NumberInput (shared)", () => {
  it("reports the new value when + is pressed", () => {
    const onValueChange = vi.fn();
    render(<Controlled initial={1} min={1} max={5} onValueChange={onValueChange} />);
    fireEvent.click(screen.getByLabelText("Increase"));
    expect(onValueChange).toHaveBeenLastCalledWith(2);
  });

  it("reports the new value when − is pressed, not below min", () => {
    const onValueChange = vi.fn();
    render(<Controlled initial={2} min={1} onValueChange={onValueChange} />);
    fireEvent.click(screen.getByLabelText("Decrease"));
    expect(onValueChange).toHaveBeenLastCalledWith(1);
    expect(screen.getByLabelText("Decrease")).toBeDisabled();
  });

  it("stops at max", () => {
    render(<Controlled initial={5} min={1} max={5} onValueChange={vi.fn()} />);
    expect(screen.getByLabelText("Increase")).toBeDisabled();
  });

  it("steps with the arrow keys", () => {
    const onValueChange = vi.fn();
    render(<Controlled initial={3} min={1} max={5} onValueChange={onValueChange} />);
    const input = screen.getByLabelText("Quantity");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(onValueChange).toHaveBeenLastCalledWith(4);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(onValueChange).toHaveBeenLastCalledWith(3);
  });

  it("clamps a typed value on blur and tells the form", () => {
    const onValueChange = vi.fn();
    render(<Controlled initial={1} min={1} max={5} onValueChange={onValueChange} />);
    const input = screen.getByLabelText("Quantity");
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.blur(input);
    expect(onValueChange).toHaveBeenLastCalledWith(5);
    expect(input).toHaveValue("5");
  });

  it("ignores letters", () => {
    render(<Controlled initial={2} onValueChange={vi.fn()} />);
    const input = screen.getByLabelText("Quantity");
    fireEvent.change(input, { target: { value: "2a" } });
    expect(input).toHaveValue("2");
  });
});
