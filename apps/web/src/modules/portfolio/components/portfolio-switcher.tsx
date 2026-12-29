"use client";

import { startTransition, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { centavosSchema } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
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
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBRL } from "@/lib/format/brl";

import {
  archivePaperPortfolioAction,
  createPaperPortfolioAction,
  renamePaperPortfolioAction,
  restorePaperPortfolioAction,
  type PaperPortfolioActionResult,
} from "../portfolios-actions";
import type { PortfolioKind } from "../schema";
import { PORTFOLIO_NAME_MAX_LENGTH } from "../portfolio-name";
import { t } from "../strings";
import { portfolioHref, type PortfolioTab } from "../tab-links";

import { useDialogOpen, type ControlledDialogProps } from "./use-dialog-open";

export interface PortfolioOption {
  id: string;
  kind: PortfolioKind;
  name: string;
  startingCashCentavos: number | null;
  archived: boolean;
}

type PaperError = Extract<PaperPortfolioActionResult, { status: "error" }>["error"];

export type DeletePaperPortfolio = (input: {
  portfolioId: string;
}) => Promise<{ status: "ok" } | { status: "error"; error: Exclude<PaperError, "cap_reached"> }>;

const labels = t.portfolios;

function errorText(error: PaperError): string {
  return t.dashboard.errors[error];
}

// The unmistakable paper marker (DESIGN.md `--paper`): never the accent, never a risk color.
export function PaperMarker({ children }: { children?: ReactNode }) {
  return (
    <span
      data-testid="paper-marker"
      className="inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[11px] font-medium tracking-wide uppercase"
      style={{
        color: "var(--paper)",
        borderColor: "var(--paper)",
        background: "var(--paper-soft)",
      }}
    >
      {labels.paperMarker}
      {children}
    </span>
  );
}

