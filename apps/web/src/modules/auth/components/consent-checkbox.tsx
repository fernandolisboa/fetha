import Link from "next/link";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

export function ConsentCheckbox({
  name,
  label,
  href,
  linkText,
}: {
  name: string;
  label: string;
  href: string;
  linkText: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Checkbox id={name} name={name} className="mt-0.5" />
      <Label htmlFor={name} className="block leading-snug">
        {label} (
        <Link href={href} className="underline underline-offset-4">
          {linkText}
        </Link>
        )
      </Label>
    </div>
  );
}
