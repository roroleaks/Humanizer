/**
 * Test environment: never call real AI providers from unit tests.
 * (Live behaviour is covered by audit/harness.py against a deployment.)
 */
for (const key of Object.keys(process.env)) {
  if (/^SH_AI_.*(API_KEY|BASE_URL)$/.test(key)) delete process.env[key];
}
