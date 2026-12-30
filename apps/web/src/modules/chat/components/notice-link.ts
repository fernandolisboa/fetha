import { acceptTermsHref, signInHref } from "@/modules/auth/client";

import { t, type ChatNoticeCode } from "../strings";

export function noticeLink(
  notice: ChatNoticeCode,
  path: string,
): { href: string; label: string } | undefined {
  switch (notice) {
    case "own_key_missing":
    case "own_key_unreadable":
      return { href: "/configuracoes/ia", label: t.noticeLinks.settings };
    case "terms_required":
      return { href: acceptTermsHref(path), label: t.noticeLinks.terms };
    case "unauthenticated":
      return { href: signInHref(path), label: t.noticeLinks.signIn };
    case "invalid":
    case "not_found":
    case "subject_gone":
    case "model_unavailable":
    case "cap_reached":
    case "rate_limited":
    case "conversation_full":
    case "busy":
    case "send_failed":
    case "open_failed":
      return undefined;
  }
}
