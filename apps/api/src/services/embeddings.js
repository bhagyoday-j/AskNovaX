import { env, pipeline } from '@huggingface/transformers';
import { config } from '../config.js';

// Model files are cached on disk; inference runs in this process.
env.cacheDir = config.embeddings.cacheDir;
env.allowLocalModels = true;
env.allowRemoteModels = true;

let extractorPromise = null;
let queue = Promise.resolve();

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', config.embeddings.model).catch((error) => {
      extractorPromise = null;
      throw error;
    });
  }
  return extractorPromise;
}

async function runEmbeddings(texts) {
  const extractor = await getExtractor();
  const vectors = [];

  for (let start = 0; start < texts.length; start += config.embeddings.batchSize) {
    const batch = texts
      .slice(start, start + config.embeddings.batchSize)
      .map((text) => String(text).slice(0, 8000));

    const output = await extractor(batch, { pooling: 'mean', normalize: true });
    const rows = output.tolist();

    for (const vector of rows) {
      if (vector.length !== config.embeddings.dimensions) {
        throw new Error(
          `Embedding model returned ${vector.length} dimensions, expected ${config.embeddings.dimensions}.`
        );
      }
      vectors.push(vector);
    }
  }

  return vectors;
}

/**
 * Embeds one or more texts. Calls are serialized so concurrent HTTP requests
 * and the ingestion worker do not run the model simultaneously.
 */
export function embedTexts(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return Promise.resolve([]);

  const run = () => runEmbeddings(texts);
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

export async function embedQuery(text) {
  const [vector] = await embedTexts([text]);
  return vector;
}

/** Loads the model ahead of the first request. Safe to call more than once. */
export async function warmupEmbeddings() {
  await embedTexts(['warmup']);
}