function FormDialog({
  dialog = {},
  trigger,
  title,
  description,
  submitLabel,
  children,
  run,
  onDone,
}: {
  dialog?: ControlledDialogProps;
  trigger: ReactNode;
  title: string;
  description?: string;
  submitLabel: string;
  children: ReactNode;
  run: (data: FormData) => Promise<PaperPortfolioActionResult>;
  onDone: (result: Extract<PaperPortfolioActionResult, { status: "ok" }>) => void;
}) {
  const { controlled, open, setOpen } = useDialogOpen(dialog);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      {!controlled && (
        <DialogTrigger render={<Button type="button" variant="ghost" size="sm" />}>
          {trigger}
        </DialogTrigger>
      )}
      <DialogContent finalFocus={dialog.finalFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setPending(true);
            setError(null);
            startTransition(() => {
              run(data)
                .then((result) => {
                  setPending(false);
                  if (result.status === "ok") {
                    setOpen(false);
                    onDone(result);
                  } else {
                    setError(errorText(result.error));
                  }
                })
                .catch(() => {
                  setPending(false);
                  setError(t.dashboard.errors.unavailable);
                });
            });
          }}
        >
          {children}
          {error && (
            <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function text(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

export function CreatePaperPortfolioDialog({
  tab = "positions",
  ...dialog
}: ControlledDialogProps & { tab?: PortfolioTab }) {
  const router = useRouter();
  return (
    <FormDialog
      dialog={dialog}
      trigger={labels.create}
      title={labels.createTitle}
      description={labels.createDescription}
      submitLabel={labels.submitCreate}
      run={(data) =>
        createPaperPortfolioAction({
          name: text(data, "name"),
          startingCash: text(data, "startingCash"),
        })
      }
      onDone={(result) => {
        router.push(portfolioHref({ id: result.portfolioId, kind: "paper" }, tab));
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="paper-name">{labels.name}</Label>
        <Input
          id="paper-name"
          name="name"
          required
          maxLength={PORTFOLIO_NAME_MAX_LENGTH}
          autoComplete="off"
          placeholder={labels.namePlaceholder}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="paper-starting-cash">{labels.startingCash}</Label>
        <Input
          id="paper-starting-cash"
          name="startingCash"
          required
          inputMode="decimal"
          placeholder="100.000,00"
          className="font-mono tabular-nums"
        />
        <p className="text-muted-foreground text-[12px]">{labels.startingCashHint}</p>
      </div>
    </FormDialog>
  );
}

function PaperActionButton({
  label,
  run,
}: {
  label: string;
  run: () => Promise<PaperPortfolioActionResult>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setError(null);
          startTransition(() => {
            run()
              .then((result) => {
                setPending(false);
                if (result.status === "ok") router.refresh();
                else setError(errorText(result.error));
              })
              .catch(() => {
                setPending(false);
                setError(t.dashboard.errors.unavailable);
              });
          });
        }}
      >
        {label}
      </Button>
      {error && (
        <span role="alert" className="text-[11px]" style={{ color: "var(--danger)" }}>
          {error}
        </span>
      )}
    </span>
  );
}

function DeletePaperPortfolioDialog({
  portfolio,
  deleteAction,
  tab,
}: {
  portfolio: PortfolioOption;
  deleteAction: DeletePaperPortfolio;
  tab: PortfolioTab;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        {labels.delete}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.deleteTitle(portfolio.name)}</DialogTitle>
          <DialogDescription>{labels.deleteDescription}</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setOpen(false);
            }}
          >
            {labels.cancel}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => {
              setPending(true);
              setError(null);
              startTransition(() => {
                deleteAction({ portfolioId: portfolio.id })
                  .then((result) => {
                    setPending(false);
                    if (result.status === "ok") {
                      setOpen(false);
                      router.push(portfolioHref({ id: "", kind: "real" }, tab));
                    } else {
                      setError(errorText(result.error));
                    }
                  })
                  .catch(() => {
                    setPending(false);
                    setError(t.dashboard.errors.unavailable);
                  });
              });
            }}
          >
            {labels.confirmDelete}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// The Carteira's portfolio switcher (docs/adr/0085 "Carteira UI"): the real portfolio first, then
// each active paper one, then the archived ones; the selection lives in the URL (`?carteira=<id>`).
export function PortfolioSwitcher({
  portfolios,
  selectedId,
  deleteAction,
  tab = "positions",
}: {
  portfolios: PortfolioOption[];
  selectedId: string;
  deleteAction: DeletePaperPortfolio;
  tab?: PortfolioTab;
}) {
  const router = useRouter();
  const selected = portfolios.find((option) => option.id === selectedId);
  const real = portfolios.filter((option) => option.kind === "real");
  const active = portfolios.filter((option) => option.kind === "paper" && !option.archived);
  const archived = portfolios.filter((option) => option.kind === "paper" && option.archived);
  const nameOf = (option: PortfolioOption) => (option.kind === "real" ? labels.real : option.name);

  return (
    <div className="flex flex-col gap-2" data-testid="portfolio-switcher">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="portfolio-switcher" className="text-muted-foreground text-[12px]">
          {labels.switcherLabel}
        </Label>
        <Select
          items={portfolios.map((option) => ({ value: option.id, label: nameOf(option) }))}
          value={selectedId}
          onValueChange={(next) => {
            const target = portfolios.find((option) => option.id === next);
            if (target) router.push(portfolioHref(target, tab));
          }}
        >
          <SelectTrigger
            id="portfolio-switcher"
            aria-label={labels.switcherLabel}
            className="min-w-[200px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {real.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {nameOf(option)}
              </SelectItem>
            ))}
            {active.length > 0 && (
              <SelectGroup>
                <SelectSeparator />
                <SelectLabel>{labels.paperMarker}</SelectLabel>
                {active.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            {archived.length > 0 && (
              <SelectGroup>
                <SelectSeparator />
                <SelectLabel>{labels.archivedGroup}</SelectLabel>
                {archived.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
          </SelectContent>
        </Select>
        {selected?.kind === "paper" && (
          <>
            <PaperMarker />
            {selected.startingCashCentavos !== null && (
              <span className="text-muted-foreground text-[12px]">
                {labels.startingCash}{" "}
                <span className="text-foreground font-mono tabular-nums">
                  {formatBRL(centavosSchema.parse(selected.startingCashCentavos))}
                </span>
              </span>
            )}
          </>
        )}
        {selected?.kind === "paper" && (
          <>
            <FormDialog
              trigger={labels.rename}
              title={labels.renameTitle}
              submitLabel={labels.submitRename}
              run={(data) =>
                renamePaperPortfolioAction({ portfolioId: selected.id, name: text(data, "name") })
              }
              onDone={() => {
                router.refresh();
              }}
            >
              <div className="flex flex-col gap-1">
                <Label htmlFor="paper-rename">{labels.name}</Label>
                <Input
                  id="paper-rename"
                  name="name"
                  required
                  maxLength={PORTFOLIO_NAME_MAX_LENGTH}
                  autoComplete="off"
                  defaultValue={selected.name}
                />
              </div>
            </FormDialog>
            {selected.archived ? (
              <PaperActionButton
                label={labels.restore}
                run={() => restorePaperPortfolioAction({ portfolioId: selected.id })}
              />
            ) : (
              <PaperActionButton
                label={labels.archive}
                run={() => archivePaperPortfolioAction({ portfolioId: selected.id })}
              />
            )}
            <DeletePaperPortfolioDialog
              portfolio={selected}
              deleteAction={deleteAction}
              tab={tab}
            />
          </>
        )}
      </div>
      {selected?.kind === "paper" && (
        <p className="text-[12px]" style={{ color: "var(--paper)" }}>
          {labels.paperNotice}
        </p>
      )}
    </div>
  );
}
