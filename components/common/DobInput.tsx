"use client";

import React, { useState, useEffect } from "react";
import { Calendar } from "lucide-react";
import { isoToDisplayDob, maskDobInput, normalizeDobToIso } from "@/lib/dates";

interface DobInputProps {
  id?: string;
  value?: string | null; // ISO YYYY-MM-DD
  required?: boolean;
  className?: string;
  onChangeIso: (isoDob: string) => void;
  onBlurIso?: (isoDob: string) => void;
}

/**
 * Standard DD/MM/YYYY Date of Birth input matching passport order.
 * Displays DD/MM/YYYY while storing canonical ISO YYYY-MM-DD.
 */
export function DobInput({
  id,
  value,
  required,
  className = "",
  onChangeIso,
  onBlurIso,
}: DobInputProps) {
  const [display, setDisplay] = useState(() => isoToDisplayDob(value));

  useEffect(() => {
    const formatted = isoToDisplayDob(value);
    if (formatted) {
      setDisplay(formatted);
    } else if (!value) {
      setDisplay("");
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const masked = maskDobInput(e.target.value);
    setDisplay(masked);

    if (masked.length === 10) {
      const iso = normalizeDobToIso(masked);
      if (iso) {
        onChangeIso(iso);
      }
    } else if (masked.length === 0) {
      onChangeIso("");
    }
  };

  const handleBlur = () => {
    const iso = normalizeDobToIso(display);
    if (iso) {
      setDisplay(isoToDisplayDob(iso));
      onChangeIso(iso);
      onBlurIso?.(iso);
    } else if (!display.trim()) {
      onChangeIso("");
      onBlurIso?.("");
    } else {
      onBlurIso?.(value || "");
    }
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={10}
        required={required}
        value={display}
        onChange={handleChange}
        onBlur={handleBlur}
        placeholder="DD/MM/YYYY"
        className={`${className} pr-10`}
      />
      <Calendar className="w-4 h-4 text-[#6c6478] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
    </div>
  );
}

