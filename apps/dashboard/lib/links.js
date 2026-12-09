const base = (process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:3000').replace(/\/+$/, '');

export const demoUrl = `${base}/demo/`;
export const apiUrl = base;
