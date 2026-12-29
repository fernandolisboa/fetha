import type { FilingCategory, FilingTone, FilingTopic } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { companiesOfTickers, filingsOfCompaniesSince } from "@/modules/market-data";

import { labelWindowStart } from "./label-filings";
import { storedFilingLabels } from "./repositories/filing-label-repository";
import {
  latestNewsArticles,
  sentimentFetchState,
  type NewsArticle,
} from "./repositories/news-repository";
import type { SentimentFetchStatus } from "./schema";
import { toneCounts, type ToneCounts } from "./sentiment-summary";
import { readSentimentSettings } from "./settings";

const LATEST_LABELS = 5;
const LATEST_ARTICLES = 5;

export interface LabelledFilingView {
  protocol: string;
  deliveredOn: string;
  category: FilingCategory;
  documentUrl: string;
  topic: FilingTopic;
  tone: FilingTone;
  summary: string;
}

export interface SentimentView {
  // Whether the ticker maps to a listed company: only companies file with
  // the CVM.
  mapped: boolean;
  filings: {
    enabled: boolean;
    counts: ToneCounts;
    labelled: number;
    // Filings in the window without a final label yet.
    waiting: number;
    // Filings that ended without a label (unreadable file, discarded reply),
    // so the tone counts are read against every filing in the window.
    unlabelled: number;
    latest: LabelledFilingView[];
  };
  provider: {
    enabled: boolean;
    articles: NewsArticle[];
    // Null when the ticker was never asked about, and with `knownAt`, which shows only facts.
    lastAttempt: { status: SentimentFetchStatus; at: Date } | null;
    lastSuccessAt: Date | null;
  };
}

// The asset page's "Sentimento" read model (docs/adr/0065). Everything here
// is shared reference data; nothing depends on who is looking.
//
// With `knownAt`, the view is what was known by that instant, the windows ending there:
// articles published up to it and, day-granular facts being unplaceable inside a day, only
// filings of earlier days (docs/adr/0076).
export async function sentimentForInstrument(
  db: Database,
  ticker: string,
  now: Date = new Date(),
  knownAt?: Date,
): Promise<SentimentView> {
  const settings = readSentimentSettings();
  const anchor = knownAt ?? now;
  const before = knownAt && todaySaoPauloDate(knownAt);
  const [[company], articles, fetched] = await Promise.all([
    companiesOfTickers(db, [ticker]),
    latestNewsArticles(db, ticker, LATEST_ARTICLES, knownAt),
    knownAt ? null : sentimentFetchState(db, "marketaux", ticker),
  ]);
  const provider = {
    enabled: settings.providerConfigured,
    articles,
    lastAttempt: fetched && { status: fetched.status, at: fetched.fetchedAt },
    lastSuccessAt: fetched?.succeededAt ?? null,
  };
  const filingsEnabled = settings.labelApiKey !== undefined;
  if (!company) {
    return {
      mapped: false,
      filings: {
        enabled: filingsEnabled,
        counts: toneCounts([]),
        labelled: 0,
        waiting: 0,
        unlabelled: 0,
        latest: [],
      },
      provider,
    };
  }

  const filings = await filingsOfCompaniesSince(
    db,
    [company.cnpj],
    labelWindowStart(anchor),
    before,
  );
  const labels = await storedFilingLabels(db, filings);
  const labelOf = new Map(
    labels.map((label) => [`${label.protocol}:${String(label.version)}`, label]),
  );
  const latest: LabelledFilingView[] = [];
  const tones: FilingTone[] = [];
  let waiting = 0;
  let unlabelled = 0;
  for (const filing of filings) {
    const label = labelOf.get(`${filing.protocol}:${String(filing.version)}`);
    if (label === undefined || label.outcome === "pending") {
      waiting += 1;
      continue;
    }
    if (label.outcome !== "labelled" || !label.topic || !label.tone || !label.summary) {
      unlabelled += 1;
      continue;
    }
    tones.push(label.tone);
    if (latest.length < LATEST_LABELS) {
      latest.push({
        protocol: filing.protocol,
        deliveredOn: filing.deliveredOn,
        category: filing.category,
        documentUrl: filing.documentUrl,
        topic: label.topic,
        tone: label.tone,
        summary: label.summary,
      });
    }
  }

  return {
    mapped: true,
    filings: {
      enabled: filingsEnabled,
      counts: toneCounts(tones),
      labelled: tones.length,
      waiting,
      unlabelled,
      latest,
    },
    provider,
  };
}
