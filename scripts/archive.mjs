// เก็บลิงก์สำเนาของแหล่งอ้างอิงใน Internet Archive: node scripts/archive.mjs [--find] [--limit=จำนวน]
// --find หาเฉพาะสำเนาที่มีอยู่แล้ว ไม่ขอเก็บใหม่
import { readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../data/${name}.json`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(at(name), 'utf8'));
const sources = read('sources');
const archive = read('archive');
const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.slice(8) ?? Infinity);
const wait = (seconds) => new Promise((done) => { setTimeout(done, seconds * 1000); });

// Internet Archive จำกัดจำนวนคำขอต่อนาที จึงเว้นช่วงแล้วลองใหม่เมื่อถูกปฏิเสธชั่วคราว
async function get(url, seconds) {
  for (let turn = 1; ; turn += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(seconds * 1000) });
    if (![429, 503].includes(res.status) || turn === 3) return res;
    await wait(30 * turn);
  }
}

function entry(stamp, url) {
  const date = `${Number(stamp.slice(0, 4)) + 543}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`;
  return { url: `https://web.archive.org/web/${stamp}/${url}`, date };
}

async function find(url) {
  const query = new URLSearchParams({ url, output: 'json', filter: 'statuscode:200', fl: 'timestamp', limit: '-1' });
  const res = await get(`https://web.archive.org/cdx/search/cdx?${query}`, 40);
  if (!res.ok) throw new Error(`ค้นหาไม่ได้ (${res.status})`);
  const rows = JSON.parse(await res.text() || '[]');
  return rows[1] && entry(rows[1][0], url);
}

async function save(url) {
  const res = await get(`https://web.archive.org/save/${url}`, 120);
  const stamp = res.url.match(/\/web\/(\d{14})/)?.[1];
  if (!res.ok || !stamp) throw new Error(`เก็บไม่ได้ (${res.status})`);
  return entry(stamp, url);
}

for (const key of Object.keys(archive)) if (!sources[key]) delete archive[key];
const queue = Object.entries(sources).filter(([key]) => !archive[key]).slice(0, limit);
const total = queue.length;
let failed = 0;

async function worker() {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const [key, { url }] = job;
    try {
      const copy = await find(url) ?? (process.argv.includes('--find') ? null : await save(url));
      if (!copy) throw new Error('ยังไม่มีสำเนา');
      archive[key] = copy;
    } catch (e) {
      failed += 1;
      console.warn(`${key}: ${e.message}`);
    }
    await wait(4);
    writeFileSync(at('archive'), `${JSON.stringify(archive, Object.keys(sources).concat('url', 'date'), 1)}\n`);
  }
}

await Promise.all([worker(), worker()]);
console.log(`เก็บลิงก์สำเนาเพิ่ม ${total - failed} จาก ${total} แหล่ง รวม ${Object.keys(archive).length}`);
