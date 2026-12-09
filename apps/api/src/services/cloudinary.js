import { createHash } from 'node:crypto';
import { config } from '../config.js';

export function isCloudinaryConfigured() {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  return Boolean(cloudName && apiKey && apiSecret);
}

/**
 * Uploads a PDF as a raw asset. Returns the secure URL, or null when Cloudinary
 * is not configured. The browser never receives Cloudinary credentials.
 */
export async function uploadPdf(buffer, { filename, documentId }) {
  if (!isCloudinaryConfigured()) return null;

  const { cloudName, apiKey, apiSecret, folder } = config.cloudinary;
  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = `documents/${documentId}`;

  const signatureParams = { folder, public_id: publicId, timestamp };
  const toSign = Object.keys(signatureParams)
    .sort()
    .map((key) => `${key}=${signatureParams[key]}`)
    .join('&');
  const signature = createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/pdf' }), filename);
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('signature', signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`, {
    method: 'POST',
    body: form,
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 200);
    throw new Error(`Cloudinary upload failed (${response.status}): ${detail}`);
  }

  const data = await response.json();
  return data.secure_url || null;
}
