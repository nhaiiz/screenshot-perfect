import { PhotonImage, SamplingFilter, resize } from "@cf-wasm/photon";
import { imageSize } from "image-size";
import { maxImageBytes } from "./bag-image";
import { ApiError } from "./errors";
import { PayloadLimitError, readBytes } from "./transport";

const maxPixels = 4_000_000;
const maxInputSide = 4096;
const maxOutputSide = 1600;
const acceptedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

function matchesContainer(input: Uint8Array, kind: string): boolean {
  const size = input.byteLength;
  if (size < 12) return false;
  const u32 = new DataView(input.buffer, input.byteOffset, size);
  const tag = (offset: number, name: string) =>
    Array.from(name).every((char, index) => input[offset + index] === char.charCodeAt(0));

  if (kind === "jpg") {
    return (
      input[0] === 0xff && input[1] === 0xd8 && input[size - 2] === 0xff && input[size - 1] === 0xd9
    );
  }
  if (kind === "png") {
    if (u32.getUint32(0) !== 0x89504e47 || u32.getUint32(4) !== 0x0d0a1a0a) return false;
    for (let i = 8; i + 12 <= size;) {
      const length = u32.getUint32(i);
      const next = i + length + 12;
      if (next > size || tag(i + 4, "acTL")) return false;
      if (tag(i + 4, "IEND")) return length === 0 && next === size;
      i = next;
    }
    return false;
  }
  if (!tag(0, "RIFF") || !tag(8, "WEBP") || u32.getUint32(4, true) + 8 !== size) return false;
  let i = 12;
  for (; i + 8 <= size;) {
    const length = u32.getUint32(i + 4, true);
    const next = i + 8 + length + (length % 2);
    if (
      next > size ||
      tag(i, "ANIM") ||
      tag(i, "ANMF") ||
      (tag(i, "VP8X") && (length !== 10 || (input[i + 8]! & 2) !== 0))
    )
      return false;
    i = next;
  }
  return i === size;
}

export async function prepareBagImage(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  const type = acceptedTypes.get(request.headers.get("Content-Type") ?? "");
  if (!type) throw new ApiError(415, "UNSUPPORTED_IMAGE_TYPE");
  const contentLength = request.headers.get("Content-Length");
  if (contentLength !== null && Number(contentLength) > maxImageBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE");
  }
  let input: Uint8Array;
  try {
    input = await readBytes(
      request,
      maxImageBytes,
      AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    );
  } catch (error) {
    if (error instanceof PayloadLimitError) throw new ApiError(413, "PAYLOAD_TOO_LARGE");
    throw new ApiError(400, "INVALID_IMAGE");
  }

  let decoded: PhotonImage | undefined;
  let resized: PhotonImage | undefined;
  try {
    if (!matchesContainer(input, type)) throw new Error("INVALID_CONTAINER");
    const { type: detected, width, height } = imageSize(input);
    if (detected !== type || !width || !height) throw new Error("INVALID_IMAGE");
    if (width > maxInputSide || height > maxInputSide || width * height > maxPixels) {
      throw new ApiError(422, "IMAGE_DIMENSIONS_UNSUPPORTED");
    }
    decoded = PhotonImage.new_from_byteslice(input);
    if (decoded.get_width() !== width || decoded.get_height() !== height) {
      throw new Error("INVALID_DIMENSIONS");
    }
    const scale = Math.min(1, maxOutputSide / Math.max(width, height));
    const output =
      scale === 1
        ? decoded
        : (resized = resize(
            decoded,
            Math.max(1, Math.round(width * scale)),
            Math.max(1, Math.round(height * scale)),
            SamplingFilter.Triangle,
          ));
    const bytes = output.get_bytes_webp();
    if (bytes.byteLength === 0 || !matchesContainer(bytes, "webp"))
      throw new Error("INVALID_OUTPUT");
    if (bytes.byteLength > maxImageBytes) throw new ApiError(413, "PAYLOAD_TOO_LARGE");
    return Uint8Array.from(bytes);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(422, "INVALID_IMAGE");
  } finally {
    resized?.free();
    decoded?.free();
  }
}
