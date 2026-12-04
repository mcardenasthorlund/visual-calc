import { CalcFormat } from '../models/calc.model';

export function roundTo(value: number, significantDigits = 10): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  if (value === 0) {
    return 0;
  }
  return Number.parseFloat(value.toPrecision(significantDigits));
}

/** Accepts both `12.5` and `12,5`, including thousands separators. */
export function parseNumberInput(text: string): number | null {
  let normalized = text.trim().replace(/\s/g, '').replace(/\u00a0/g, '');
  if (!normalized) {
    return null;
  }
  normalized = normalized.replace(/[€$]/g, '');
  if (normalized.includes(',') && normalized.includes('.')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  } else if (/^(?!0)\d{1,3}(\.\d{3})+$/.test(normalized)) {
    // Spanish thousands grouping without decimals: 1.200 -> 1200.
    normalized = normalized.replace(/\./g, '');
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function clampDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) {
    return 2;
  }
  return Math.min(6, Math.max(0, Math.round(decimals)));
}

export function formatNumber(value: number | null | undefined, format: CalcFormat): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }

  const decimals = clampDecimals(format.decimals);

  if (format.style === 'currency') {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: format.currency || 'EUR',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  }

  const number = new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);

  return format.style === 'percent' ? `${number} %` : number;
}

/** Short representation used inside compact node cards. */
export function formatCompact(value: number | null | undefined, format: CalcFormat): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }
  if (Math.abs(value) >= 1_000_000) {
    return new Intl.NumberFormat('es-ES', {
      notation: 'compact',
      maximumFractionDigits: 2,
    }).format(value);
  }
  return formatNumber(value, format);
}

/** Compact number without currency/percent suffix, used for operands. */
export function formatOperand(value: number | null | undefined, format: CalcFormat): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: clampDecimals(format.decimals),
  }).format(roundTo(value));
}

export function formatDelta(
  input: number | null,
  value: number | null,
  format: CalcFormat,
): string | null {
  if (input == null || value == null || !Number.isFinite(input) || !Number.isFinite(value)) {
    return null;
  }
  const delta = roundTo(value - input);
  if (delta === 0) {
    return null;
  }
  const sign = delta > 0 ? '+' : '−';
  return `${sign}${formatNumber(Math.abs(delta), format)}`;
}

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatRelativeDate(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `hace ${days} d`;
  return formatDate(timestamp);
}
