// Keeps model weights on disk and out of memory. iOS closes web apps that use too much memory,
// so weights are downloaded in small pieces and later read back one tensor at a time.
const PIECE = 16 * 1024 * 1024;

async function folder(brain) {
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle('models', { create: true })).getDirectoryHandle(brain.id.replace('/', '_') + '_' + brain.revision.slice(0, 8), { create: true });
}

async function piece(url, from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` }, cache: 'no-store' });
      if (r.status !== 206) throw new Error(`fetch failed (${r.status})`);
      const data = new Uint8Array(await r.arrayBuffer());
      if (data.length !== to - from) throw new Error('fetch failed (cut short)');
      return data;
    } catch (e) {
      if (attempt >= 3) throw new Error(`fetch failed: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

// Continues where an interrupted download stopped.
export async function downloadWeights(brain, onProgress) {
  const dir = await folder(brain);
  const total = Object.values(brain.files).reduce((a, n) => a + n, 0);
  let loaded = 0;
  for (const [name, size] of Object.entries(brain.files)) {
    const file = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
    try {
      let at = Math.min(file.getSize(), size);
      loaded += at;
      const url = `https://huggingface.co/${brain.id}/resolve/${brain.revision}/onnx/${name}`;
      // Fetch a few pieces ahead, but write them in order so a partial file is always resumable.
      const ahead = [];
      let next = at;
      while (at < size) {
        while (ahead.length < 3 && next < size) {
          const to = Math.min(next + PIECE, size);
          const p = piece(url, next, to);
          p.catch(() => {}); // reported when it is awaited below
          ahead.push(p);
          next = to;
        }
        const data = await ahead.shift();
        if (file.write(data, { at }) !== data.length) throw new Error('quota: storage is full');
        file.flush();
        at += data.length;
        loaded += data.length;
        onProgress({ loaded, total, progress: (loaded / total) * 100 });
      }
    } finally { file.close(); }
  }
  onProgress({ loaded: total, total, progress: 100 });
}

// The runtime copies each slice out before asking for the next, so all slices share one buffer.
let scratch = new ArrayBuffer(0);

// Looks like one big byte array to the AI runtime, which only ever calls byteLength and subarray.
class DiskBytes extends Uint8Array {
  constructor(handle) { super(0); this.handle = handle; this.size = handle.getSize(); }
  get byteLength() { return this.size; }
  subarray(from, to) {
    if (scratch.byteLength < to - from) scratch = new ArrayBuffer(to - from);
    const out = new Uint8Array(scratch, 0, to - from);
    if (this.handle.read(out, { at: from }) !== out.length) throw new Error('A model file is damaged');
    return out;
  }
}

export async function openWeights(brain) {
  const dir = await folder(brain);
  const handles = [];
  const externalData = [];
  for (const path of Object.keys(brain.files)) {
    const handle = await (await dir.getFileHandle(path)).createSyncAccessHandle();
    handles.push(handle);
    externalData.push({ path, data: new DiskBytes(handle) });
  }
  return { externalData, close: () => { handles.forEach((h) => h.close()); scratch = new ArrayBuffer(0); } };
}
