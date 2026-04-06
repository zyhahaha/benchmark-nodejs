#!/usr/bin/env node
/**
 * 跨平台 Node.js 性能基准测试
 * 用于对比 Termux / Armbian / PC 的性能差异
 *
 * 用法: node benchmark.js
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { performance } = require('perf_hooks');

// ============================================================
//  系统信息采集
// ============================================================
function collectSystemInfo() {
  const info = {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    osRelease: os.release(),
    osType: os.type(),
    totalMemory: os.totalmem(),
    freeMemory: os.freemem(),
    cpuCount: os.cpus().length,
    cpuModel: os.cpus()[0]?.model || 'unknown',
    cpuSpeed: os.cpus()[0]?.speed || 0,
    uptime: os.uptime(),
  };

  // 尝试获取更详细的 OS 信息
  try {
    if (os.platform() === 'android' || process.env.TERMUX_VERSION) {
      info.environment = 'Termux';
      try { info.termuxVersion = process.env.TERMUX_VERSION; } catch {}
    } else if (os.arch().includes('arm') || os.arch() === 'aarch64') {
      info.environment = 'Armbian/Linux ARM';
    } else {
      info.environment = 'PC (Desktop/Server)';
    }
  } catch {}

  // 尝试读取更多 Linux 系统信息
  try {
    if (fs.existsSync('/etc/os-release')) {
      const osRelease = fs.readFileSync('/etc/os-release', 'utf8');
      const match = osRelease.match(/PRETTY_NAME="?(.+?)"?\n/);
      if (match) info.osPrettyName = match[1];
    }
  } catch {}

  return info;
}

// ============================================================
//  工具函数
// ============================================================
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function runBenchmark(name, fn, warmup = 0, iterations = 1) {
  // 预热
  for (let i = 0; i < warmup; i++) fn();

  const times = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const result = fn();
    const end = performance.now();
    times.push(end - start);
  }

  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const min = Math.min(...times);
  const max = Math.max(...times);
  return { name, avg, min, max, unit: 'ms', iterations };
}

// ============================================================
//  基准测试项目
// ============================================================

// 1. CPU 整数运算
function benchIntegerMath() {
  return runBenchmark('CPU 整数运算', () => {
    let x = 0;
    for (let i = 0; i < 50_000_000; i++) {
      x += i;
      x ^= (i << 3);
      x = (x * 31) | 0;
    }
    return x;
  }, 1, 3);
}

// 2. CPU 浮点运算
function benchFloatMath() {
  return runBenchmark('CPU 浮点运算', () => {
    let x = 1.0;
    for (let i = 0; i < 20_000_000; i++) {
      x = Math.sin(x) * Math.cos(x) + Math.sqrt(Math.abs(x));
      x = Math.log(Math.abs(x) + 1);
    }
    return x;
  }, 1, 3);
}

// 3. JSON 序列化/反序列化
function benchJSON() {
  const data = [];
  for (let i = 0; i < 1000; i++) {
    data.push({
      id: i, name: `item_${i}`, value: Math.random() * 1000,
      tags: ['a', 'b', 'c', 'd', 'e'],
      nested: { x: i, y: i * 2, z: [1, 2, 3, 4, 5] }
    });
  }
  const jsonStr = JSON.stringify(data);

  return runBenchmark('JSON 序列化 (1000对象)', () => {
    for (let i = 0; i < 200; i++) {
      JSON.parse(jsonStr);
    }
  }, 1, 3);
}

// 4. 对象创建与 GC 压力
function benchObjectAllocation() {
  return runBenchmark('对象创建与GC (100万对象)', () => {
    const arr = [];
    for (let i = 0; i < 1_000_000; i++) {
      arr.push({ a: i, b: `str${i}`, c: [i, i + 1, i + 2] });
    }
    return arr.length;
  }, 0, 2);
}

// 5. 字符串操作
function benchStringOps() {
  return runBenchmark('字符串操作 (拼接+分割)', () => {
    let s = '';
    for (let i = 0; i < 500_000; i++) {
      s += 'hello world';
    }
    const parts = s.split(' ');
    return parts.length;
  }, 0, 2);
}

// 6. 正则表达式
function benchRegex() {
  const text = ' '.repeat(1000) + 'target_string_12345' + ' '.repeat(1000);
  return runBenchmark('正则匹配 (10万次)', () => {
    for (let i = 0; i < 100_000; i++) {
      text.match(/target_string_\d+/);
    }
  }, 1, 3);
}

// 7. 哈希计算 (crypto)
function benchCryptoHash() {
  const data = crypto.randomBytes(1024 * 1024); // 1MB
  return runBenchmark('SHA256 哈希 (1MB × 500次)', () => {
    for (let i = 0; i < 500; i++) {
      crypto.createHash('sha256').update(data).digest();
    }
  }, 0, 3);
}

// 8. 文件 I/O - 顺序写入
function benchFileWrite() {
  const tmpDir = os.tmpdir();
  const tmpFile = path.join(tmpDir, `bench_write_${Date.now()}.dat`);
  const data = Buffer.alloc(4 * 1024 * 1024, 'a'); // 4MB

  const result = runBenchmark('文件顺序写入 (4MB)', () => {
    const fd = fs.openSync(tmpFile, 'w');
    fs.writeSync(fd, data, 0, data.length, 0);
    fs.closeSync(fd);
  }, 0, 2);
  try { fs.unlinkSync(tmpFile); } catch {}
  return result;
}

// 9. 文件 I/O - 随机读取
function benchFileRead() {
  const tmpDir = os.tmpdir();
  const tmpFile = path.join(tmpDir, `bench_read_${Date.now()}.dat`);
  const size = 4 * 1024 * 1024; // 4MB
  const data = Buffer.alloc(size, 'b');
  fs.writeFileSync(tmpFile, data);

  const result = runBenchmark('文件随机读取 (4MB × 100次)', () => {
    for (let i = 0; i < 100; i++) {
      const offset = Math.floor(Math.random() * (size - 4096));
      const buf = Buffer.alloc(4096);
      const fd = fs.openSync(tmpFile, 'r');
      fs.readSync(fd, buf, 0, 4096, offset);
      fs.closeSync(fd);
    }
  }, 0, 2);

  try { fs.unlinkSync(tmpFile); } catch {}
  return result;
}

// 10. 并发性能 (Worker Threads 近似)
function benchEventLoop() {
  return new Promise((resolve) => {
    const start = performance.now();
    let count = 0;
    const total = 1_000_000;

    function tick() {
      let batch = 0;
      while (batch < 5000 && count < total) {
        count++;
        batch++;
      }
      if (count < total) {
        setImmediate(tick);
      } else {
        const elapsed = performance.now() - start;
        resolve({
          name: '事件循环吞吐量 (100万次)',
          avg: elapsed,
          min: elapsed,
          max: elapsed,
          unit: 'ms',
          ops: Math.round(total / (elapsed / 1000)),
          iterations: 1
        });
      }
    }
    tick();
  });
}

// 11. 内存分配带宽
function benchMemoryBandwidth() {
  return runBenchmark('内存分配带宽 (100MB)', () => {
    const chunks = [];
    for (let i = 0; i < 100; i++) {
      chunks.push(Buffer.alloc(1 * 1024 * 1024)); // 每次 1MB
    }
    return chunks.length;
  }, 0, 3);
}

// 12. 排序性能
function benchSort() {
  return runBenchmark('数组排序 (100万元素)', () => {
    const arr = Array.from({ length: 1_000_000 }, () => Math.random());
    arr.sort((a, b) => a - b);
    return arr[0];
  }, 0, 2);
}

// ============================================================
//  主流程
// ============================================================
async function main() {
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║       Node.js 跨平台性能基准测试                     ║');
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('');

  // 打印系统信息
  const sysInfo = collectSystemInfo();
  console.log('━━━ 系统信息 ━━━');
  console.log(`  运行环境  : ${sysInfo.environment}`);
  console.log(`  主机名    : ${sysInfo.hostname}`);
  console.log(`  平台      : ${sysInfo.platform} ${sysInfo.arch}`);
  console.log(`  OS        : ${sysInfo.osPrettyName || `${sysInfo.osType} ${sysInfo.osRelease}`}`);
  console.log(`  Node.js   : ${sysInfo.nodeVersion}`);
  console.log(`  CPU       : ${sysInfo.cpuModel}`);
  console.log(`  CPU 核心数: ${sysInfo.cpuCount} × ${sysInfo.cpuSpeed} MHz`);
  console.log(`  总内存    : ${formatBytes(sysInfo.totalMemory)}`);
  console.log(`  可用内存  : ${formatBytes(sysInfo.freeMemory)}`);
  console.log('');

  // 执行基准测试
  console.log('━━━ 基准测试 ━━━');
  console.log('  (运行中，请稍候...)');
  console.log('');

  const results = [];

  // CPU 测试
  results.push(benchIntegerMath());
  console.log(`  ✓ CPU 整数运算`);
  results.push(benchFloatMath());
  console.log(`  ✓ CPU 浮点运算`);
  results.push(benchSort());
  console.log(`  ✓ 数组排序`);

  // 数据处理
  results.push(benchJSON());
  console.log(`  ✓ JSON 序列化/反序列化`);
  results.push(benchRegex());
  console.log(`  ✓ 正则表达式匹配`);
  results.push(benchStringOps());
  console.log(`  ✓ 字符串操作`);

  // 内存与对象
  results.push(benchObjectAllocation());
  console.log(`  ✓ 对象创建与GC`);
  results.push(benchMemoryBandwidth());
  console.log(`  ✓ 内存分配带宽`);

  // Crypto
  results.push(benchCryptoHash());
  console.log(`  ✓ SHA256 哈希计算`);

  // 文件 I/O
  results.push(benchFileWrite());
  console.log(`  ✓ 文件写入`);
  results.push(benchFileRead());
  console.log(`  ✓ 文件随机读取`);

  // 事件循环
  const loopResult = await benchEventLoop();
  results.push(loopResult);
  console.log(`  ✓ 事件循环吞吐量`);

  console.log('');
  console.log('━━━ 测试结果 ━━━');
  console.log('');

  // 打印结果表格
  const maxNameLen = Math.max(...results.map(r => r.name.length));
  const header = `  ${'测试项目'.padEnd(maxNameLen + 2)}  ${'平均'.padStart(10)}  ${'最小'.padStart(10)}  ${'最大'.padStart(10)}  ${'吞吐量'.padStart(15)}`;
  const divider = `  ${'─'.repeat(maxNameLen + 2)}  ${'─'.repeat(10)}  ${'─'.repeat(10)}  ${'─'.repeat(10)}  ${'─'.repeat(15)}`;

  console.log(header);
  console.log(divider);

  for (const r of results) {
    const ops = r.ops ? `${(r.ops / 1000).toFixed(1)}K/s` : '';
    const line = `  ${r.name.padEnd(maxNameLen + 2)}  ${r.avg.toFixed(2).padStart(10)}  ${r.min.toFixed(2).padStart(10)}  ${r.max.toFixed(2).padStart(10)}  ${ops.padStart(15)}`;
    console.log(line);
  }

  console.log('');
  console.log('  * 所有时间单位: 毫秒 (ms)，越低越好');
  console.log('  * 吞吐量: ops/s，越高越好');
  console.log('');

  // 导出结果为 JSON（方便跨平台对比）
  const output = {
    timestamp: new Date().toISOString(),
    system: sysInfo,
    benchmarks: results
  };

  const outputFile = path.join(process.cwd(), `benchmark_${Date.now()}.json`);
  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2));
  console.log(`━━━ 结果已保存 ━━━`);
  console.log(`  ${outputFile}`);
  console.log('');
  console.log('提示: 在不同平台运行此脚本后，对比 JSON 文件中的 benchmarks 数组即可。');
}

module.exports = { main };

// 直接运行时执行
main().catch(console.error);
