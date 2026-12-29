export const REQUEST_PATH_HEADER = "x-fetha-path";

export function requestPathOf(url: { pathname: string; search: string }): string {
  const query = new URLSearchParams(url.search);
  query.delete("_rsc");
  const search = query.toString();
  return search ? `${url.pathname}?${search}` : url.pathname;
}
