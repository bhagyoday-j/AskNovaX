import { PDFParse } from 'pdf-parse';

export class PdfError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PdfError';
    this.status = 422;
    this.expose = true;
  }
}

export async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const text = String(result.text || '').replace(/^--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '');
    return {
      text,
      pages: Number(result.total) || 0,
    };
  } catch (error) {
    throw new PdfError(`Could not read this PDF: ${error.message}`);
  } finally {
    await parser.destroy().catch(() => {});
  }
}
