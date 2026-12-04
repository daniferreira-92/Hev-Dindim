export function formatCurrency(value: number | null | undefined): string {
  const numeric = Number(value ?? 0);
  if (Number.isNaN(numeric)) return 'R$ 0,00';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function formatUnitCost(value: number | null | undefined): string {
  const numeric = Number(value ?? 0);
  if (Number.isNaN(numeric)) return 'R$ 0,0000';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: numeric < 0.1 && numeric > 0 ? 4 : 2,
    maximumFractionDigits: 4,
  }).format(numeric);
}

export function formatNumber(
  value: number | null | undefined,
  maxDecimals = 2
): string {
  const numeric = Number(value ?? 0);
  if (Number.isNaN(numeric)) return '0';
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(numeric);
}

export function formatPercent(value: number | null | undefined): string {
  const numeric = Number(value ?? 0);
  if (Number.isNaN(numeric)) return '0%';
  return `${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(numeric)}%`;
}

export function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return '-';
  const parts = dateString.split('T')[0].split('-');
  if (parts.length !== 3) return dateString;
  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function generateBatchCode(existingCount = 0): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const seq = String(existingCount + 1).padStart(2, '0');
  return `LOTE-${year}${month}${day}-${seq}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-');
  const months = [
    'Jan',
    'Fev',
    'Mar',
    'Abr',
    'Mai',
    'Jun',
    'Jul',
    'Ago',
    'Set',
    'Out',
    'Nov',
    'Dez',
  ];
  const idx = Number(month) - 1;
  if (idx < 0 || idx > 11) return monthKey;
  return `${months[idx]}/${year.slice(-2)}`;
}
