import { eq, sql } from "drizzle-orm";

import { preferences } from "./schema";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import { layoutSchema, type Layout } from "./layout";
import {
  DEFAULT_ARCHIVE_MINUTES,
  storedSuggestionArchive,
  type SuggestionArchive,
} from "./suggestion-archive";
import { suggestionDensitySchema, type SuggestionDensity } from "./suggestion-density";
import { themeSchema, type Theme } from "./theme";

export interface Preferences {
  theme: Theme;
  layout: Layout;
  railCollapsed: boolean;
  tourDismissed: boolean;
  assetTourDismissed: boolean;
  firstStepsDismissed: boolean;
  assetOpened: boolean;
  suggestionArchive: SuggestionArchive;
  suggestionDensity: SuggestionDensity;
}

const defaults: Preferences = {
  theme: themeSchema.parse(undefined),
  layout: layoutSchema.parse(undefined),
  railCollapsed: false,
  tourDismissed: false,
  assetTourDismissed: false,
  firstStepsDismissed: false,
  assetOpened: false,
  suggestionArchive: { enabled: false, afterMinutes: DEFAULT_ARCHIVE_MINUTES },
  suggestionDensity: suggestionDensitySchema.parse(undefined),
};

export class PreferencesRepository extends UserScopedRepository {
  async find(): Promise<Preferences> {
    const [row] = await this.db
      .select({
        theme: preferences.theme,
        layout: preferences.layout,
        suggestionDensity: preferences.suggestionDensity,
        railCollapsed: preferences.railCollapsed,
        tourDismissedAt: preferences.tourDismissedAt,
        assetTourDismissedAt: preferences.assetTourDismissedAt,
        firstStepsDismissedAt: preferences.firstStepsDismissedAt,
        assetOpenedAt: preferences.assetOpenedAt,
        suggestionArchiveEnabled: preferences.suggestionArchiveEnabled,
        suggestionArchiveAfterMinutes: preferences.suggestionArchiveAfterMinutes,
      })
      .from(preferences)
      .where(eq(preferences.userId, this.userId))
      .limit(1);

    if (!row) {
      return defaults;
    }

    const parsedTheme = themeSchema.safeParse(row.theme);
    const parsedLayout = layoutSchema.safeParse(row.layout);
    const parsedSuggestionDensity = suggestionDensitySchema.safeParse(row.suggestionDensity);
    return {
      theme: parsedTheme.success ? parsedTheme.data : defaults.theme,
      layout: parsedLayout.success ? parsedLayout.data : defaults.layout,
      suggestionDensity: parsedSuggestionDensity.success
        ? parsedSuggestionDensity.data
        : defaults.suggestionDensity,
      railCollapsed: row.railCollapsed,
      tourDismissed: row.tourDismissedAt !== null,
      assetTourDismissed: row.assetTourDismissedAt !== null,
      firstStepsDismissed: row.firstStepsDismissedAt !== null,
      assetOpened: row.assetOpenedAt !== null,
      suggestionArchive: storedSuggestionArchive(
        row.suggestionArchiveEnabled,
        row.suggestionArchiveAfterMinutes,
      ),
    };
  }

  async setTheme(theme: Theme): Promise<void> {
    await this.upsert({ theme });
  }

  async setLayout(layout: Layout): Promise<void> {
    await this.upsert({ layout });
  }

  async setSuggestionDensity(suggestionDensity: SuggestionDensity): Promise<void> {
    await this.upsert({ suggestionDensity });
  }

  async setSuggestionArchive({ enabled, afterMinutes }: SuggestionArchive): Promise<void> {
    await this.upsert({
      suggestionArchiveEnabled: enabled,
      suggestionArchiveAfterMinutes: afterMinutes,
    });
  }

  async setRailCollapsed(railCollapsed: boolean): Promise<void> {
    await this.upsert({ railCollapsed });
  }

  // Keeps the first dismissal: replaying the tour and closing it again
  // does not move the timestamp.
  async dismissTour(): Promise<void> {
    await this.db
      .insert(preferences)
      .values({ userId: this.userId, tourDismissedAt: new Date() })
      .onConflictDoUpdate({
        target: preferences.userId,
        set: {
          tourDismissedAt: sql`coalesce(${preferences.tourDismissedAt}, now())`,
          updatedAt: new Date(),
        },
      });
  }

  // Same shape as dismissTour, its own column: the asset-page tour is
  // dismissed independently of the main one (ADR-0046 addendum, #304).
  async dismissAssetTour(): Promise<void> {
    await this.db
      .insert(preferences)
      .values({ userId: this.userId, assetTourDismissedAt: new Date() })
      .onConflictDoUpdate({
        target: preferences.userId,
        set: {
          assetTourDismissedAt: sql`coalesce(${preferences.assetTourDismissedAt}, now())`,
          updatedAt: new Date(),
        },
      });
  }

  async dismissFirstSteps(): Promise<void> {
    await this.db
      .insert(preferences)
      .values({ userId: this.userId, firstStepsDismissedAt: new Date() })
      .onConflictDoUpdate({
        target: preferences.userId,
        set: {
          firstStepsDismissedAt: sql`coalesce(${preferences.firstStepsDismissedAt}, now())`,
          updatedAt: new Date(),
        },
      });
  }

  async recordAssetOpened(): Promise<void> {
    await this.db
      .insert(preferences)
      .values({ userId: this.userId, assetOpenedAt: new Date() })
      .onConflictDoUpdate({
        target: preferences.userId,
        set: {
          assetOpenedAt: sql`coalesce(${preferences.assetOpenedAt}, now())`,
          updatedAt: new Date(),
        },
      });
  }

  private async upsert(
    patch: Partial<
      Pick<Preferences, "theme" | "layout" | "railCollapsed" | "suggestionDensity"> & {
        suggestionArchiveEnabled: boolean;
        suggestionArchiveAfterMinutes: number;
      }
    >,
  ): Promise<void> {
    await this.db
      .insert(preferences)
      .values({ userId: this.userId, ...patch })
      .onConflictDoUpdate({
        target: preferences.userId,
        set: { ...patch, updatedAt: new Date() },
      });
  }
}
