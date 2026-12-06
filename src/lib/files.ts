import { arrayBufferToBase64 } from './audio';
import type { FileAttachment } from '../types';

export const ACCEPTED_UPLOAD_TYPES = '.pdf,.csv,.tsv,.txt,.md,.json,.png,.jpg,.jpeg,.webp';

export async function readFilesAsAttachments(fileList: FileList | null, maxFiles = 4): Promise<FileAttachment[]> {
  if (!fileList || fileList.length === 0) return [];
  const results: FileAttachment[] = [];
  const files = Array.from(fileList).slice(0, maxFiles);

  for (const file of files) {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`Arquivo "${file.name}" excede o limite de 10 MB.`);
    }
    const buf = await file.arrayBuffer();
    const fallbackType = file.name.toLowerCase().endsWith('.csv')
      ? 'text/csv'
      : file.name.toLowerCase().endsWith('.md')
        ? 'text/markdown'
        : file.name.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'text/plain';
    results.push({
      name: file.name,
      mimeType: file.type || fallbackType,
      dataBase64: arrayBufferToBase64(buf),
    });
  }
  return results;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
