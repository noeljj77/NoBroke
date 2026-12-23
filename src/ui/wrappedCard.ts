import { formatMoney, type Currency } from "../../shared/money.ts";
import type { Wrapped } from "../../shared/wrapped.ts";
import { justMonth, shortDay } from "./text.ts";

const WIDTH = 1080;
const HEIGHT = 1350;
const EDGE = 84;
const INK = "#131016";
const TEXT = "#f3eef5";
const SOFT = "#aea5b5";
const BAR = "#75697f";
const MARIGOLD = "#ffb938";
const LILAC = "#cdbfe0";

const face = (size: number, weight = 700, width = "condensed") => `${weight} ${width} ${size}px "Bricolage Grotesque Variable", system-ui, sans-serif`;

/** Draws the card to share. With amounts hidden, nothing on it says how much was spent. */
export async function drawCard(wrapped: Wrapped, currency: Currency, hideAmounts: boolean): Promise<Blob> {
  // Canvas does not wait for fonts, and the rupee sign is in a file of its own.
  await Promise.all([document.fonts.load(face(80), "Aa0"), document.fonts.load(face(80), "₹"), document.fonts.load(face(40, 500, "normal"), "Aa0₹")]).catch(() => undefined);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not draw the card.");
  const ctx = context;
  const room = WIDTH - EDGE * 2;

  /** Writes one line, made smaller if it would not fit. Returns its width. */
  function write(text: string, x: number, y: number, options: { size: number; color?: string; align?: CanvasTextAlign; body?: boolean; max?: number }) {
    const { size, color = TEXT, align = "left", body = false, max = room } = options;
    const font = (px: number) => (body ? face(px, 500, "normal") : face(px));
    ctx.font = font(size);
    const wide = ctx.measureText(text).width;
    if (wide > max) ctx.font = font((size * max) / wide);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return Math.min(wide, max);
  }
  function bar(x: number, y: number, width: number, height: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(width, height), height, height / 2);
    ctx.fill();
  }

  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  write(justMonth(wrapped.month), EDGE, 212, { size: 190, max: room });
  write(wrapped.finished ? "in spending" : "so far, in spending", EDGE, 276, { size: 44, color: SOFT, body: true });

  const quiet = wrapped.days?.quiet ?? 0;
  const [headline, under] = !hideAmounts
    ? [formatMoney({ amount: wrapped.total, currency }), `spent on ${count(wrapped.purchases, "purchase")}`]
    : quiet >= 3
      ? [String(quiet), "days without spending anything"]
      : [String(wrapped.purchases), wrapped.purchases === 1 ? "purchase" : "purchases"];
  write(headline, EDGE, 520, { size: 210, color: MARIGOLD });
  write(under, EDGE, 600, { size: 44, body: true });

  const most = wrapped.categories[0]?.amount ?? 1;
  wrapped.categories.forEach(({ category, amount, share }, i) => {
    const y = 728 + i * 122;
    write(category, EDGE, y, { size: 58, max: 560 });
    write(hideAmounts ? `${share}%` : formatMoney({ amount, currency }), WIDTH - EDGE, y, { size: 58, align: "right", max: 330 });
    bar(EDGE, y + 24, (room * amount) / most, 16, i === 0 ? TEXT : BAR);
  });

  if (wrapped.split) {
    const { rupeeShare } = wrapped.split;
    const y = 1108;
    const gap = 8;
    const left = Math.max(24, Math.min(room - 24 - gap, ((room - gap) * rupeeShare) / 100));
    bar(EDGE, y, left, 24, MARIGOLD);
    bar(EDGE + left + gap, y, room - left - gap, 24, LILAC);
    write(`Rupees ${rupeeShare}%`, EDGE, y + 76, { size: 40, body: true, max: 420 });
    write(`Dirhams ${100 - rupeeShare}%`, WIDTH - EDGE, y + 76, { size: 40, align: "right", body: true, max: 420 });
  } else if (wrapped.days) {
    write(`Busiest day: ${shortDay(wrapped.days.busiest.day)}`, EDGE, 1160, { size: 44, body: true });
  }
  write("NoBroke", EDGE, HEIGHT - 66, { size: 52, color: SOFT });

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The card could not be drawn."))), "image/png"),
  );
}

export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
