/**
 * Load test against SPEC.md section 10:
 * Search API < 800 ms (p95) and Article page load < 2.5 s (p95) with 50 concurrent users.
 */
const WEB_URL = process.env.WEB_URL || 'http://localhost:3000';
const API_URL = process.env.API_URL || 'http://localhost:4000';
const CONCURRENCY = 50;
const REQUESTS_PER_WORKER = 4; // 200 total requests per benchmark

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function runBenchmark(label, makeUrl) {
  const latencies = [];
  let failures = 0;

  const workers = Array.from({ length: CONCURRENCY }, async (_, workerId) => {
    for (let iter = 0; iter < REQUESTS_PER_WORKER; iter++) {
      const start = performance.now();
      try {
        const res = await fetch(makeUrl(workerId, iter), {
          headers: {
            'X-Forwarded-For': `198.51.101.${workerId + 1}`,
          },
        });
        await res.text();
        if (!res.ok) failures += 1;
      } catch {
        failures += 1;
      }
      latencies.push(performance.now() - start);
    }
  });

  const wallStart = performance.now();
  await Promise.all(workers);
  const wallMs = performance.now() - wallStart;

  latencies.sort((a, b) => a - b);
  const stats = {
    label,
    totalRequests: latencies.length,
    concurrency: CONCURRENCY,
    failures,
    wallMs: Math.round(wallMs),
    p50Ms: Math.round(percentile(latencies, 50)),
    p95Ms: Math.round(percentile(latencies, 95)),
    p99Ms: Math.round(percentile(latencies, 99)),
    maxMs: Math.round(latencies[latencies.length - 1] ?? 0),
  };
  console.log(JSON.stringify(stats));
  return stats;
}

async function main() {
  // Warm up and fetch one real article ID
  const searchWarm = await fetch(`${API_URL}/api/v1/search?q=Adaptive`);
  if (!searchWarm.ok) {
    throw new Error(`Search warmup failed: ${searchWarm.status}`);
  }
  const searchData = await searchWarm.json();
  const articleIds = searchData.items.map((a) => a.id);
  if (articleIds.length === 0) {
    throw new Error('No articles found for load test');
  }

  // Warm up article page SSR
  await fetch(`${WEB_URL}/articles/${articleIds[0]}`);

  const searchStats = await runBenchmark(
    'Search API (GET /api/v1/search?q=Adaptive)',
    () => `${API_URL}/api/v1/search?q=Adaptive`,
  );

  const articleStats = await runBenchmark(
    'Article SSR page (GET /articles/[id])',
    (workerId, iter) =>
      `${WEB_URL}/articles/${articleIds[(workerId + iter) % articleIds.length]}`,
  );

  if (searchStats.failures > 0 || articleStats.failures > 0) {
    throw new Error(`Load test had HTTP failures: search=${searchStats.failures}, article=${articleStats.failures}`);
  }
  if (searchStats.p95Ms >= 800) {
    throw new Error(`Search API p95 (${searchStats.p95Ms} ms) exceeded 800 ms target`);
  }
  if (articleStats.p95Ms >= 2500) {
    throw new Error(`Article page p95 (${articleStats.p95Ms} ms) exceeded 2500 ms target`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
