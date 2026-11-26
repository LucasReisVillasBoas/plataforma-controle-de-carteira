export const billingTimezone = 'America/Sao_Paulo';

const saoPaulo = new Intl.DateTimeFormat('en-CA', {
  calendar: 'gregory', numberingSystem: 'latn', timeZone: billingTimezone,
  year: 'numeric', month: '2-digit', day: '2-digit',
});

export function billingToday(now = new Date()) {
  const parts = saoPaulo.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function offset(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
