export function unzip(buffer: Uint8Array): Map<string, { method: number; data: Uint8Array }>;
export function unpack(entry: { method: number; data: Uint8Array }): Buffer;
