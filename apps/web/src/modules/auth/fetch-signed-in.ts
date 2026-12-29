import { signInHref } from "./return-path";

// An ended session goes to sign-in with the way back, as the redirect of a Server Action did. The
// promise then never settles, so the caller shows no failure while the page is leaving.
export async function fetchSignedIn(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 401) return response;
  window.location.assign(signInHref(`${window.location.pathname}${window.location.search}`));
  return new Promise<never>(() => undefined);
}
