import { getSession } from "@/modules/auth";
import { NotFoundScreen } from "@/modules/shell";

export default async function UnknownAddressNotFound() {
  return <NotFoundScreen signedIn={(await getSession()) !== null} />;
}
