import {
  env, pipeline, AutoProcessor, AutoModelForImageTextToText, TextStreamer,
  InterruptableStoppingCriteria, RawImage,
} from '@huggingface/transformers';
import { BRAINS, EARS } from './models.js';
import { downloadWeights, openWeights } from './files.js';

env.allowLocalModels = false;
env.useWasmCache = false; // the service worker already saves these files

let brain = null;
let ears = null;
const stopper = new InterruptableStoppingCriteria();
const send = (type, data = {}) => postMessage({ type, ...data });

function progress(what) {
  let last = 0;
  return (p) => {
    if (p.status !== 'progress_total') return;
    const now = Date.now();
    if (now - last < 150 && p.progress < 100) return;
    last = now;
    send('progress', { what, loaded: p.loaded, total: p.total, progress: p.progress });
  };
}

async function hasGpu() {
  try { return !!(await navigator.gpu?.requestAdapter()); } catch { return false; }
}

async function loadBrain(size) {
  if (brain?.size === size) return;
  if (brain) { const old = brain; brain = null; await old.model.dispose(); }
  if (!await hasGpu()) throw new Error('no-gpu');
  const spec = BRAINS[size];
  const { id, revision } = spec;
  await downloadWeights(spec, (p) => send('progress', { what: 'brain', ...p }));
  const processor = await AutoProcessor.from_pretrained(id, { revision });
  const weights = await openWeights(spec);
  try {
    const model = await AutoModelForImageTextToText.from_pretrained(id, {
      revision,
      device: 'webgpu',
      dtype: { embed_tokens: 'q4', vision_encoder: 'q4', decoder_model_merged: 'q4' },
      use_external_data_format: false, // we supply the weights from disk instead
      session_options: { externalData: weights.externalData },
    });
    brain = { size, processor, model };
  } finally { weights.close(); }
}

async function loadEars() {
  // Runs on the CPU, which leaves GPU memory for the main model.
  ears ??= await pipeline('automatic-speech-recognition', EARS.id, {
    device: 'wasm', dtype: 'q8', progress_callback: progress('ears'),
  });
}

async function chat({ messages, image, maxTokens, temperature }) {
  const { processor, model, size } = brain;
  stopper.reset();
  const prompt = processor.apply_chat_template(messages, {
    add_generation_prompt: true, tokenize: false, enable_thinking: false,
  });
  let inputs;
  if (image) {
    const picture = await RawImage.fromBlob(image);
    // The two model families take these arguments in a different order.
    inputs = size === 'light' ? await processor(picture, prompt, { add_special_tokens: false }) : await processor(prompt, [picture]);
  } else inputs = processor.tokenizer(prompt, { add_special_tokens: false });
  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function: (text) => send('token', { text }),
  });
  await model.generate({
    ...inputs,
    max_new_tokens: maxTokens,
    do_sample: temperature > 0,
    ...(temperature > 0 ? { temperature, top_k: 20, top_p: 0.9 } : {}),
    repetition_penalty: 1.05,
    streamer,
    stopping_criteria: stopper,
  });
}

const jobs = {
  init: ({ base }) => {
    const ort = env.backends.onnx.wasm;
    ort.wasmPaths = {
      mjs: base + 'ort/ort-wasm-simd-threaded.asyncify.mjs',
      wasm: base + 'ort/ort-wasm-simd-threaded.asyncify.wasm',
    };
  },
  loadBrain: ({ size }) => loadBrain(size),
  loadEars,
  chat: async (m) => { await loadBrain(m.size); await chat(m); },
  transcribe: async ({ audio }) => {
    await loadEars();
    const out = await ears(audio, { chunk_length_s: 30, stride_length_s: 5 });
    return out.text.trim();
  },
};

// One job at a time, because the phone has only one GPU. "stop" jumps the queue.
let queue = Promise.resolve();
onmessage = ({ data }) => {
  if (data.type === 'stop') return stopper.interrupt();
  queue = queue.then(async () => {
    try { send('done', { job: data.job, result: await jobs[data.type](data) }); }
    catch (e) { console.error(e); send('failed', { job: data.job, error: String(e?.message || e) }); }
  });
};
