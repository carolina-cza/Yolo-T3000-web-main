import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

const db = new sqlite3.Database('./waste_demo.db');

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS detection_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_name TEXT NOT NULL,
      confidence REAL NOT NULL,
      source TEXT,
      image_name TEXT,
      device_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
});

function formatDateLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, message: 'Backend läuft.' });
});

app.post('/api/detections', (req, res) => {
  const { detections, source = 'image', imageName = null, deviceId = 'demo-device-1' } = req.body;

  if (!Array.isArray(detections) || detections.length === 0) {
    return res.status(400).json({
      saved: false,
      message: 'Keine Detections empfangen.',
    });
  }

  const stmt = db.prepare(`
    INSERT INTO detection_events (class_name, confidence, source, image_name, device_id)
    VALUES (?, ?, ?, ?, ?)
  `);

  let insertedCount = 0;

  for (const det of detections) {
    const className = det.className ?? 'unknown';
    const confidence = Number((det.score ?? 0).toFixed(4));

    stmt.run(
      className,
      confidence,
      source,
      imageName,
      deviceId,
      function (err) {
        if (!err) {
          insertedCount += 1;
        }
      }
    );
  }

  stmt.finalize((err) => {
    if (err) {
      return res.status(500).json({
        saved: false,
        message: `Fehler beim Speichern: ${err.message}`,
      });
    }

    res.json({
      saved: true,
      count: insertedCount,
    });
  });
});

app.get('/api/statistics', (req, res) => {
  const days = Number(req.query.days ?? 7);

  const today = new Date();
  const from = new Date();
  from.setDate(today.getDate() - (days - 1));

  const dateFrom = formatDateLocal(from);
  const dateTo = formatDateLocal(today);

  const dailySql = `
    SELECT DATE(created_at) AS day, COUNT(*) AS total
    FROM detection_events
    WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
    GROUP BY DATE(created_at)
    ORDER BY day DESC
  `;

  const classSql = `
    SELECT class_name, COUNT(*) AS total
    FROM detection_events
    WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
    GROUP BY class_name
    ORDER BY total DESC, class_name ASC
  `;

  db.all(dailySql, [dateFrom, dateTo], (dailyErr, dailyRows) => {
    if (dailyErr) {
      return res.status(500).json({
        message: `Fehler bei Tagesstatistik: ${dailyErr.message}`,
      });
    }

    db.all(classSql, [dateFrom, dateTo], (classErr, classRows) => {
      if (classErr) {
        return res.status(500).json({
          message: `Fehler bei Klassenstatistik: ${classErr.message}`,
        });
      }

      res.json({
        daily: dailyRows ?? [],
        classes: classRows ?? [],
        dateFrom,
        dateTo,
      });
    });
  });
});

app.listen(PORT, () => {
  console.log(`Backend läuft auf http://localhost:${PORT}`);
}); 