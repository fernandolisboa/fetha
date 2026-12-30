"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  quantitySchema,
  tickerSchema,
  type ContemplatedLeg,
  type Structure,
} from "@fetha/contracts";
import type { LimitBreach, OperationPricing } from "@fetha/engine";

import { standaloneLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ErrorNotice } from "@/components/error-notice";
import type { OperationChatButton } from "@/components/operation-chat-button";
import { Panel } from "@/modules/shell/client";

import {
  BackdatedSimulationDialog,
  type BackdatedBounds,
} from "../components/backdated-simulation-dialog";
import { loadChainAction, priceOperationAction, saveOperationAction } from "../operations-actions";
import { t } from "../strings";

import { DISPLAYED_NOTE_CODES } from "./displayed-notes";
import { GreeksPanel } from "./greeks-panel";
import { isQuantityDraftInvalid, readyToPrice, withQuantityDraft } from "./leg-quantity";
import { LegsTable } from "./legs-table";
import { PayoffChart, payoffChartTitle } from "./payoff-chart";
import { RiskNotice } from "./risk-notice";
import { StatBlocks } from "./stat-blocks";
import type { BuilderChain, BuilderLeg } from "./types";

const DEFAULT_STRUCTURE_ID = "long-call";

type LoadedChain = BuilderChain & { underlying: string };

function legsForStructure(structure: Structure, underlying: string): BuilderLeg[] {
  return structure.legs.map((template) => ({
    template,
    leg:
      template.role === "stock" && tickerSchema.safeParse(underlying).success
        ? {
            role: "stock",
            side: template.side,
            ticker: underlying,
            quantity: quantitySchema.parse(template.ratio),
          }
        : null,
    valuation: null,
  }));
}

// A builder opened from a suggestion (docs/adr/0067) starts on its legs, matched to the
// structure's templates by position, role and side.
function withInitialLegs(legs: BuilderLeg[], initial: readonly ContemplatedLeg[]): BuilderLeg[] {
  return legs.map((builderLeg, index) => {
    const leg = initial[index];
    return leg && leg.role === builderLeg.template.role && leg.side === builderLeg.template.side
      ? { ...builderLeg, leg }
      : builderLeg;
  });
}

function applyValuations(legs: BuilderLeg[], pricing: OperationPricing): BuilderLeg[] {
  return legs.map((builderLeg, index) => ({
    ...builderLeg,
    valuation: pricing.legs[index] ?? null,
  }));
}

function breachSignature(breaches: LimitBreach[]): string {
  return breaches
    .map((breach) => breach.limit)
    .sort()
    .join(",");
}

