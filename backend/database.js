import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError } from './ai-common.js';
import { initialKnowledge, extractIndicators } from './knowledge.js';

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version > 2) throw new Error('La base de datos pertenece a una versión posterior de NeXus.');
    if (version < 1) db.exec(`
      BEGIN;
      CREATE TABLE reports (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL CHECK(type IN ('mensaje','enlace','otro')),
        medium TEXT NOT NULL CHECK(medium IN ('correo','sms','mensajeria','redes','otro')),
        description TEXT NOT NULL CHECK(length(description) BETWEEN 10 AND 500),
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_revision','cerrado')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX reports_recent ON reports(created_at DESC, id DESC);
      CREATE INDEX reports_status ON reports(status, created_at DESC);
      CREATE TABLE analyses (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK(type IN ('mensaje','enlace')),
        risk TEXT NOT NULL CHECK(risk IN ('sin_senales','medio','alto')),
        score INTEGER NOT NULL CHECK(score >= 0),
        signals_json TEXT NOT NULL,
        method TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX analyses_recent ON analyses(created_at DESC, id DESC);
      PRAGMA user_version=1;
      COMMIT;
    `);
    if (version < 2) {
      db.exec(`BEGIN;
        ALTER TABLE reports ADD COLUMN evidence_digest TEXT NOT NULL DEFAULT '';
        ALTER TABLE reports ADD COLUMN reported_content TEXT NOT NULL DEFAULT '';
        ALTER TABLE reports ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pendiente' CHECK(review_status IN ('pendiente','aprobado','rechazado'));
        ALTER TABLE analyses ADD COLUMN knowledge_json TEXT NOT NULL DEFAULT '{}';
        CREATE TABLE knowledge (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK(kind IN ('url','message','pattern')),
          signature TEXT NOT NULL,
          label TEXT NOT NULL,
          weight INTEGER NOT NULL CHECK(weight BETWEEN 1 AND 3),
          seed INTEGER NOT NULL DEFAULT 0 CHECK(seed IN (0,1)),
          active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)),
          created_at TEXT NOT NULL,
          manual_disabled INTEGER NOT NULL DEFAULT 0 CHECK(manual_disabled IN (0,1)),
          UNIQUE(kind,signature)
        ) STRICT;
        CREATE INDEX knowledge_lookup ON knowledge(kind,signature,active);
        CREATE TABLE report_indicators (
          report_id TEXT NOT NULL REFERENCES reports(id),
          indicator_id TEXT NOT NULL REFERENCES knowledge(id),
          PRIMARY KEY(report_id,indicator_id)
        ) STRICT;
        CREATE INDEX report_indicators_lookup ON report_indicators(indicator_id);
      `);
      try {
        for (const item of initialKnowledge) db.prepare('INSERT INTO knowledge (id,kind,signature,label,weight,seed,active,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(), item.kind, item.signature, item.label, item.weight, 1, 1, new Date().toISOString());
        for (const report of db.prepare('SELECT id,type,description FROM reports').all()) {
          for (const item of extractIndicators(report.type, report.description, { descriptionOnly: true })) {
            db.prepare('INSERT OR IGNORE INTO knowledge (id,kind,signature,label,weight,seed,active,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(), item.kind, item.signature, item.label, item.weight, 0, 0, new Date().toISOString());
            const indicator = db.prepare('SELECT id FROM knowledge WHERE kind=? AND signature=?').get(item.kind, item.signature);
            db.prepare('INSERT OR IGNORE INTO report_indicators VALUES (?,?)').run(report.id, indicator.id);
          }
        }
        db.exec('PRAGMA user_version=2; COMMIT;');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
  } catch (error) { db.close(); throw error; }
  return {
    close: () => db.close(),
    createReport(report) {
      const existing = db.prepare('SELECT * FROM reports WHERE request_id=?').get(report.requestId);
      if (existing) {
        if (existing.type !== report.type || existing.medium !== report.medium || existing.description !== report.description || existing.evidence_digest !== (report.evidenceDigest || '')) throw new AppError(409, 'REPORT_CONFLICT', 'Ese envío ya existe con otros datos. Inicia un nuevo reporte.');
        return { id: existing.id, status: existing.status, reviewStatus: existing.review_status, createdAt: existing.created_at };
      }
      const id = randomUUID();
      const date = new Date().toISOString();
      db.exec('BEGIN');
      try {
        db.prepare('INSERT INTO reports (id,request_id,type,medium,description,created_at,updated_at,evidence_digest,reported_content) VALUES (?,?,?,?,?,?,?,?,?)').run(id, report.requestId, report.type, report.medium, report.description, date, date, report.evidenceDigest || '', report.content || '');
        for (const item of report.indicators || []) {
          db.prepare('INSERT OR IGNORE INTO knowledge (id,kind,signature,label,weight,seed,active,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(), item.kind, item.signature, item.label, item.weight, 0, 0, date);
          const indicator = db.prepare('SELECT id FROM knowledge WHERE kind=? AND signature=?').get(item.kind, item.signature);
          db.prepare('INSERT OR IGNORE INTO report_indicators VALUES (?,?)').run(id, indicator.id);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return { id, status: 'pendiente', reviewStatus: 'pendiente', createdAt: date };
    },
    saveAnalysis(result) {
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare('INSERT INTO analyses (id,type,risk,score,signals_json,method,created_at,knowledge_json) VALUES (?,?,?,?,?,?,?,?)').run(id, result.type, result.risk, result.score, JSON.stringify(result.signals), result.method, createdAt, JSON.stringify(result.knowledge || {}));
      return { ...result, id, createdAt };
    },
    listReports({ limit, offset, status }) {
      const where = status ? ' WHERE status=?' : '';
      const args = status ? [status] : [];
      return {
        total: db.prepare('SELECT count(*) AS total FROM reports' + where).get(...args).total,
        items: db.prepare('SELECT id,type,medium,description,status,reported_content AS content,review_status AS reviewStatus,created_at AS createdAt,updated_at AS updatedAt FROM reports' + where + ' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?').all(...args, limit, offset).map(report => ({ ...report, indicators: db.prepare('SELECT k.id,k.kind,k.label,k.active FROM knowledge k JOIN report_indicators r ON r.indicator_id=k.id WHERE r.report_id=?').all(report.id) })),
      };
    },
    updateReport(id, status) {
      const changed = db.prepare('UPDATE reports SET status=?,updated_at=? WHERE id=?').run(status, new Date().toISOString(), id);
      if (!changed.changes) throw new AppError(404, 'REPORT_NOT_FOUND', 'No se encontró el reporte.');
      return { id, status };
    },
    reviewReport(id, decision) {
      const report = db.prepare('SELECT id FROM reports WHERE id=?').get(id);
      if (!report) throw new AppError(404, 'REPORT_NOT_FOUND', 'No se encontró el reporte.');
      const indicators = db.prepare('SELECT indicator_id FROM report_indicators WHERE report_id=?').all(id);
      if (decision === 'aprobado' && !indicators.length) throw new AppError(400, 'NO_INDICATORS', 'El reporte no contiene señales que se puedan incorporar.');
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE reports SET review_status=?,updated_at=? WHERE id=?').run(decision, new Date().toISOString(), id);
        for (const { indicator_id } of indicators) {
          const approved = db.prepare("SELECT count(*) AS total FROM report_indicators ri JOIN reports r ON r.id=ri.report_id WHERE ri.indicator_id=? AND r.review_status='aprobado'").get(indicator_id).total;
          db.prepare('UPDATE knowledge SET active=CASE WHEN manual_disabled=1 THEN 0 ELSE ? END WHERE id=? AND seed=0').run(approved > 0 ? 1 : 0, indicator_id);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return { id, reviewStatus: decision, signals: indicators.length };
    },
    findIndicators(items) {
      return items.flatMap(item => db.prepare('SELECT id,kind,label,weight,seed FROM knowledge WHERE kind=? AND signature=? AND active=1').all(item.kind, item.signature));
    },
    activePatterns() { return db.prepare("SELECT id,kind,signature,label,weight,seed FROM knowledge WHERE kind='pattern' AND active=1").all(); },
    listKnowledge({ limit, offset }) {
      return {
        total: db.prepare('SELECT count(*) AS total FROM knowledge').get().total,
        items: db.prepare('SELECT id,kind,label,seed,active,created_at AS createdAt FROM knowledge ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?').all(limit, offset),
      };
    },
    setIndicatorActive(id, active) {
      const changed = db.prepare('UPDATE knowledge SET active=?,manual_disabled=? WHERE id=?').run(active ? 1 : 0, active ? 0 : 1, id);
      if (!changed.changes) throw new AppError(404, 'INDICATOR_NOT_FOUND', 'No se encontró la señal.');
      return { id, active };
    },
    listAnalyses({ limit, offset }) {
      return {
        total: db.prepare('SELECT count(*) AS total FROM analyses').get().total,
        items: db.prepare('SELECT id,type,risk,score,signals_json,knowledge_json,method,created_at AS createdAt FROM analyses ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?').all(limit, offset).map(({ signals_json, knowledge_json, ...row }) => ({ ...row, signals: JSON.parse(signals_json), knowledge: JSON.parse(knowledge_json) })),
      };
    },
    stats() {
      return {
        reports: db.prepare('SELECT count(*) AS total,coalesce(sum(status=\'pendiente\'),0) AS pending,coalesce(sum(status=\'en_revision\'),0) AS reviewing,coalesce(sum(status=\'cerrado\'),0) AS closed FROM reports').get(),
        analyses: db.prepare('SELECT count(*) AS total,coalesce(sum(risk=\'alto\'),0) AS highRisk FROM analyses').get(),
        knowledge: db.prepare('SELECT count(*) AS total,coalesce(sum(active=1),0) AS active FROM knowledge').get(),
      };
    },
  };
}
