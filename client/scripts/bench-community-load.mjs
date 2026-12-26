import { loadCaseThread, loadCommunityWorkspace } from '../src/pages/community/communityData.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const API_DELAY_MS = 40;
const RUNS = 30;

function workspaceApi() {
  return async (path) => {
    await wait(API_DELAY_MS);
    if (path === '/me') return { professional: true };
    if (path === '/professional/cases') return [{ id: 'case-1' }];
    if (path === '/professional/queue') return [{ id: 'queue-1' }];
    if (path === '/professional/alerts') return [{ id: 'alert-1' }];
    if (path === '/professional/reveals') return [{ id: 'reveal-1' }];
    return [];
  };
}

function threadApi() {
  return async (path) => {
    await wait(API_DELAY_MS);
    if (path.includes('/messages')) return [{ id: 'message-1' }];
    return [{ id: 'revision-1' }];
  };
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (percentile) => sorted[Math.min(sorted.length - 1, Math.ceil((percentile / 100) * sorted.length) - 1)];
  return { p50: at(50).toFixed(1), p95: at(95).toFixed(1) };
}

async function bench(name, task) {
  for (let index = 0; index < 3; index += 1) await task();
  const samples = [];
  for (let index = 0; index < RUNS; index += 1) {
    const started = performance.now();
    await task();
    samples.push(performance.now() - started);
  }
  const { p50, p95 } = stats(samples);
  console.log(`${name.padEnd(28)} p50 ${p50.padStart(6)} ms   p95 ${p95.padStart(6)} ms`);
}

console.log(`Synthetic benchmark: ${API_DELAY_MS} ms per API read, ${RUNS} runs\n`);
await bench('workspace sequential', () => loadCommunityWorkspace(workspaceApi(), { parallel: false }));
await bench('workspace parallel', () => loadCommunityWorkspace(workspaceApi()));
await bench('thread sequential', () => loadCaseThread(threadApi(), { id: 'case-1', threadId: 'thread-1' }, { parallel: false }));
await bench('thread parallel', () => loadCaseThread(threadApi(), { id: 'case-1', threadId: 'thread-1' }));
