import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runQuickTest() {
  const logs = [];
  const origLog = console.log;

  // Capture every console.log line AND still print it in your terminal
  console.log = (...args) => {
    const line = args
      .map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a)))
      .join(' ');
    logs.push(line);
    origLog.apply(console, args);
  };

  try {
    // 1. Write a quick temp file
    const tempFile = path.join(__dirname, 'moonbyte-temp.txt');
    fs.writeFileSync(tempFile, 'Moonbyte quick test OK\n', 'utf8');
    console.log('✅ Temp file created:', tempFile);

    // 2. Binary search demo
    const arr = [2, 5, 8, 12, 16, 23, 38, 56, 72, 91];
    const target = 23;
    let left = 0;
    let right = arr.length - 1;
    let found = -1;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      if (arr[mid] === target) {
        found = mid;
        break;
      }
      if (arr[mid] < target) left = mid + 1;
      else right = mid - 1;
    }
    console.log(`✅ Binary search found ${target} at index ${found}`);

    // 3. Clean up temp file
    fs.unlinkSync(tempFile);
    console.log('✅ Temp file cleaned up');

    // 4. Tiny test HTTP server (returns all captured logs as JSON)
    const testServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          reply: logs.join('\n'),
          logs,
          nextStep: 'Continue',
        })
      );
    });

    await new Promise((resolve, reject) => {
      testServer.once('error', reject);
      testServer.listen(8899, () => {
        console.log('✅ Test server running at http://localhost:8899');
        resolve();
      });
    });

    return logs;
  } finally {
    console.log = origLog;
  }
}

runQuickTest().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exitCode = 1;
});