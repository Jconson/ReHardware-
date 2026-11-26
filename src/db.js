'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'rehardware.db');

function createDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      contact_info TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      item_type TEXT NOT NULL CHECK (item_type IN ('EQUIPAMENTO', 'COMPONENTE')),
      category TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      condition_state TEXT NOT NULL,
      availability_type TEXT NOT NULL,
      defect_description TEXT NOT NULL,
      estimated_weight_kg REAL NOT NULL CHECK (estimated_weight_kg > 0),
      weight_is_reference INTEGER NOT NULL DEFAULT 0 CHECK (weight_is_reference IN (0, 1)),
      image_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'DISPONIVEL'
        CHECK (status IN ('DISPONIVEL', 'EM_ANDAMENTO', 'AGUARDANDO_CONFIRMACAO', 'CONCLUIDO')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS interests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      interested_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDENTE'
        CHECK (status IN ('PENDENTE', 'ACEITO', 'RECUSADO')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (item_id, interested_user_id)
    );

    -- RN05: UNIQUE(item_id) garante que o mesmo equipamento/componente nunca seja contabilizado duas vezes
    CREATE TABLE IF NOT EXISTS outcomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL UNIQUE REFERENCES items(id) ON DELETE CASCADE,
      interest_id INTEGER NOT NULL REFERENCES interests(id) ON DELETE CASCADE,
      reported_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      outcome_type TEXT NOT NULL
        CHECK (outcome_type IN ('REPARADO', 'PECAS_REUTILIZADAS', 'SEM_RECUPERACAO')),
      reused_components_count INTEGER NOT NULL DEFAULT 0 CHECK (reused_components_count >= 0),
      notes TEXT NOT NULL,
      confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      confirmed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_items_status_category ON items(status, category);
    CREATE INDEX IF NOT EXISTS idx_items_owner ON items(owner_id);
    CREATE INDEX IF NOT EXISTS idx_interests_item ON interests(item_id);
    CREATE INDEX IF NOT EXISTS idx_interests_user ON interests(interested_user_id);
    CREATE INDEX IF NOT EXISTS idx_outcomes_confirmed ON outcomes(confirmed);
  `);

  return db;
}

module.exports = { createDatabase, DEFAULT_DB_PATH };
