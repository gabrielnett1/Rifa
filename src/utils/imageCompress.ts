// Compresses uploaded payment screenshots cleanly to stay well below Firestore doc limits

const MAX_DIMENSION = 720;
const MAX_DATA_URL_LENGTH = 155000;

export async function compressReceiptImage(file: File): Promise<{
  imageDataUrl: string;
  fileName: string;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona una imagen válida (PNG, JPG o WebP).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = bitmapUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tu navegador no soporta compresión de imagen.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.72;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > MAX_DATA_URL_LENGTH && quality > 0.25) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      // One more downscale pass if screenshot is ultra high-res/dense
      const smallCanvas = document.createElement('canvas');
      smallCanvas.width = Math.max(1, Math.round(width * 0.65));
      smallCanvas.height = Math.max(1, Math.round(height * 0.65));
      const smallCtx = smallCanvas.getContext('2d');
      if (smallCtx) {
        smallCtx.fillStyle = '#ffffff';
        smallCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
        smallCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
        dataUrl = smallCanvas.toDataURL('image/jpeg', 0.55);
      }
    }

    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      throw new Error('La captura es demasiado pesada. Intenta recortarla un poco.');
    }

    return {
      imageDataUrl: dataUrl,
      fileName: file.name.slice(0, 80) || 'comprobante.jpg',
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
