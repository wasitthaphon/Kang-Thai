// เก็บลิงก์สำเนาของแหล่งอ้างอิงใน Internet Archive: node scripts/archive.mjs [--find] [--minutes=75]
// --find หาเฉพาะสำเนาที่มีอยู่แล้ว ไม่ขอเก็บใหม่
import { readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../data/${name}.json`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(at(name), 'utf8'));
const sources = read('sources');
const archive = read('archive');
const minutes = Number(process.argv.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 75);
const deadline = Date.now() + minutes * 60000;
const wait = (seconds) => new Promise((done) => { setTimeout(done, seconds * 1000); });

// Internet Archive ปฏิเสธการเชื่อมต่อเมื่อขอถี่เกินไป จึงทำทีละรายการและพักก่อนลองใหม่
async function get(url, seconds) {
  for (let turn = 1; ; turn += 1) {
    let problem;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(seconds * 1000) });
      if (![429, 502, 503, 504].includes(res.status)) return res;
      problem = res.status;
    } catch (e) {
      problem = e.cause?.code ?? e.name;
    }
    if (turn === 3) throw new Error(`Internet Archive ไม่ตอบ (${problem})`);
    await wait(60 * turn);
  }
}

function entry(stamp, url) {
  const date = `${Number(stamp.slice(0, 4)) + 543}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`;
  return { url: `https://web.archive.org/web/${stamp}/${url}`, date };
}

async function find({ url, live, found }) {
  const now = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const res = await get(`https://archive.org/wayback/available?${new URLSearchParams({ url, timestamp: now })}`, 30);
  const copy = (await res.json()).archived_snapshots?.closest;
  if (!copy?.available || copy.status !== '200') return null;
  const old = entry(copy.timestamp, url);
  // หน้าที่เนื้อหาเปลี่ยนเรื่อย ๆ ใช้ได้เฉพาะสำเนาที่ไม่เก่ากว่าวันที่เราอ่าน
  return live && old.date < found ? null : old;
}

async function save({ url }) {
  const res = await get(`https://web.archive.org/save/${url}`, 120);
  const stamp = res.url.match(/\/web\/(\d{14})/)?.[1];
  if (!res.ok || !stamp) throw new Error(`เก็บไม่ได้ (${res.status})`);
  return entry(stamp, url);
}

async function run(name, action, pause) {
  let done = 0;
  let missesInRow = 0;
  // สลับลำดับเพื่อไม่ให้แหล่งที่เก็บยากขวางแหล่งอื่นทุกครั้ง
  const left = Object.keys(sources).filter((key) => !archive[key]).sort(() => Math.random() - 0.5);
  for (const key of left) {
    if (Date.now() > deadline || missesInRow === 8) {
      console.warn(`${name}: หยุดก่อนครบ รันใหม่เพื่อทำต่อ`);
      break;
    }
    try {
      const copy = await action(sources[key]);
      missesInRow = 0;
      if (copy) {
        archive[key] = copy;
        done += 1;
        writeFileSync(at('archive'), `${JSON.stringify(archive, [...Object.keys(sources), 'url', 'date'], 1)}\n`);
      }
    } catch (e) {
      missesInRow += 1;
      console.warn(`${name} ${key}: ${e.message}`);
    }
    await wait(pause);
  }
  console.log(`${name}: ได้เพิ่ม ${done} รวม ${Object.keys(archive).length} จาก ${Object.keys(sources).length} แหล่ง`);
}

for (const key of Object.keys(archive)) if (!sources[key]) delete archive[key];
await run('หาสำเนาเดิม', find, 3);
if (!process.argv.includes('--find')) await run('ขอเก็บใหม่', save, 15);
