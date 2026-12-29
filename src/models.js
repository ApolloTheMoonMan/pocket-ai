// "files" are the big weight files with their exact sizes. They are streamed to disk by files.js.
const weights = (decoder, embed, vision) => ({
  'decoder_model_merged_q4.onnx_data': decoder,
  'embed_tokens_q4.onnx_data': embed,
  'vision_encoder_q4.onnx_data': vision,
});
export const BRAINS = {
  light: {
    id: 'onnx-community/LFM2.5-VL-450M-ONNX', revision: '24e63007ff1aaafbde27c89eb01a0513f4f61482',
    label: 'Light', note: 'Fastest, uses the least memory', files: weights(260075520, 42991616, 61450240),
  },
  standard: {
    id: 'onnx-community/Qwen3.5-0.8B-ONNX-OPT', revision: '9a4c21d8f724176b0a7edaaed36303044451886e',
    label: 'Standard', note: 'Best balance', files: weights(483655680, 162897920, 68267008),
  },
  large: {
    id: 'onnx-community/Qwen3.5-2B-ONNX-OPT', revision: 'ed446636739bf426e73c5a00714fd8e010d36c21',
    label: 'Large', note: 'Smarter, may run out of memory', files: weights(1207357440, 325795840, 217952256),
  },
};
export const sizeOf = (b) => Object.values(b.files).reduce((a, n) => a + n, 0);
export const EARS = { id: 'onnx-community/whisper-base' };
