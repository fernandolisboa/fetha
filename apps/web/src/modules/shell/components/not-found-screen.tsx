import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

import { StateScreen } from "./state-screen";
import { t } from "../strings";

export function NotFoundScreen({ signedIn = true }: { signedIn?: boolean }) {
  return (
    <StateScreen
      title={t.notFoundScreen.title}
      sentence={t.notFoundScreen.sentence}
      actions={
        <Link href={signedIn ? "/" : "/entrar"} className={buttonVariants()}>
          {signedIn ? t.notFoundScreen.home : t.notFoundScreen.signIn}
        </Link>
      }
    />
  );
}
