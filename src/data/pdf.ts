import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { Piece } from "../../shared/statement.ts";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Reads the words of a PDF and where they sit, on this device. This file is only loaded when a PDF is chosen. */
export async function readPdf(data: Uint8Array, password: string): Promise<Piece[][] | "locked" | "wrong-password"> {
  // It takes the bytes away with it, so give it a copy in case the password has to be tried again.
  const task = getDocument({ data: data.slice(), password, useWasm: false });
  try {
    const pdf = await task.promise;
    const pages: Piece[][] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      pages.push(
        items.flatMap((item) => {
          if (!("str" in item)) return [];
          const [, , , , x, y] = item.transform as number[];
          return [{ text: item.str, x: x ?? 0, y: y ?? 0, width: item.width, height: item.height }];
        }),
      );
    }
    return pages;
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") return password === "" ? "locked" : "wrong-password";
    throw error;
  } finally {
    await task.destroy();
  }
}
