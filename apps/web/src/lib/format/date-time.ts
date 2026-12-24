const TIME_ZONE = "America/Sao_Paulo";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(date: Date): string {
  return dateFormatter.format(date);
}

export function formatTime(date: Date): string {
  return timeFormatter.format(date);
}

export function formatDateTime(date: Date): string {
  return `${formatDate(date)} ${formatTime(date)}`;
}

// A session date ("2026-11-19") read as a plain calendar date, never through `Date`: it has no
// time of day to shift across time zones.
export function formatSessionDate(session: string): string {
  const [year = "", month = "", day = ""] = session.split("-");
  return `${day}/${month}/${year}`;
}

const SHORT_MONTHS_PT_BR = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

// "mmm/yyyy" grouping label for a session date, read the same way `formatSessionDate` is (plain
// string parts, never `Date`): the Carteira "Proventos" panel groups credits by month.
export function formatSessionMonth(session: string): string {
  const [year = "", month = ""] = session.split("-");
  const label = SHORT_MONTHS_PT_BR[Number(month) - 1] ?? month;
  return `${label}/${year}`;
}

const monthFormatter = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

// "setembro de 2026", from any date or month string, never shifted across time zones.
export function formatMonth(date: string): string {
  return monthFormatter.format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`));
}
