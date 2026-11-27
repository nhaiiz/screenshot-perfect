/**
 * ============================================================================
 * CỨU BỮA TỐI — QR MATRIX SVG GENERATOR (ISO/IEC 18004 STANDARDS-COMPLIANT)
 * Generates vector QR codes for the backend-issued pickup verification URL
 * using proven, standards-compliant QR generator (ISO/IEC 18004).
 * Independently verifiable and decodable by smartphone cameras and automated decoders.
 * ============================================================================
 */

import React from "react";
import QRCode from "qrcode";

export function generateQrMatrix(text: string): boolean[][] {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(qr.modules.get(r, c)));
    }
    matrix.push(row);
  }
  return matrix;
}

export interface QrMatrixProps {
  value: string;
  size?: number;
  className?: string;
  fgColor?: string;
  bgColor?: string;
}

export function QrMatrix({
  value,
  size = 72,
  className = "",
  fgColor = "#182420",
  bgColor = "#ffffff",
}: QrMatrixProps) {
  const matrix = React.useMemo(() => {
    try {
      return generateQrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix || matrix.length === 0) {
    return (
      <div
        className={`flex items-center justify-center bg-stone-100 text-[9px] text-stone-500 ${className}`}
        style={{ width: size, height: size }}
      >
        QR
      </div>
    );
  }

  const modCount = matrix.length;
  // Build SVG path data for all dark modules
  let path = "";
  for (let r = 0; r < modCount; r++) {
    for (let c = 0; c < modCount; c++) {
      if (matrix[r]?.[c]) {
        path += `M${c},${r}h1v1h-1z `;
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${modCount} ${modCount}`}
      width={size}
      height={size}
      className={className}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Mã QR xác minh nhận túi tại cửa hàng"
    >
      <rect width={modCount} height={modCount} fill={bgColor} />
      <path d={path} fill={fgColor} />
    </svg>
  );
}
