import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NumberInput } from "../numeric-input";

describe("NumberInput", () => {
  it("reports the new value when the up button is pressed", () => {
    const onValueChange = vi.fn();
    render(
      <NumberInput
        className=""
        value={1}
        min={1}
        max={5}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("Increase value"));
    expect(onValueChange).toHaveBeenLastCalledWith(2);
  });

  it("reports the new value when the down button is pressed, not below min", () => {
    const onValueChange = vi.fn();
    render(
      <NumberInput
        className=""
        value={2}
        min={1}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("Decrease value"));
    expect(onValueChange).toHaveBeenLastCalledWith(1);
  });

  it("stops at max", () => {
    const onValueChange = vi.fn();
    render(
      <NumberInput
        className=""
        value={5}
        min={1}
        max={5}
        onValueChange={onValueChange}
      />,
    );
    expect(screen.getByLabelText("Increase value")).toBeDisabled();
  });

  it("clamps a typed value on blur and tells the form", () => {
    const onValueChange = vi.fn();
    const onBlur = vi.fn();
    render(
      <NumberInput
        className=""
        aria-label="Quantity"
        value={1}
        min={1}
        max={5}
        onValueChange={onValueChange}
        onBlur={onBlur}
      />,
    );
    const input = screen.getByLabelText("Quantity");
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.blur(input);
    expect(onValueChange).toHaveBeenLastCalledWith(5);
    expect(onBlur).toHaveBeenCalled();
  });
});
