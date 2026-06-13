import Database from 'better-sqlite3';

const db = new Database('waste_demo.db');

db.exec(`
DELETE FROM detection_events;
DELETE FROM sqlite_sequence WHERE name = 'detection_events';
`);

const devices = ['demo-device-1', 'hall-cam-1', 'sort-cam-1'];

function randomConfidence() {
  return Number((0.61 + Math.random() * 0.29).toFixed(4));
}

function weightedClass() {
  const r = Math.random();
  if (r < 0.26) return 'Plastic';
  if (r < 0.46) return 'Paper';
  if (r < 0.62) return 'Bio';
  if (r < 0.75) return 'Glass';
  if (r < 0.88) return 'Cardboard';
  return 'Metal';
}

function randomDateWithinLast30Days(dayOffset, index) {
  const d = new Date();
  d.setDate(d.getDate() - dayOffset);
  d.setHours(8 + ((index * 2 + dayOffset) % 10));
  d.setMinutes((index * 13) % 60);
  d.setSeconds((index * 17) % 60);
  d.setMilliseconds(0);

  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');

  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

const insert = db.prepare(`
  INSERT INTO detection_events (
    class_name,
    confidence,
    source,
    image_name,
    device_id,
    created_at
  ) VALUES (?, ?, ?, ?, ?, ?)
`);

const insertMany = db.transaction(() => {
  for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
    const entriesPerDay = [9, 7, 8, 6, 10, 5, 4][dayOffset % 7];

    for (let i = 1; i <= entriesPerDay; i++) {
      const source = i % 3 === 0 ? 'image' : 'live';
      const imageName =
        source === 'image'
          ? `demo_${String(dayOffset + 1).padStart(2, '0')}_${String(i).padStart(2, '0')}.jpg`
          : null;

      insert.run(
        weightedClass(),
        randomConfidence(),
        source,
        imageName,
        devices[dayOffset % devices.length],
        randomDateWithinLast30Days(dayOffset, i)
      );
    }
  }
});

insertMany();

const total = db.prepare(`SELECT COUNT(*) AS count FROM detection_events`).get();
console.log(`Demo-Daten eingefügt: ${total.count}`);

const byClass = db.prepare(`
  SELECT class_name, COUNT(*) AS total
  FROM detection_events
  GROUP BY class_name
  ORDER BY total DESC
`).all();

console.table(byClass);

db.close();