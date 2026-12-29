"use client";

import Link from "next/link";
import { useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

import { FieldError } from "./field-error";

export function ConsentCheckbox({
  name,
  label,
  href,
  linkText,
  error,
}: {
  name: string;
  label: string;
  href: string;
  linkText: string;
  error: string | undefined;
}) {
  const [checked, setChecked] = useState(false);
  const errorId = `${name}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-2">
        {/* React resets the form after an action and this checkbox keeps its own
            state, so what is submitted is rendered from that same state. */}
        <Checkbox
          id={name}
          checked={checked}
          onCheckedChange={(next) => {
            setChecked(next);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="mt-0.5"
        />
        {checked ? <input type="hidden" name={name} value="on" /> : null}
        <Label htmlFor={name} className="block leading-snug">
          {label} (
          <Link href={href} className="underline underline-offset-4">
            {linkText}
          </Link>
          )
        </Label>
      </div>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </div>
  );
}
