/**
 * 从浏览器 Paste 事件的 DataTransfer 中提取第一张图片文件。
 */
export function extractImageFileFromClipboardData(data: DataTransfer | null): File | null {
  if (!data) return null;

  if (data.items && data.items.length > 0) {
    for (let i = 0; i < data.items.length; i += 1) {
      const item = data.items[i];
      if (item && item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
  }

  if (data.files && data.files.length > 0) {
    for (let i = 0; i < data.files.length; i += 1) {
      const file = data.files[i];
      if (file && file.type.startsWith('image/')) {
        return file;
      }
    }
  }

  return null;
}

export type ClipboardReadResult =
  | { ok: true; file: File }
  | { ok: false; error: string };

/**
 * 主动通过 Clipboard API 读取剪贴板中的图片（用于按钮点击粘贴）。
 */
export async function readImageFileFromNavigatorClipboard(): Promise<ClipboardReadResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.read !== 'function'
  ) {
    return {
      ok: false,
      error: '当前环境不支持按钮读取剪贴板，请直接按 Ctrl+V 粘贴图片',
    };
  }

  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((t) => t.startsWith('image/'));
      if (imageType) {
        const blob = await item.getType(imageType);
        const ext = imageType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
        return {
          ok: true,
          file: new File([blob], `clipboard-image.${ext}`, { type: imageType }),
        };
      }
    }
    return {
      ok: false,
      error: '剪贴板里当前没有图片（先截图或右键“复制图片”，再点此按钮或直接 Ctrl+V）',
    };
  } catch {
    return {
      ok: false,
      error: '读取剪贴板被浏览器拦截或无图片，请直接按 Ctrl+V 粘贴',
    };
  }
}
