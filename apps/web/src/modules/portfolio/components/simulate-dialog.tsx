"use client";

import { startTransition, useState } from "react";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import type { SimulateResult, SimulateTarget } from "../paper-simulation";
import { t } from "../strings";

const labels = t.portfolios.simulate;
const NEW_TARGET = "__new__";

export type Simulate = (target: SimulateTarget) => Promise<SimulateResult>;

function errorText(error: Extract<SimulateResult, { status: "error" }>["error"]): string {
  switch (error) {
    case "invalid_input":
    case "not_found":
    case "cap_reached":
    case "no_session":
    case "unpriced":
    case "rate_limited":
      return labels.errors[error];
    default:
      return labels.errors.other;
  }
}

// "Simular" (docs/adr/0083 item 9), next to "Executei" on a plan and on a suggestion card: the
// caller's own server action, already bound to the plan or suggestion it simulates, writes the
// legs as paper fills in the paper portfolio picked here or a new one.
export function SimulateDialog({
  paperPortfolios,
  simulate,
}: {
  paperPortfolios: { id: string; name: string }[];
  simulate: Simulate;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(paperPortfolios[0]?.id ?? NEW_TARGET);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const value = (name: string) => {
      const raw = data.get(name);
      return typeof raw === "string" ? raw : "";
    };
    const chosen: SimulateTarget =
      target === NEW_TARGET
        ? { kind: "new", name: value("name"), startingCash: value("startingCash") }
        : { kind: "existing", portfolioId: target };
    setPending(true);
    setError(null);
    startTransition(() => {
      simulate(chosen)
        .then((result) => {
          setPending(false);
          if (result.status === "ok") setDone(result.portfolioId);
          else setError(errorText(result.error));
        })
        .catch(() => {
          setPending(false);
          setError(labels.errors.other);
        });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(null);
          setDone(null);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        {labels.action}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.title}</DialogTitle>
          <DialogDescription>{labels.description}</DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-[13px]">
              {labels.done}
            </p>
            <Link
              href={`/carteira?carteira=${done}`}
              className={buttonVariants({ variant: "default", className: "self-start" })}
            >
              {labels.open}
            </Link>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit(event.currentTarget);
            }}
          >
            <div className="flex flex-col gap-1">
              <Label htmlFor="simulate-target">{labels.target}</Label>
              <Select
                items={[
                  ...paperPortfolios.map((option) => ({ value: option.id, label: option.name })),
                  { value: NEW_TARGET, label: labels.newTarget },
                ]}
                value={target}
                onValueChange={(next) => {
                  if (typeof next === "string") setTarget(next);
                }}
              >
                <SelectTrigger id="simulate-target" aria-label={labels.target} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paperPortfolios.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_TARGET}>{labels.newTarget}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {target === NEW_TARGET && (
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="simulate-name">{t.portfolios.name}</Label>
                  <Input
                    id="simulate-name"
                    name="name"
                    required
                    maxLength={60}
                    autoComplete="off"
                    placeholder={t.portfolios.namePlaceholder}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="simulate-starting-cash">{t.portfolios.startingCash}</Label>
                  <Input
                    id="simulate-starting-cash"
                    name="startingCash"
                    required
                    inputMode="decimal"
                    placeholder="100.000,00"
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>
            )}
            {error && (
              <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {labels.submit}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
