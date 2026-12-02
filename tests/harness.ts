/** Minimal test harness: named checks, summary, non-zero exit on failure. */
let passed = 0;
let failed = 0;
const failures: string[] = [];

export function check(condition: unknown, name: string, detail?: unknown): void {
  if (condition) {
    passed++;
    console.log(`  [PASS] ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  [FAIL] ${name}${detail !== undefined ? ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  }
}

export function group(name: string): void {
  console.log(`\n-- ${name}`);
}

export async function run(title: string, fn: () => Promise<void> | void): Promise<void> {
  console.log(`=== ${title} ===`);
  try {
    await fn();
  } catch (err: any) {
    failed++;
    failures.push(`uncaught: ${err?.message}`);
    console.log(`  [FAIL] Uncaught error: ${err?.stack || err}`);
  }
  console.log(`\n=== ${title}: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    console.log('Failures:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
  process.exit(0);
}