export function OperationBuilderForm({
  structures,
  hasRiskProfile,
  initialUnderlying = "",
  initialStructureId,
  initialLegs = [],
  backdated = null,
  ChatButton,
  refillKey = null,
}: {
  structures: Structure[];
  hasRiskProfile: boolean;
  initialUnderlying?: string;
  initialStructureId?: string;
  initialLegs?: ContemplatedLeg[];
  backdated?: { paperPortfolios: { id: string; name: string }[]; bounds: BackdatedBounds } | null;
  ChatButton?: OperationChatButton;
  // Names the chat answer the initial legs came from; a new one fills the form again.
  refillKey?: string | null;
}) {
  const router = useRouter();
  const [structureId, setStructureId] = useState(
    structures.find((candidate) => candidate.id === initialStructureId)?.id ??
      structures.find((candidate) => candidate.id === DEFAULT_STRUCTURE_ID)?.id ??
      structures[0]?.id ??
      "",
  );
  const structure = structures.find((candidate) => candidate.id === structureId) ?? structures[0];
  const [underlying, setUnderlying] = useState(initialUnderlying);
  const [chain, setChain] = useState<LoadedChain | null>(null);
  const [chainState, setChainState] = useState<"idle" | "loading" | "error" | "rate_limited">(
    "idle",
  );
  function filledLegs(filled: Structure): BuilderLeg[] {
    const templates = legsForStructure(filled, initialUnderlying);
    return filled.id === initialStructureId ? withInitialLegs(templates, initialLegs) : templates;
  }
  const [legs, setLegs] = useState<BuilderLeg[]>(() => (structure ? filledLegs(structure) : []));
  // The underlying the legs belong to: the field changes with every keystroke, the legs on blur.
  const [legsUnderlying, setLegsUnderlying] = useState(initialUnderlying);
  const [draftLegs, setDraftLegs] = useState<ContemplatedLeg[] | null>(null);
  const [pricing, setPricing] = useState<OperationPricing | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [request, setRequest] = useState<"price" | "save" | null>(null);
  const pricingRequestId = useRef(0);
  const chainRequestId = useRef(0);
  const [filledKey, setFilledKey] = useState(refillKey);

  // The chat's "Montar no simulador" followed from the builder itself. The form is refilled in
  // place rather than remounted, which would close the open conversation.
  if (refillKey !== filledKey) {
    setFilledKey(refillKey);
    const filled = structures.find((candidate) => candidate.id === initialStructureId) ?? structure;
    if (refillKey !== null && filled) {
      setStructureId(filled.id);
      setUnderlying(initialUnderlying);
      setLegsUnderlying(initialUnderlying);
      setLegs(filledLegs(filled));
      setPricing(null);
      setSavedId(null);
      setPriceError(null);
      setSaveError(null);
      setRequest(null);
    }
  }

  // Sequenced against `chainRequestId`: loading PETR4 then VALE3 must not let a slow PETR4
  // response land after VALE3's own and repaint the picker for the wrong underlying.
  async function loadChain(nextUnderlying: string) {
    const requestId = chainRequestId.current + 1;
    chainRequestId.current = requestId;
    setChain((current) => (current?.underlying === nextUnderlying ? current : null));
    if (!tickerSchema.safeParse(nextUnderlying).success) {
      setChainState("idle");
      return;
    }
    setChainState("loading");
    try {
      const loaded = await loadChainAction(nextUnderlying);
      if (chainRequestId.current !== requestId) return;
      if (loaded.status === "error") {
        setChainState(loaded.error);
        return;
      }
      setChain({ ...loaded.chain, underlying: nextUnderlying });
      setChainState("idle");
    } catch {
      if (chainRequestId.current !== requestId) return;
      setChainState("error");
    }
  }

  // Any edit invalidates whatever pricing request is still in flight:
  // without this, a slow response from a leg set the user has
  // since changed can still land and repaint StatBlocks/Greeks for legs no
  // longer on screen, because `price()` alone only ever compares against
  // the request it itself started.
  function invalidateInFlightPricing() {
    pricingRequestId.current += 1;
    setRequest(null);
  }

  function resetPricingState() {
    invalidateInFlightPricing();
    setPricing(null);
    setSavedId(null);
    setPriceError(null);
  }

  // A builder opened from an asset page (`?ticker=`) starts with that underlying's chain, the
  // same load a blur on the field triggers. Deferred because an effect may not set state while it
  // runs (react-hooks/set-state-in-effect).
  useEffect(() => {
    queueMicrotask(() => {
      invalidateInFlightPricing();
      void loadChain(initialUnderlying);
    });
  }, [initialUnderlying, refillKey]);

  function selectStructure(nextId: string) {
    setStructureId(nextId);
    const next = structures.find((candidate) => candidate.id === nextId);
    setLegs(next ? legsForStructure(next, underlying) : []);
    setDraftLegs(null);
    resetPricingState();
  }

  async function loadUnderlying(nextUnderlying: string) {
    setUnderlying(nextUnderlying);
    if (nextUnderlying === legsUnderlying) return;
    setLegsUnderlying(nextUnderlying);
    setDraftLegs(null);
    resetPricingState();
    if (!structure) return;
    setLegs(legsForStructure(structure, nextUnderlying));
    await loadChain(nextUnderlying);
  }

  const series = chain?.series ?? [];

  // A structure's option legs share one expiry (validate-legs rejects a mix),
  // so picking a series from another cycle clears the legs left behind in the
  // old one instead of leaving a leg set that can never be saved.
  function changeTicker(index: number, ticker: string) {
    const expiry = series.find((candidate) => candidate.ticker === ticker)?.expiry;
    const expiryOf = (other: string) =>
      series.find((candidate) => candidate.ticker === other)?.expiry;
    setLegs((current) =>
      current.map((builderLeg, position) => {
        if (position === index) {
          return {
            ...builderLeg,
            leg: {
              role: builderLeg.template.role,
              side: builderLeg.template.side,
              ticker,
              quantity: builderLeg.leg?.quantity ?? quantitySchema.parse(builderLeg.template.ratio),
            },
            valuation: null,
          };
        }
        const other = builderLeg.leg;
        const leftBehind =
          builderLeg.template.role !== "stock" &&
          other !== null &&
          expiry !== undefined &&
          expiryOf(other.ticker) !== expiry;
        return leftBehind
          ? { ...builderLeg, leg: null, valuation: null, quantityDraft: undefined }
          : builderLeg;
      }),
    );
    resetPricingState();
  }

  function changeQuantity(index: number, raw: string) {
    setLegs((current) => withQuantityDraft(current, index, raw));
    resetPricingState();
  }

  function price() {
    const readyLegs = readyToPrice(legs);
    if (!readyLegs || !tickerSchema.safeParse(underlying).success) {
      setPriceError(
        legs.some(isQuantityDraftInvalid) ? t.builder.invalidQuantity : t.builder.priceError,
      );
      return;
    }
    setPriceError(null);
    setSaveError(null);
    setRequest("price");
    const requestId = pricingRequestId.current + 1;
    pricingRequestId.current = requestId;
    startTransition(() => {
      priceOperationAction({ underlying, legs: readyLegs })
        .then((result) => {
          if (pricingRequestId.current !== requestId) return;
          setRequest(null);
          if (result.status === "ok") {
            setPricing(result.pricing);
            setLegs((current) => applyValuations(current, result.pricing));
          } else {
            setPricing(null);
            setPriceError(t.builder.priceError);
          }
        })
        .catch(() => {
          if (pricingRequestId.current !== requestId) return;
          setRequest(null);
          setPriceError(t.builder.priceError);
        });
    });
  }

  function persist(readyLegs: ContemplatedLeg[], requestId: number) {
    if (!structure) return;
    startTransition(() => {
      saveOperationAction({ structureId: structure.id, underlying, legs: readyLegs })
        .then((result) => {
          if (result.status === "ok") router.refresh();
          if (pricingRequestId.current !== requestId) return;
          setRequest(null);
          if (result.status === "ok") {
            setSavedId(result.operationId);
            setPricing(result.pricing);
            setLegs((current) => applyValuations(current, result.pricing));
          } else if (result.error === "no_market_price") {
            setSaveError(t.builder.saveErrorNoMarketPrice);
          } else {
            setSaveError(t.builder.saveError);
          }
        })
        .catch(() => {
          if (pricingRequestId.current !== requestId) return;
          setRequest(null);
          setSaveError(t.builder.saveUnconfirmed);
        });
    });
  }

  // A second click on an already-saved operation must not write a
  // duplicate row: once `savedId` is set the button is
  // disabled below, and this guard covers the click that can still land
  // before that re-render does.
  //
  // Every click re-prices before persisting, because the on-screen pricing
  // can be stale by the time the user commits. If that fresh pricing
  // carries the same set of limit breaches the user is already looking at
  // (including none), the save proceeds in the same click: the breach was
  // seen and confirmed by the "Registrar mesmo assim" click itself. Only
  // when the fresh pricing introduces a breach that was not part of what
  // the user acknowledged does it stop, show the updated notice, and wait
  // for one more explicit click — now checked against that new baseline.
  function save() {
    const readyLegs = readyToPrice(legs);
    if (!readyLegs || !structure || savedId) return;
    setSaveError(null);
    setRequest("save");

    const acknowledgedBreaches = breachSignature(pricing?.limitBreaches ?? []);
    const requestId = pricingRequestId.current + 1;
    pricingRequestId.current = requestId;
    startTransition(() => {
      priceOperationAction({ underlying, legs: readyLegs })
        .then((result) => {
          if (pricingRequestId.current !== requestId) return;
          if (result.status !== "ok") {
            setRequest(null);
            setSaveError(t.builder.saveError);
            return;
          }
          setPricing(result.pricing);
          setLegs((current) => applyValuations(current, result.pricing));
          const freshBreaches = breachSignature(result.pricing.limitBreaches);
          if (freshBreaches !== acknowledgedBreaches) {
            setRequest(null);
            return;
          }
          persist(readyLegs, requestId);
        })
        .catch(() => {
          if (pricingRequestId.current !== requestId) return;
          setRequest(null);
          setSaveError(t.builder.saveError);
        });
    });
  }

  const readyLegs = readyToPrice(legs);
  // Picking another expiry empties the other legs for a moment: the chat keeps the last complete
  // set, so an open conversation is not lost on the way.
  if (readyLegs && JSON.stringify(readyLegs) !== JSON.stringify(draftLegs)) {
    setDraftLegs(readyLegs);
  }
  const chatDraft = tickerSchema.safeParse(legsUnderlying).success ? draftLegs : null;
  const showNoRiskProfileChip = pricing
    ? pricing.notes.some((note) => note.code === "no_risk_profile")
    : !hasRiskProfile;

  const hasBreaches = (pricing?.limitBreaches.length ?? 0) > 0;
  const displayedNotes = (pricing?.notes ?? []).filter((note) =>
    (DISPLAYED_NOTE_CODES as readonly string[]).includes(note.code),
  );
  const staleLegCount = (pricing?.legs ?? []).filter((leg) => leg.stale !== null).length;
  const blocksSave = displayedNotes.some((note) => note.code === "no_market_price");
  const saving = request === "save";
  const hasNoSeries =
    chainState === "idle" &&
    chain?.series.length === 0 &&
    structure?.legs.some((template) => template.role !== "stock") === true;

  return (
    <div className="@container flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5" inert={saving}>
          <Label htmlFor="structure">{t.builder.structure}</Label>
          <Select
            items={structures.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
            value={structureId}
            onValueChange={(value) => {
              if (value) selectStructure(value);
            }}
          >
            <SelectTrigger id="structure" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {structures.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5" inert={saving}>
          <Label htmlFor="underlying">{t.builder.underlying}</Label>
          <Input
            id="underlying"
            className="w-36 font-mono uppercase"
            placeholder={t.builder.underlyingPlaceholder}
            value={underlying}
            onChange={(event) => {
              setUnderlying(event.target.value.toUpperCase());
              setPriceError(null);
            }}
            onBlur={(event) => {
              void loadUnderlying(event.target.value.trim().toUpperCase());
            }}
          />
        </div>

        {showNoRiskProfileChip ? (
          <Link href="/configuracoes/risco" className={standaloneLink}>
            <Badge
              variant="outline"
              style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
            >
              {t.chip.noRiskProfile}
            </Badge>
          </Link>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {ChatButton && chatDraft && (
            <ChatButton
              subject={{
                kind: "draft_operation",
                ticker: legsUnderlying,
                draft: { legs: chatDraft, recipeId: null },
              }}
            />
          )}
          {backdated && (
            <BackdatedSimulationDialog
              source={{
                kind: "legs",
                legs: (readyLegs ?? []).map(({ ticker, side, quantity }) => ({
                  ticker,
                  side,
                  quantity,
                })),
              }}
              paperPortfolios={backdated.paperPortfolios}
              bounds={backdated.bounds}
              disabled={readyLegs === null}
            />
          )}
          <Button type="button" onClick={price} disabled={request !== null}>
            {request === "price" ? t.builder.pricing : t.builder.price}
          </Button>
        </div>
      </div>

      {priceError ? <ErrorNotice>{priceError}</ErrorNotice> : null}

      <div className="grid items-start gap-[14px] @min-[60rem]:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-[14px]">
          {structure ? (
            <div inert={saving}>
              <Panel title={t.builder.legsTable.title}>
                <p role="status" className="text-muted-foreground min-h-4 text-xs">
                  {chainState === "loading"
                    ? t.builder.chain.loading(legsUnderlying)
                    : hasNoSeries
                      ? t.builder.chain.empty(chain.underlying)
                      : null}
                </p>
                {chainState === "error" || chainState === "rate_limited" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <ErrorNotice>
                      {chainState === "rate_limited"
                        ? t.builder.chain.rateLimited
                        : t.builder.chain.error(legsUnderlying)}
                    </ErrorNotice>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void loadChain(legsUnderlying);
                      }}
                    >
                      {t.builder.chain.retry}
                    </Button>
                  </div>
                ) : null}
                <LegsTable
                  underlying={underlying}
                  legs={legs}
                  chain={series}
                  spot={chain?.spot ?? null}
                  onChangeTicker={changeTicker}
                  onChangeQuantity={changeQuantity}
                />
              </Panel>
            </div>
          ) : null}

          {pricing ? (
            <Panel title={payoffChartTitle(pricing.payoffNow)}>
              <PayoffChart
                points={pricing.payoff}
                pointsNow={pricing.payoffNow}
                spot={pricing.spot}
                breakEvens={pricing.breakEvens}
                maxGain={pricing.maxGain}
                maxLoss={pricing.maxLoss}
                framed
              />
            </Panel>
          ) : null}
        </div>

        {pricing ? (
          <div className="flex flex-col gap-[14px]">
            {displayedNotes.length > 0 || staleLegCount > 0 ? (
              <ul
                className="flex flex-col gap-1 rounded-[var(--radius)] border p-3"
                style={{ borderColor: "var(--warning)" }}
              >
                {displayedNotes.map((note) => (
                  <li
                    key={note.code}
                    className="font-mono text-[12px]"
                    style={{ color: "var(--warning)" }}
                  >
                    {t.builder.notes[note.code as (typeof DISPLAYED_NOTE_CODES)[number]]}
                  </li>
                ))}
                {staleLegCount > 0 ? (
                  <li className="font-mono text-[12px]" style={{ color: "var(--warning)" }}>
                    {t.builder.legsTable.stale} ({staleLegCount})
                  </li>
                ) : null}
              </ul>
            ) : null}

            <Panel title={t.builder.statBlocks.title}>
              <StatBlocks
                netPremium={pricing.netPremium}
                maxLoss={pricing.maxLoss}
                maxGain={pricing.maxGain}
                breakEvens={pricing.breakEvens}
              />
            </Panel>

            <Panel title={t.builder.greeksPanel.title}>
              <GreeksPanel greeks={pricing.greeks} />
            </Panel>

            <RiskNotice breaches={pricing.limitBreaches} />

            {saveError ? <ErrorNotice>{saveError}</ErrorNotice> : null}
            {savedId ? <p className="text-muted-foreground text-xs">{t.builder.saved}</p> : null}

            <Button
              type="button"
              onClick={save}
              disabled={request !== null || blocksSave || savedId !== null}
              className="self-start"
            >
              {saving
                ? t.builder.saving
                : hasBreaches
                  ? t.builder.riskNotice.recordAnyway
                  : t.builder.save}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
