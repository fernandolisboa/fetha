import { describe, expect, it } from "vitest";

import { t } from "../strings";
import { noticeLink } from "./notice-link";

const path = "/planos/novo?sugestao=abc";
const carried = "voltar=%2Fplanos%2Fnovo%3Fsugestao%3Dabc";

describe("noticeLink", () => {
  it("sends a signed-out user to sign in and back to this page, query included", () => {
    expect(noticeLink("unauthenticated", path)).toEqual({
      href: `/entrar?${carried}`,
      label: t.noticeLinks.signIn,
    });
  });

  it("sends a user with terms to accept to the gate and back to this page", () => {
    expect(noticeLink("terms_required", path)).toEqual({
      href: `/aceitar-termos?${carried}`,
      label: t.noticeLinks.terms,
    });
  });

  it("keeps the settings link as it is, and offers none for other notices", () => {
    expect(noticeLink("own_key_missing", path)?.href).toBe("/configuracoes/ia");
    expect(noticeLink("own_key_unreadable", path)?.href).toBe("/configuracoes/ia");
    expect(noticeLink("send_failed", path)).toBeUndefined();
  });
});
