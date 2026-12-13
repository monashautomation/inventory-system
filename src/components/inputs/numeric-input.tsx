import { ChevronDown, ChevronUp } from "lucide-react";
import { forwardRef, useCallback, useEffect, useState, useRef } from "react";
import { NumericFormat, type NumericFormatProps } from "react-number-format";
import { Button } from "@monashautomation/ui/button";
import { Input } from "@monashautomation/ui/input";

export interface NumberInputProps
  extends Omit<NumericFormatProps, "value" | "onValueChange"> {
  stepper?: number;
  thousandSeparator?: string;
  placeholder?: string;
  defaultValue?: number;
  min?: number;
  max?: number;
  value?: number; // Controlled value
  suffix?: string;
  prefix?: string;
  onValueChange?: (value: number | undefined) => void;
  fixedDecimalScale?: boolean;
  decimalScale?: number;
  className: string;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      stepper,
      thousandSeparator,
      placeholder,
      defaultValue,
      min = -Infinity,
      max = Infinity,
      onValueChange,
      fixedDecimalScale = false,
      decimalScale = 0,
      suffix,
      prefix,
      value: controlledValue,
      className,
      onBlur,
      ...props
    },
    ref,
  ) => {
    const internalRef = useRef<HTMLInputElement>(null); // Create an internal ref

    const combinedRef = ref ?? internalRef; // Use provided ref or internal ref

    const [value, setValue] = useState<number | undefined>(
      controlledValue ?? defaultValue,
    );

    // Every change goes through here, so the stepper buttons, arrow keys and the
    // clamp on blur tell the form too (they used to change only what was shown).
    const commit = useCallback(
      (next: number | undefined) => {
        setValue(next);
        onValueChange?.(next);
      },
      [onValueChange],
    );

    const handleIncrement = useCallback(() => {
      commit(
        value === undefined
          ? Math.max(stepper ?? 1, min)
          : Math.min(value + (stepper ?? 1), max),
      );
    }, [commit, value, stepper, min, max]);

    const handleDecrement = useCallback(() => {
      commit(
        value === undefined
          ? Math.max(-(stepper ?? 1), min)
          : Math.max(value - (stepper ?? 1), min),
      );
    }, [commit, value, stepper, min]);

    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (
          document.activeElement ===
          (combinedRef as React.RefObject<HTMLInputElement>).current
        ) {
          if (e.key === "ArrowUp") {
            handleIncrement();
          } else if (e.key === "ArrowDown") {
            handleDecrement();
          }
        }
      };

      window.addEventListener("keydown", handleKeyDown);

      return () => {
        window.removeEventListener("keydown", handleKeyDown);
      };
    }, [handleIncrement, handleDecrement, combinedRef]);

    useEffect(() => {
      if (controlledValue !== undefined) {
        setValue(controlledValue);
      }
    }, [controlledValue]);

    const handleChange = (
      values: { value: string; floatValue: number | undefined },
      sourceInfo: { source: string },
    ) => {
      // Our own commit() already reported programmatic changes.
      if (sourceInfo.source !== "event") return;
      const newValue = values.floatValue ?? undefined;
      setValue(newValue);
      onValueChange?.(newValue);
    };

    const handleBlur = () => {
      if (value === undefined) {
        // Field left empty: fall back to the smallest allowed value.
        if (Number.isFinite(min)) commit(min);
        return;
      }
      if (value < min) commit(min);
      else if (value > max) commit(max);
    };

    return (
      <div className={`flex items-center ${className}`}>
        <NumericFormat
          value={value}
          onValueChange={handleChange}
          thousandSeparator={thousandSeparator}
          decimalScale={decimalScale}
          fixedDecimalScale={fixedDecimalScale}
          allowNegative={min < 0}
          valueIsNumericString
          onBlur={(e) => {
            handleBlur();
            onBlur?.(e);
          }}
          max={max}
          min={min}
          suffix={suffix}
          prefix={prefix}
          customInput={Input}
          placeholder={placeholder}
          className="[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none rounded-r-none relative h-10"
          getInputRef={combinedRef} // Use combined ref
          {...props}
        />

        <div className="flex flex-col">
          <Button
            aria-label="Increase value"
            type="button"
            className="px-2 h-5 rounded-l-none rounded-br-none border-input border-l-0 border-b-[0.5px] focus-visible:relative"
            variant="outline"
            onClick={handleIncrement}
            disabled={value === max}
          >
            <ChevronUp size={15} />
          </Button>
          <Button
            aria-label="Decrease value"
            type="button"
            className="px-2 h-5 rounded-l-none rounded-tr-none border-input border-l-0 border-t-[0.5px] focus-visible:relative"
            variant="outline"
            onClick={handleDecrement}
            disabled={value === min}
          >
            <ChevronDown size={15} />
          </Button>
        </div>
      </div>
    );
  },
);
