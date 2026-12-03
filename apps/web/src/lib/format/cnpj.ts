// A company with no name shown by its raw CNPJ (14 digits, no mask) is unreadable; mask it the
// way the Receita Federal does. A value that is not exactly 14 digits is returned unchanged,
// since the caller's fallback (a company id that is not a CNPJ in a fixture, say) must still
// show something.
export function formatCNPJ(cnpj: string): string {
  if (!/^\d{14}$/.test(cnpj)) return cnpj;
  return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12, 14)}`;
}
