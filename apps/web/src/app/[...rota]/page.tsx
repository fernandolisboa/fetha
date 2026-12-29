import { notFound } from "next/navigation";

// The root not-found cannot sit inside the shell, and a catch-all inside (shell) would send a
// signed-out visitor to /entrar with a 200. No loading.tsx here, so the status stays 404.
export default function UnknownAddressPage(): never {
  notFound();
}
