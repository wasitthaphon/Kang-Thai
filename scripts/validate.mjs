// ตรวจข้อมูลก่อนขึ้นเว็บ: node scripts/validate.mjs [--links]
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../data/', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const errors = [];
const check = (ok, message) => { if (!ok) errors.push(message); };

const STATUS = ['proposal', 'pilot', 'approval', 'active', 'results', 'ended'];
const EVIDENCE = ['measured', 'cited', 'hypothesis'];
const DATE = /^25\d\d(-\d\d(-\d\d)?)?$/;

const sources = read('sources.json');
const index = read('index.json');
const links = read('links.json');
const used = new Set();

function checkSources(list, where) {
  check(Array.isArray(list) && list.length > 0, `${where}: ไม่มีแหล่งอ้างอิง`);
  for (const key of list ?? []) {
    used.add(key);
    check(sources[key], `${where}: ไม่รู้จักแหล่ง "${key}"`);
  }
}

const files = readdirSync(new URL('topics/', root)).map((f) => f.replace('.json', ''));
check(files.length === index.topics.length && files.every((f) => index.topics.includes(f)), 'index.json ไม่ตรงกับไฟล์ใน topics/');

for (const id of index.topics) {
  const t = read(`topics/${id}.json`);
  check(t.id === id, `${id}: id ไม่ตรงกับชื่อไฟล์`);
  for (const field of ['name', 'category', 'summary', 'gap']) check(t[field], `${id}: ไม่มี ${field}`);
  check(t.headline?.value && t.headline?.caption, `${id}: ไม่มีตัวเลขหลัก`);
  check(['wide', 'mobile'].every((k) => t.position?.[k]?.length === 2), `${id}: ไม่มีตำแหน่งในแผนที่`);
  check(DATE.test(t.checked), `${id}: วันที่ตรวจไม่ถูกต้อง`);
  checkSources(t.sources, `${id} ตัวเลขหลัก`);
  if (t.trend) {
    checkSources(t.trend.sources, `${id} แนวโน้ม`);
    check(t.trend.points.length > 1 && t.trend.points.every(([, v]) => Number.isFinite(v)), `${id}: ข้อมูลแนวโน้มไม่ครบ`);
  }
  t.solutions.forEach((s, i) => {
    check(STATUS.includes(s.status), `${id} ทางแก้ ${i + 1}: สถานะ "${s.status}" ไม่ถูกต้อง`);
    checkSources(s.sources, `${id} ทางแก้ ${i + 1}`);
  });
  t.research.forEach((r, i) => checkSources(r.sources, `${id} งานวิจัย ${i + 1}`));
  t.timeline.forEach((e, i) => {
    check(DATE.test(e.date), `${id} เส้นเวลา ${i + 1}: วันที่ "${e.date}" ไม่ถูกต้อง`);
    // "2569-09" กับ "2569-09-08" เทียบกันเฉพาะส่วนที่มีทั้งคู่
    const prev = t.timeline[i - 1]?.date ?? '';
    const n = Math.min(prev.length, e.date.length);
    check(prev.slice(0, n) <= e.date.slice(0, n), `${id} เส้นเวลา ${i + 1}: ลำดับวันที่ไม่ถูกต้อง`);
    checkSources(e.sources, `${id} เส้นเวลา ${i + 1}`);
  });
}

for (const l of links) {
  const where = `เส้น ${l.from} → ${l.to}`;
  check(index.topics.includes(l.from) && index.topics.includes(l.to), `${where}: ไม่มีประเด็นนี้`);
  check(EVIDENCE.includes(l.evidence), `${where}: ระดับหลักฐานไม่ถูกต้อง`);
  check(l.text, `${where}: ไม่มีคำอธิบาย`);
  check(['wide', 'mobile'].every((k) => Number.isFinite(l.bend?.[k])), `${where}: ไม่มีค่าความโค้ง`);
  checkSources(l.sources, where);
}
for (const chain of index.chains) {
  chain.path.slice(1).forEach((to, i) => {
    check(links.some((l) => l.from === chain.path[i] && l.to === to), `ลูกโซ่ "${chain.name}": ไม่มีเส้น ${chain.path[i]} → ${to}`);
  });
}
const promises = read('promises.json');
const rights = read('rights.json');
promises.forEach((p, i) => {
  const where = `คำสัญญา ${i + 1} (${p.text})`;
  check(index.topics.includes(p.topic), `${where}: ไม่มีประเด็นนี้`);
  check(['done', 'partial', 'open'].includes(p.state), `${where}: สถานะไม่ถูกต้อง`);
  check(p.text && p.owner && p.finding, `${where}: ข้อมูลไม่ครบ`);
  check(p.due ? DATE.test(p.due) : p.dueText, `${where}: ไม่มีกำหนดเวลา`);
  check(DATE.test(p.checked), `${where}: วันที่ตรวจไม่ถูกต้อง`);
  checkSources(p.sources, where);
});
rights.forEach((r) => {
  const where = `สิทธิ "${r.name}"`;
  check(index.topics.includes(r.topic), `${where}: ไม่มีประเด็นนี้`);
  check(r.name && r.gain && r.who?.length && r.how?.length, `${where}: ข้อมูลไม่ครบ`);
  check(!r.deadline || (/^25\d\d-\d\d-\d\d$/.test(r.deadline) && r.deadlineText), `${where}: วันสุดท้ายไม่ถูกต้อง`);
  check(DATE.test(r.checked), `${where}: วันที่ตรวจไม่ถูกต้อง`);
  checkSources(r.sources, where);
});
for (const [key, s] of Object.entries(sources)) {
  check(/^https?:\/\//.test(s.url) && s.name && DATE.test(s.found), `แหล่ง ${key}: ข้อมูลไม่ครบ`);
  check(used.has(key), `แหล่ง ${key}: ไม่มีที่ใช้`);
}
for (const [key, a] of Object.entries(read('archive.json'))) {
  check(sources[key], `สำเนา ${key}: ไม่มีแหล่งนี้`);
  check(a.url?.startsWith('https://web.archive.org/web/') && DATE.test(a.date), `สำเนา ${key}: ข้อมูลไม่ครบ`);
}

if (process.argv.includes('--links')) {
  // เว็บไซต์หลายแห่งปฏิเสธโปรแกรมอัตโนมัติ จึงนับเฉพาะ 404 และ 410 ว่าลิงก์เสีย
  await Promise.all(Object.entries(sources).map(async ([key, s]) => {
    try {
      const { status } = await fetch(s.url, { signal: AbortSignal.timeout(20000) });
      check(status !== 404 && status !== 410, `แหล่ง ${key}: ลิงก์เสีย (${status})`);
    } catch (e) {
      console.warn(`แหล่ง ${key}: ตรวจลิงก์ไม่ได้ (${e.message})`);
    }
  }));
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`ผ่าน: ${index.topics.length} ประเด็น ${links.length} เส้น ${promises.length} คำสัญญา ${rights.length} สิทธิ ${Object.keys(sources).length} แหล่ง`);
