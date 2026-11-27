import { describe, it, expect } from "vitest";
import jsQR from "jsqr";
import { generateQrMatrix } from "./qr-matrix";

function decodeMatrixWithJsQr(matrix: boolean[][]): string | null {
  const quietZone = 4;
  const moduleSize = 4;
  const matrixSize = matrix.length;
  const totalModules = matrixSize + quietZone * 2;
  const pixelSize = totalModules * moduleSize;

  const rgba = new Uint8ClampedArray(pixelSize * pixelSize * 4);
  // Default background is white (255, 255, 255, 255)
  rgba.fill(255);

  for (let r = 0; r < matrixSize; r++) {
    for (let c = 0; c < matrixSize; c++) {
      const isBlack = matrix[r]?.[c];
      if (isBlack) {
        const startY = (r + quietZone) * moduleSize;
        const startX = (c + quietZone) * moduleSize;
        for (let py = 0; py < moduleSize; py++) {
          for (let px = 0; px < moduleSize; px++) {
            const idx = ((startY + py) * pixelSize + (startX + px)) * 4;
            rgba[idx] = 0;
            rgba[idx + 1] = 0;
            rgba[idx + 2] = 0;
            rgba[idx + 3] = 255;
          }
        }
      }
    }
  }

  const code = jsQR(rgba, pixelSize, pixelSize);
  return code ? code.data : null;
}

describe("generateQrMatrix (PR05.3 QR Validation & Independent Decoding)", () => {
  it("encodes a real backend-issued QR URL format (v1.<nonce>.<signature>)", () => {
    const canonicalQrUrl =
      "https://cuubuatoi.vn/pickup/verify#v1.731dea10-0412-4481-a000-000000000001.abcdefghijklmnopqrstuvwxyz0123456789-_ABCDEF";
    
    // Total URL length is around 110-125 characters
    expect(canonicalQrUrl.length).toBeGreaterThan(100);

    const matrix = generateQrMatrix(canonicalQrUrl);
    expect(matrix).toBeDefined();
    expect(Array.isArray(matrix)).toBe(true);
    
    // Matrix should be square (size 41 for Version 6 or 45 for Version 7)
    const size = matrix.length;
    expect([41, 45, 49]).toContain(size);
    for (const row of matrix) {
      expect(row.length).toBe(size);
      for (const cell of row) {
        expect(typeof cell).toBe("boolean");
      }
    }

    // Top-left finder pattern must have center black module at (3, 3)
    expect(matrix[3]?.[3]).toBe(true);
    // Finder corners at (0, 0), (0, 6), (6, 0), (6, 6) must be black
    expect(matrix[0]?.[0]).toBe(true);
    expect(matrix[0]?.[6]).toBe(true);
    expect(matrix[6]?.[0]).toBe(true);
    expect(matrix[6]?.[6]).toBe(true);

    // Independent QR Decoding Verification using jsQR (ISO/IEC 18004 standard)
    const decodedText = decodeMatrixWithJsQr(matrix);
    expect(decodedText).toBe(canonicalQrUrl);
  });

  it("handles maximum length QR URLs with long origin domain and decodes reliably", () => {
    const longOriginQrUrl =
      "https://staging-app-cuubuatoi-v10-preview.internal.food/pickup/verify#v1.20000000-0000-4000-8000-000000000001.mNOpqRsTuVwXyZ0123456789-_ABCDEFGHIJKLMNOPQ";
    
    expect(longOriginQrUrl.length).toBeGreaterThan(140);
    const matrix = generateQrMatrix(longOriginQrUrl);
    expect(matrix.length).toBeGreaterThanOrEqual(41);
    expect(matrix[3]?.[3]).toBe(true);

    const decodedText = decodeMatrixWithJsQr(matrix);
    expect(decodedText).toBe(longOriginQrUrl);
  });
});
