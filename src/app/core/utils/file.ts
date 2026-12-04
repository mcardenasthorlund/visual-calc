import { CalcSession } from '../models/calc.model';

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'visualcalc';
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ShareResult = 'shared' | 'downloaded' | 'cancelled';

export async function shareJsonFile(
  filename: string,
  data: unknown,
  title: string,
): Promise<ShareResult> {
  const json = JSON.stringify(data, null, 2);
  const file = new File([json], filename, { type: 'application/json' });
  const canShareFiles =
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] });

  if (canShareFiles) {
    try {
      await navigator.share({
        title,
        text: `Operación de VisualCalc: ${title}`,
        files: [file],
      });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to the download fallback.
    }
  }

  downloadJson(filename, data);
  return 'downloaded';
}

export function exportFileName(session: CalcSession): string {
  return `visualcalc-${slugify(session.title)}.json`;
}
