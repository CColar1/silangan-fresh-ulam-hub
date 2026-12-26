/**
 * Client-side Proof of Delivery (POD) photo compression.
 * Resizes captured camera photos to max 1024px wide JPEG (quality 0.72)
 * so uploads stay fast on mobile data between 7:00 AM and 9:30 AM.
 */
export async function compressPodImage(
  file: File,
  maxWidth = 1024,
  quality = 0.72
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const targetWidth = Math.max(1, Math.round(img.width * scale));
      const targetHeight = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas context unavailable for image compression."));
        return;
      }

      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Failed to compress Proof of Delivery photo."));
            return;
          }
          resolve(blob);
        },
        "image/jpeg",
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read camera photo."));
    };

    img.src = objectUrl;
  });
}

/**
 * Produces a compact JPEG Data URL (data:image/jpeg;base64,...) strictly under
 * maxChars so Proof of Delivery thumbnails still work on free Starter Tier
 * projects where Firebase Storage buckets are not provisioned.
 */
export async function compressPodToDataUrl(
  file: File,
  maxChars = 140000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const attempts: Array<{ maxWidth: number; quality: number }> = [
        { maxWidth: 480, quality: 0.65 },
        { maxWidth: 380, quality: 0.55 },
        { maxWidth: 300, quality: 0.48 },
        { maxWidth: 240, quality: 0.42 },
      ];

      for (const { maxWidth, quality } of attempts) {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetWidth = Math.max(1, Math.round(img.width * scale));
        const targetHeight = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context unavailable for POD thumbnail."));
          return;
        }

        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (
          dataUrl.startsWith("data:image/jpeg;base64,/9j/") &&
          dataUrl.length <= maxChars
        ) {
          resolve(dataUrl);
          return;
        }
      }

      reject(new Error("Compressed POD thumbnail exceeded size limit."));
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode camera photo."));
    };

    img.src = objectUrl;
  });
}

export function buildMapsNavigateUrl(
  houseAddress: string,
  subdivision: string,
  barangay = "Barangay Silangan, San Mateo, Rizal",
  location?: { lat: number; lng: number }
): { googleMaps: string; waze: string } {
  if (location && Number.isFinite(location.lat) && Number.isFinite(location.lng)) {
    const coords = `${location.lat},${location.lng}`;
    return {
      googleMaps: `https://www.google.com/maps/dir/?api=1&destination=${coords}`,
      waze: `https://waze.com/ul?ll=${coords}&navigate=yes`,
    };
  }
  const query = encodeURIComponent(`${houseAddress}, ${subdivision}, ${barangay}`);
  return {
    googleMaps: `https://www.google.com/maps/search/?api=1&query=${query}`,
    waze: `https://waze.com/ul?q=${query}&navigate=yes`,
  };
}

export function buildRiderSmsHref(phone: string, storeName: string): string {
  const cleanPhone = phone.replace(/[^\d+]/g, "");
  const body = encodeURIComponent(
    `Good morning! Your ${storeName} ulam delivery rider is arriving at your gate in 2 mins.`
  );
  return `sms:${cleanPhone}?body=${body}`;
}
