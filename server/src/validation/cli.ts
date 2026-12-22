import { runValidationSuite } from './suite.js';

const report = await runValidationSuite();
console.log('\n=== LifeLine AI Validation Report ===');
console.log(`Run at: ${report.runAt}`);
console.log(`Duration: ${report.durationMs} ms`);
console.log(`Result: ${report.allPassed ? 'ALL PASSED' : 'FAILURES DETECTED'}\n`);

for (const c of report.checks) {
  const badge = c.passed ? '[PASS]' : '[FAIL]';
  console.log(`${badge} ${c.name}: measured="${c.measured}" (target="${c.target}")`);
  console.log(`       ${c.details}`);
}

process.exit(report.allPassed ? 0 : 1);
