/**
 * Wrap a JavaScript function script so it only runs on POST. Other methods,
 * such as GET from the editor preview or cross-site requests without CSRF
 * protection, get a 405 and no Bundle is ingested.
 */
export function postOnly(script: string) {
  // language=JavaScript
  return `
if (JSON.parse(require('fs').readFileSync(0, 'utf-8')).httpMethod !== 'POST') {
  console.log(JSON.stringify({ response: { statusCode: 405, headers: { Allow: 'POST' }, body: 'Method Not Allowed' } }));
  return;
}
${script.trim()}
`;
}
