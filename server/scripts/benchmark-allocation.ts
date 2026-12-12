import { writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem, type } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { FairDistributionStrategy } from '../src/allocation/fair-distribution';
import { LeastDutiesFirstStrategy } from '../src/allocation/least-duties-first';
import type { AllocationStrategy } from '../src/allocation/strategy';
import { benchmarkScenarios, buildBenchmarkInput } from '../tests/helpers-benchmark';

const strategies: { name: string; create: () => AllocationStrategy }[] = [
  { name: 'Fair Distribution', create: () => new FairDistributionStrategy() },
  { name: 'Least Duties First', create: () => new LeastDutiesFirstStrategy() },
];

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function formatMs(value: number): string {
  return value.toFixed(2);
}

const rows: string[] = [];
for (const scenario of benchmarkScenarios) {
  for (const definition of strategies) {
    const input = buildBenchmarkInput(scenario);
    const strategy = definition.create();
    let result = strategy.allocate(input);
    const timings: number[] = [];
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      result = strategy.allocate(input);
      timings.push(performance.now() - start);
    }

    rows.push([
      scenario,
      definition.name,
      '5',
      formatMs(Math.min(...timings)),
      formatMs(median(timings)),
      formatMs(Math.max(...timings)),
      String(result.duties.length),
      String(result.vacancies.reduce((total, vacancy) => total + vacancy.missing, 0)),
    ].join(' | '));
  }
}

const cpuList = cpus();
const environment = [
  `Node: ${process.version}`,
  `OS: ${type()} ${release()} (${platform()} ${process.arch})`,
  `CPU: ${cpuList[0]?.model ?? 'Unknown'} (${cpuList.length} logical cores)`,
  `Total RAM: ${(totalmem() / (1024 ** 3)).toFixed(2)} GiB`,
  `Date: ${new Date().toISOString()}`,
];

const report = [
  '# Allocation performance benchmark',
  '',
  ...environment,
  '',
  '| Scenario | Strategy | Runs | Min ms | Median ms | Max ms | Filled | Vacant |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...rows.map((row) => `| ${row} |`),
].join('\n');

const outputPath = resolve(__dirname, '..', '..', 'docs', 'performance-benchmark.md');
writeFileSync(outputPath, `${report}\n`, 'utf8');
console.log(report);
