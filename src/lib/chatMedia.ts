const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  zip: 'application/zip',
  rar: 'application/x-rar-compressed',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  json: 'application/json',
  css: 'text/css',
  js: 'text/javascript',
  py: 'text/x-python',
};

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/json',
  'text/css',
  'text/javascript',
  'text/x-python',
]);

export interface PreparedChatAttachment {
  msgType: 'image' | 'file';
  attachmentName: string;
  attachmentData: string;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

async function compressChatImage(file: File): Promise<string> {
  if (file.type === 'image/gif') {
    const gifUrl = await readAsDataUrl(file);
    if (gifUrl.length <= 4_200_000) return gifUrl;
    throw new Error('حجم الصورة المتحركة كبير جداً (الحد الأقصى 3 ميجابايت)');
  }

  const rawUrl = await readAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Failed to process image'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      let out = canvas.toDataURL('image/webp', 0.85);
      if (!out.startsWith('data:image/webp')) {
        out = canvas.toDataURL('image/png');
      }
      if (out.length > 4_400_000) {
        out = canvas.toDataURL('image/jpeg', 0.78);
      }
      if (out.length > 4_400_000) {
        reject(new Error('حجم الصورة كبير جداً بعد الضغط'));
        return;
      }
      resolve(out);
    };
    img.onerror = () => reject(new Error('تعذّر قراءة الصورة'));
    img.src = rawUrl;
  });
}

export async function prepareChatAttachment(file: File): Promise<PreparedChatAttachment> {
  const name = (file.name || 'attachment').trim().slice(0, 140);
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';

  if (ext === 'svg' || ext === 'html' || ext === 'htm' || file.type === 'image/svg+xml' || file.type === 'text/html') {
    throw new Error('هذا النوع من الملفات غير مسموح به لأسباب أمنية');
  }

  if (ALLOWED_IMAGE_MIMES.has(file.type)) {
    const dataUrl = await compressChatImage(file);
    return { msgType: 'image', attachmentName: name, attachmentData: dataUrl };
  }

  if (file.size > 3_300_000) {
    throw new Error('الحد الأقصى لحجم الملف المرفق هو 3 ميجابايت');
  }

  const resolvedMime =
    ALLOWED_DOC_MIMES.has(file.type)
      ? file.type
      : EXTENSION_MIME_MAP[ext] || '';

  if (!resolvedMime || !ALLOWED_DOC_MIMES.has(resolvedMime)) {
    throw new Error('الملفات المسموحة: الصور، PDF، TXT، ZIP، RAR، Word، JSON، JS، CSS، PY');
  }

  const rawDataUrl = await readAsDataUrl(file);
  const commaIdx = rawDataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('تعذّر قراءة الملف');
  }
  const base64Part = rawDataUrl.slice(commaIdx + 1);
  const normalizedUrl = `data:${resolvedMime};base64,${base64Part}`;
  if (normalizedUrl.length > 4_700_000) {
    throw new Error('حجم الملف المرفق كبير جداً');
  }

  return {
    msgType: 'file',
    attachmentName: name,
    attachmentData: normalizedUrl,
  };
}
