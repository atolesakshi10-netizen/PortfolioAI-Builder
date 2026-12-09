
import app from '../server/index.js';

export default function handler(req, res) {
  const requestUrl = new URL(
    req.url || '/',
    `https://${req.headers.host || 'localhost'}`
  );

  const expressPath = requestUrl.searchParams.get('__path');

  if (expressPath) {
    req.url = expressPath;
  }

  return app(req, res);
}
