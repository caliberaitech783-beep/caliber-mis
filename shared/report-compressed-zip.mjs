// Write compressed ZIP parts one at a time without building a full worksheet XML string.
const encoder = new TextEncoder();
const CRC_TABLE = Uint32Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
const MAX_SIZE = 0xffffffff;

function header(signature, size) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  return {bytes, small: (at, value) => view.setUint16(at, value, true), large: (at, value) => view.setUint32(at, value, true)};
}

async function deflate(parts) {
  const iterator = parts[Symbol.iterator]();
  let size = 0, crc = 0xffffffff, wrapped = false, compression;
  try {
    compression = new CompressionStream('deflate-raw');
  } catch {
    compression = new CompressionStream('deflate');
    wrapped = true;
  }
  const input = new ReadableStream({
    pull(controller) {
      let chunk = '';
      while (chunk.length < 128 * 1024) {
        const next = iterator.next();
        if (next.done) break;
        chunk += next.value;
      }
      if (!chunk.length) return controller.close();
      const bytes = encoder.encode(chunk);
      size += bytes.length;
      if (size > MAX_SIZE) throw new Error('This Excel sheet exceeds the file size limit. Choose a shorter period.');
      for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 255];
      controller.enqueue(bytes);
    },
  });
  const blob = await new Response(input.pipeThrough(compression)).blob();
  return {compressed: wrapped ? blob.slice(2, -4) : blob, size, checksum: (crc ^ 0xffffffff) >>> 0};
}

export function createReportZip(mimeType) {
  const chunks = [], directory = [];
  let offset = 0;
  async function add(name, content) {
    const filename = encoder.encode(name);
    const {compressed, size, checksum} = await deflate(typeof content === 'string' ? [content] : content);
    const part = header(0x04034b50, 30);
    part.small(4, 20);
    part.small(8, 8);
    part.small(12, 33); // 1 January 1980 in the ZIP date field.
    part.large(14, checksum);
    part.large(18, compressed.size);
    part.large(22, size);
    part.small(26, filename.length);
    directory.push({filename, size, compressedSize: compressed.size, checksum, offset});
    chunks.push(part.bytes, filename, compressed);
    offset += part.bytes.length + filename.length + compressed.size;
    if (offset > MAX_SIZE) throw new Error('This workbook exceeds the Excel file size limit. Choose a shorter period.');
  }
  function finish() {
    const start = offset;
    for (const entry of directory) {
      const part = header(0x02014b50, 46);
      part.small(4, 20);
      part.small(6, 20);
      part.small(10, 8);
      part.small(14, 33);
      part.large(16, entry.checksum);
      part.large(20, entry.compressedSize);
      part.large(24, entry.size);
      part.small(28, entry.filename.length);
      part.large(42, entry.offset);
      chunks.push(part.bytes, entry.filename);
      offset += part.bytes.length + entry.filename.length;
    }
    if (offset > MAX_SIZE || directory.length >= 65535) throw new Error('This workbook exceeds the Excel file size limit.');
    const end = header(0x06054b50, 22);
    end.small(8, directory.length);
    end.small(10, directory.length);
    end.large(12, offset - start);
    end.large(16, start);
    return new Blob([...chunks, end.bytes], {type: mimeType});
  }
  return {add, finish};
}
