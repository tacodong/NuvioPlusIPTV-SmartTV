// Counts ASCII tags such as "<programme" in a byte stream that arrives in
// chunks, without decoding or keeping the stream. A tag split across two
// chunks is still counted once.

function toBytes(text) {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

function matchesAt(buffer, offset, pattern) {
  for (let index = 0; index < pattern.length; index += 1) {
    if (buffer[offset + index] !== pattern[index]) {
      return false;
    }
  }
  return true;
}

export function createTagCounter(tags) {
  const patterns = tags.map((tag) => ({ tag, bytes: toBytes(tag) }));
  const longest = patterns.reduce((max, pattern) => Math.max(max, pattern.bytes.length), 0);
  const firstBytes = new Uint8Array(256);
  patterns.forEach((pattern) => {
    firstBytes[pattern.bytes[0]] = 1;
  });
  const counts = {};
  patterns.forEach((pattern) => {
    counts[pattern.tag] = 0;
  });
  let carry = new Uint8Array(0);
  let totalBytes = 0;

  return {
    push(chunk) {
      if (!chunk || !chunk.length) {
        return;
      }
      totalBytes += chunk.length;
      const buffer = new Uint8Array(carry.length + chunk.length);
      buffer.set(carry, 0);
      buffer.set(chunk, carry.length);
      // Matches that start inside the carry were not counted last time,
      // because the carry is shorter than the longest tag.
      const lastStart = buffer.length - 1;
      for (let offset = 0; offset <= lastStart; offset += 1) {
        if (!firstBytes[buffer[offset]]) {
          continue;
        }
        for (let index = 0; index < patterns.length; index += 1) {
          const pattern = patterns[index];
          if (offset + pattern.bytes.length > buffer.length) {
            continue;
          }
          if (offset + pattern.bytes.length <= carry.length) {
            // Entirely inside the carry: counted with the previous chunk.
            continue;
          }
          if (matchesAt(buffer, offset, pattern.bytes)) {
            counts[pattern.tag] += 1;
          }
        }
      }
      const keep = Math.min(buffer.length, Math.max(0, longest - 1));
      carry = buffer.slice(buffer.length - keep);
    },
    get counts() {
      return { ...counts };
    },
    get totalBytes() {
      return totalBytes;
    }
  };
}
