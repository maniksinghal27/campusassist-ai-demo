// Xenova/all-MiniLM-L6-v2, revision 751bff37182d3f1213fa05d7196b954e230abad9
// Quantized ONNX export, Apache 2.0. ONNX Runtime Web 1.17.3 (MIT).
// No queries leave this worker. Warm after entering the workspace.
importScripts("./assets/search/ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL("./assets/search/", location.href).href;
let ready;
const vectors = new Map();
async function init() {
  postMessage({ progress: "vocabulary" });
  const response = await fetch("./assets/search/vocab.txt");
  if (!response.ok) throw Error("Missing vocabulary");
  const vocabulary = new Map(
    (await response.text()).split("\n").map((w, i) => [w, i]),
  );
  postMessage({ progress: "model and runtime (33 MB)" });
  const model = await ort.InferenceSession.create(
    "./assets/search/minilm.onnx",
    {
      executionProviders: ["wasm"],
    },
  );
  return { model, vocabulary };
}
// Greedy uncased BERT WordPiece, with special tokens and no batch padding.
function tokenize(text, vocab) {
  const ids = [101];
  const normalized = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  for (const word of normalized.match(/[\p{L}\p{N}]+|[^\s]/gu) || []) {
    let start = 0;
    const pieces = [];
    while (start < word.length) {
      let end = Math.min(word.length, start + 100),
        id;
      for (; end > start; end--) {
        id = vocab.get((start ? "##" : "") + word.slice(start, end));
        if (id !== undefined) break;
      }
      if (id === undefined) {
        pieces.splice(0, pieces.length, 100);
        break;
      }
      pieces.push(id);
      start = end;
    }
    ids.push(...pieces);
  }
  return [...ids.slice(0, 127), 102];
}
async function encode(text) {
  const { model, vocabulary } = await ready;
  const ids = tokenize(text, vocabulary);
  const tensor = (values) =>
    new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [
      1,
      ids.length,
    ]);
  const output = await model.run({
    input_ids: tensor(ids),
    attention_mask: tensor(ids.map(() => 1)),
    token_type_ids: tensor(ids.map(() => 0)),
  });
  const hidden = output.last_hidden_state;
  const vector = new Float32Array(hidden.dims[2]);
  for (let i = 0; i < hidden.data.length; i++)
    vector[i % vector.length] += hidden.data[i];
  const norm = Math.hypot(...vector);
  return vector.map((x) => x / norm);
}
onmessage = async ({ data: { query, documents, warm } }) => {
  try {
    ready ??= init();
    if (warm) {
      await ready;
      postMessage({ ready: true });
      return;
    }
    const q = await encode(query);
    const ranked = [];
    for (const { id, text } of documents) {
      if (!vectors.has(text)) vectors.set(text, await encode(text));
      const score = vectors.get(text).reduce((sum, x, i) => sum + x * q[i], 0);
      ranked.push({ id, score });
    }
    postMessage(ranked.sort((a, b) => b.score - a.score));
  } catch {
    postMessage(null);
  }
};
