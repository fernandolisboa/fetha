"use client";

import {
  createContext,
  startTransition,
  useContext,
  useOptimistic,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { PageSkeleton } from "./page-skeleton";
import { isActiveDestination, type NavigationHref } from "../destinations";

interface Navigation {
  // Where the user is heading while a destination click is in flight, else where they are.
  destinationPathname: string;
  pending: boolean;
  leavingScrollY: number;
  navigate: (href: NavigationHref) => void;
}

const NavigationContext = createContext<Navigation | null>(null);

export function NavigationProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // Falls back to the real pathname when the transition ends, however it ends, so a failed or
  // superseded navigation cannot leave the skeleton up.
  const [destinationPathname, setDestinationPathname] = useOptimistic<string>(pathname);
  const [leavingScrollY, setLeavingScrollY] = useState(0);

  function navigate(href: NavigationHref) {
    setLeavingScrollY(window.scrollY);
    startTransition(() => {
      setDestinationPathname(href);
      router.push(href);
    });
  }

  return (
    <NavigationContext
      value={{
        destinationPathname,
        pending: destinationPathname !== pathname,
        leavingScrollY,
        navigate,
      }}
    >
      {children}
    </NavigationContext>
  );
}

function useNavigation(): Navigation {
  const navigation = useContext(NavigationContext);
  if (!navigation) {
    throw new Error("NavigationProvider is missing");
  }
  return navigation;
}

export function useDestinationPathname(): string {
  return useNavigation().destinationPathname;
}

export function DestinationLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: NavigationHref }) {
  const { destinationPathname, navigate } = useNavigation();

  return (
    <Link
      {...props}
      href={href}
      aria-current={isActiveDestination(destinationPathname, href) ? "page" : undefined}
      onNavigate={(event) => {
        event.preventDefault();
        navigate(href);
      }}
    />
  );
}

export function PendingPage({ children }: { children: ReactNode }) {
  const { pending, leavingScrollY } = useNavigation();

  return (
    <>
      {/* Over the outgoing page, which keeps its height: a shorter document would clamp the scroll
          before the router records where Back should return to. */}
      {pending ? (
        <div
          className="absolute inset-0 overflow-hidden pl-[inherit]"
          style={{ paddingTop: `${String(leavingScrollY)}px` }}
        >
          <PageSkeleton />
        </div>
      ) : null}
      <div className={pending ? "invisible contents" : "contents"}>{children}</div>
    </>
  );
}
