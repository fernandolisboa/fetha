"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDb } from "@/db/client";
import { forCurrentUser, withAuthenticatedAction } from "@/modules/auth";

import { layoutSchema } from "./layout";
import { PreferencesRepository } from "./preferences-repository";
import { suggestionDensitySchema } from "./suggestion-density";
import { themeSchema } from "./theme";

export type PreferencesActionResult = { status: "ok" } | { status: "error" };

export async function setThemeAction(formData: FormData): Promise<PreferencesActionResult> {
  const parsed = themeSchema.safeParse(formData.get("theme"));
  if (!parsed.success) {
    return { status: "error" };
  }

  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.setTheme(parsed.data);
  });

  revalidatePath("/", "layout");
  return { status: "ok" };
}

export async function setLayoutAction(formData: FormData): Promise<PreferencesActionResult> {
  const parsed = layoutSchema.safeParse(formData.get("layout"));
  if (!parsed.success) {
    return { status: "error" };
  }

  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.setLayout(parsed.data);
  });

  revalidatePath("/", "layout");
  return { status: "ok" };
}

export async function setSuggestionDensityAction(
  formData: FormData,
): Promise<PreferencesActionResult> {
  const parsed = suggestionDensitySchema.safeParse(formData.get("suggestionDensity"));
  if (!parsed.success) {
    return { status: "error" };
  }

  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.setSuggestionDensity(parsed.data);
  });

  revalidatePath("/", "layout");
  return { status: "ok" };
}

export async function setRailCollapsedAction(collapsed: boolean): Promise<PreferencesActionResult> {
  const parsed = z.boolean().safeParse(collapsed);
  if (!parsed.success) {
    return { status: "error" };
  }

  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.setRailCollapsed(parsed.data);
  });

  return { status: "ok" };
}

export async function dismissTourAction(): Promise<PreferencesActionResult> {
  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.dismissTour();
  });

  return { status: "ok" };
}

export async function dismissAssetTourAction(): Promise<PreferencesActionResult> {
  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.dismissAssetTour();
  });

  return { status: "ok" };
}

export async function dismissFirstStepsAction(): Promise<PreferencesActionResult> {
  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.dismissFirstSteps();
  });

  revalidatePath("/");
  return { status: "ok" };
}

export async function recordAssetOpenedAction(): Promise<PreferencesActionResult> {
  await withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), PreferencesRepository);
    await repository.recordAssetOpened();
  });

  return { status: "ok" };
}
