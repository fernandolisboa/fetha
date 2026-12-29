"use client";

import { createContext, useContext, useState, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { t } from "../strings";
import type { PortfolioTab } from "../tab-links";

import type { AssetSearch } from "./asset-picker";
import { BackdatedSimulationDialog, type BackdatedBounds } from "./backdated-simulation-dialog";
import { ImportCashEntriesDialog } from "./import-cash-entries-dialog";
import { ImportFillsDialog } from "./import-fills-dialog";
import { CreatePaperPortfolioDialog } from "./portfolio-switcher";
import { RecordFillDialog, type PaperSessions } from "./record-fill-dialog";

type DialogName = "record" | "import" | "importCash" | "backdated" | "create";

export interface PortfolioActionsConfig {
  portfolioId: string;
  kind: "real" | "paper";
  archived: boolean;
  tab: PortfolioTab;
  // The empty state is on screen, so its buttons are the entry points to what it shows.
  empty: boolean;
  today: string;
  // Null when this portfolio takes no new fill.
  record: { paperSessions: PaperSessions | null } | null;
  // Null when a simulation in the past is not offered here.
  backdated: {
    search: AssetSearch;
    bounds: BackdatedBounds;
    paperPortfolios: { id: string; name: string }[];
    defaultPortfolioId: string | undefined;
  } | null;
}

interface PortfolioActions extends PortfolioActionsConfig {
  // A null opener is the header menu, whose item is gone by the time the dialog closes.
  openDialog: (name: DialogName, opener: HTMLElement | null) => void;
  menuTriggerRef: Ref<HTMLButtonElement>;
}

const PortfolioActionsContext = createContext<PortfolioActions | null>(null);

function usePortfolioActions(): PortfolioActions {
  const actions = useContext(PortfolioActionsContext);
  if (!actions) throw new Error("PortfolioActionsProvider is missing");
  return actions;
}

// Holds which dialog is open for the header menu and the empty state alike. The dialogs live
// here, outside both, so a result they show survives the empty state leaving the page.
export function PortfolioActionsProvider({
  children,
  ...config
}: PortfolioActionsConfig & { children: ReactNode }) {
  const [open, setOpen] = useState<DialogName | null>(null);
  // State, not refs: the dialogs receive the function that reads them while rendering.
  const [menuTrigger, setMenuTrigger] = useState<HTMLButtonElement | null>(null);
  const [returnTo, setReturnTo] = useState<HTMLElement | null>(null);

  function openDialog(name: DialogName, opener: HTMLElement | null) {
    setReturnTo(opener);
    setOpen(name);
  }

  function focusAfterClose() {
    return returnTo?.isConnected ? returnTo : (menuTrigger ?? true);
  }

  function controlled(name: DialogName) {
    return {
      open: open === name,
      onOpenChange: (next: boolean) => {
        setOpen(next ? name : null);
      },
      finalFocus: focusAfterClose,
    };
  }

  const { portfolioId, kind, today, record, backdated, tab } = config;

  return (
    <PortfolioActionsContext value={{ ...config, openDialog, menuTriggerRef: setMenuTrigger }}>
      {children}
      {record && (
        <RecordFillDialog
          {...controlled("record")}
          today={today}
          portfolioId={portfolioId}
          paperSessions={record.paperSessions}
        />
      )}
      {kind === "real" && (
        <>
          <ImportFillsDialog {...controlled("import")} />
          <ImportCashEntriesDialog {...controlled("importCash")} />
        </>
      )}
      {backdated && (
        <BackdatedSimulationDialog
          {...controlled("backdated")}
          source={{ kind: "asset", search: backdated.search }}
          paperPortfolios={backdated.paperPortfolios}
          bounds={backdated.bounds}
          defaultPortfolioId={backdated.defaultPortfolioId}
        />
      )}
      <CreatePaperPortfolioDialog {...controlled("create")} tab={tab} />
    </PortfolioActionsContext>
  );
}

export function PortfolioHeaderActions() {
  const { kind, empty, record, backdated, openDialog, menuTriggerRef } = usePortfolioActions();
  const real = kind === "real";
  const imports = real && !empty;
  const importCash = real;
  const simulate = backdated !== null && !(empty && !real);
  const create = !(empty && real);
  const fromMenu = (name: DialogName) => () => {
    openDialog(name, null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {record && !empty && (
        <Button
          type="button"
          onClick={(event) => {
            openDialog("record", event.currentTarget);
          }}
        >
          {t.dashboard.recordFill}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button ref={menuTriggerRef} type="button" variant="outline" />}
        >
          {t.dashboard.moreActions}
          <ChevronDown aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-52">
          <DropdownMenuLinkItem render={<Link href="/carteira/nova-operacao" />}>
            {t.list.newOperation}
          </DropdownMenuLinkItem>
          {imports && (
            <DropdownMenuItem onClick={fromMenu("import")}>
              {t.dashboard.importSpreadsheet}
            </DropdownMenuItem>
          )}
          {importCash && (
            <DropdownMenuItem onClick={fromMenu("importCash")}>
              {t.dashboard.importCashSpreadsheet}
            </DropdownMenuItem>
          )}
          {simulate && (
            <DropdownMenuItem onClick={fromMenu("backdated")}>
              {t.backdated.action}
            </DropdownMenuItem>
          )}
          {create && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={fromMenu("create")}>
                {t.portfolios.create}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// The empty Carteira's ways to start; an archived portfolio has none.
export function EmptyPortfolioActions() {
  const { kind, archived, record, backdated, openDialog } = usePortfolioActions();
  if (archived) return null;
  const open = (name: DialogName) => (event: { currentTarget: HTMLElement }) => {
    openDialog(name, event.currentTarget);
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap items-center justify-center gap-2">
        {record && (
          <Button type="button" onClick={open("record")}>
            {t.dashboard.recordFill}
          </Button>
        )}
        {kind === "real" && (
          <Button type="button" variant="outline" onClick={open("import")}>
            {t.dashboard.importSpreadsheet}
          </Button>
        )}
        {kind === "paper" && backdated && (
          <Button type="button" variant="outline" onClick={open("backdated")}>
            {t.backdated.action}
          </Button>
        )}
      </div>
      {kind === "real" && (
        <div className="flex flex-col items-center gap-1">
          <Button type="button" variant="ghost" onClick={open("create")}>
            {t.portfolios.create}
          </Button>
          <p className="text-muted-foreground text-[12px]">{t.dashboard.emptyState.paperHint}</p>
        </div>
      )}
    </div>
  );
}
