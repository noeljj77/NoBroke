export const bytes = (text: string) => new TextEncoder().encode(text);
export const toHex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** SHA-256, as text. It cannot be turned back into what it was made from. */
export const hashText = async (text: string) => toHex(await crypto.subtle.digest("SHA-256", bytes(text)));
