const MAX_FILE = 8_000_000;
/** Four maps of this size fit into the browser storage next to the campaign. */
const MAX_ENCODED = 1_000_000;

/** Reads a map picture and shrinks it until it fits. Throws a message for the user. */
export async function readMapImage(file: File): Promise<string> {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > MAX_FILE
  )
    throw new Error("Bitte ein PNG-, JPG- oder WebP-Bild bis 8 MB wählen.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Das Kartenbild konnte nicht gelesen werden.");
  }
  try {
    const canvas = document.createElement("canvas"),
      ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Das Bild konnte nicht verarbeitet werden.");
    for (const size of [2000, 1600, 1200, 900]) {
      const ratio = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      ctx.fillStyle = "#efe4c6";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7]) {
        const encoded = canvas.toDataURL("image/jpeg", quality);
        if (encoded.length <= MAX_ENCODED) return encoded;
      }
    }
    throw new Error(
      "Die Karte ist zu detailreich. Bitte ein kleineres Bild verwenden.",
    );
  } finally {
    bitmap.close();
  }
}
