'use strict';

const { createDatabase } = require('./db');
const { createApp } = require('./app');
const { ensureSeedData } = require('./seed');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const db = createDatabase();

// Popula dados iniciais de demonstração automaticamente caso o banco esteja vazio
if (process.env.AUTO_SEED !== 'false') {
  ensureSeedData(db);
}

const { server } = createApp(db);

server.listen(PORT, HOST, () => {
  console.log(`\n====================================================`);
  console.log(`  ReHardware MVP rodando em http://localhost:${PORT}`);
  console.log(`====================================================\n`);
});
