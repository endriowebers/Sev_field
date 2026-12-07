import * as SQLite from 'expo-sqlite';

export const db = SQLite.openDatabaseSync('sevfield.db');

export const initDatabase = () => {
  try {
    db.execSync('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

    // Verificação de compatibilidade de schema para migração segura
    try {
      const tableInfo = db.getAllSync<{ name: string }>("PRAGMA table_info(plots)");
      const hasGridRow = tableInfo.some((col) => col.name === 'grid_row');
      if (!hasGridRow && tableInfo.length > 0) {
        db.execSync(`
          DROP TABLE IF EXISTS captures;
          DROP TABLE IF EXISTS plots;
          DROP TABLE IF EXISTS stratifications;
          DROP TABLE IF EXISTS treatments;
          DROP TABLE IF EXISTS experiments;
        `);
      }
    } catch {
      // Ignora erro se tabelas ainda não existirem
    }

    db.execSync(`
      -- Tabela de Experimentos
      CREATE TABLE IF NOT EXISTS experiments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        evaluator TEXT NOT NULL,
        crop TEXT,
        target TEXT,
        design TEXT NOT NULL, -- 'DBC' ou 'DIC'
        grid_rows INTEGER NOT NULL DEFAULT 4,
        grid_cols INTEGER NOT NULL DEFAULT 5,
        shutter_mode TEXT DEFAULT 'auto', -- 'auto' ou 'manual'
        date TEXT NOT NULL,
        status TEXT DEFAULT 'ongoing'
      );

      -- Dicionário de Tratamentos
      CREATE TABLE IF NOT EXISTS treatments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        experiment_id INTEGER NOT NULL,
        treatment_number INTEGER NOT NULL,
        description TEXT,
        FOREIGN KEY (experiment_id) REFERENCES experiments (id) ON DELETE CASCADE
      );

      -- Configuração de Estratificação da Amostragem Multi-Nível
      CREATE TABLE IF NOT EXISTS stratifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        experiment_id INTEGER NOT NULL,
        level_name TEXT NOT NULL,          -- ex: "Terço da Planta"
        levels_json TEXT NOT NULL,         -- JSON array: ["Baixeiro", "Médio", "Superior"]
        sublevel_name TEXT NOT NULL,       -- ex: "Folha"
        samples_per_level INTEGER NOT NULL DEFAULT 3,
        include_leaf_surface INTEGER DEFAULT 0,
        hierarchy_json TEXT,               -- Hierarquia arbitrária completa de N níveis em JSON
        FOREIGN KEY (experiment_id) REFERENCES experiments (id) ON DELETE CASCADE
      );

      -- Matriz de Parcelas (Plots)
      CREATE TABLE IF NOT EXISTS plots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        experiment_id INTEGER NOT NULL,
        block_number INTEGER NOT NULL,
        treatment_number INTEGER NOT NULL,
        treatment_name TEXT,
        grid_row INTEGER NOT NULL,
        grid_col INTEGER NOT NULL,
        position INTEGER NOT NULL,
        status TEXT DEFAULT 'empty', -- 'empty', 'partial', 'completed'
        FOREIGN KEY (experiment_id) REFERENCES experiments (id) ON DELETE CASCADE
      );

      -- Capturas e Registros de Campo
      CREATE TABLE IF NOT EXISTS captures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plot_id INTEGER NOT NULL,
        file_path TEXT,
        timestamp TEXT NOT NULL,
        level_value TEXT,             -- ex: "Baixeiro"
        sublevel_value TEXT,          -- ex: "Folha 1"
        leaf_surface TEXT,            -- "Adaxial" ou "Abaxial" ou null
        strata_path TEXT,             -- Caminho hierárquico ex: "Planta 1 › Baixeiro › Folha 1 › Adaxial"
        strata_json TEXT,             -- Objeto JSON { "Planta": "Planta 1", "Terço": "Baixeiro", ... }
        severity_value REAL,          -- Porcentagem de severidade (0.0 a 100.0)
        evaluation_type TEXT DEFAULT 'visual', -- 'visual' (digitação numérica) ou 'photo' (câmera ArUco)
        is_defoliated INTEGER DEFAULT 0, -- 1 se for registro de desfolha/ausência de amostra
        metadata TEXT,                -- JSON com dados dos sensores ou observações
        FOREIGN KEY (plot_id) REFERENCES plots (id) ON DELETE CASCADE
      );
    `);

    // Migrações incrementais seguras para bases já existentes
    try {
      const expCols = db.getAllSync<{ name: string }>("PRAGMA table_info(experiments)");
      if (!expCols.some((col) => col.name === 'created_at')) {
        db.execSync('ALTER TABLE experiments ADD COLUMN created_at TEXT;');
      }
    } catch {}

    try {
      const stratCols = db.getAllSync<{ name: string }>("PRAGMA table_info(stratifications)");
      if (!stratCols.some((col) => col.name === 'hierarchy_json')) {
        db.execSync('ALTER TABLE stratifications ADD COLUMN hierarchy_json TEXT;');
      }
    } catch {}

    try {
      const capCols = db.getAllSync<{ name: string }>("PRAGMA table_info(captures)");
      if (!capCols.some((col) => col.name === 'strata_path')) {
        db.execSync('ALTER TABLE captures ADD COLUMN strata_path TEXT;');
      }
      if (!capCols.some((col) => col.name === 'strata_json')) {
        db.execSync('ALTER TABLE captures ADD COLUMN strata_json TEXT;');
      }
      if (!capCols.some((col) => col.name === 'severity_value')) {
        db.execSync('ALTER TABLE captures ADD COLUMN severity_value REAL;');
      }
      if (!capCols.some((col) => col.name === 'evaluation_type')) {
        db.execSync("ALTER TABLE captures ADD COLUMN evaluation_type TEXT DEFAULT 'visual';");
      }
    } catch {}

    console.log('Database initialized successfully with updated schema');
  } catch (error) {
    console.error('Error initializing database:', error);
  }
};
