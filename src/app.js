'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const constants = require('./constants');
const { AppError } = require('./errors');
const { verifyToken } = require('./security');
const { createReHardwareService } = require('./service');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function parseBody(req, maxBytes = 2_500_000) {
  return new Promise((resolve, reject) => {
    if (req.method === 'GET' || req.method === 'DELETE' || req.method === 'HEAD') {
      return resolve({});
    }
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new AppError(413, 'PAYLOAD_TOO_LARGE', 'O envio excede o tamanho máximo permitido (2.5 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(raw));
      } catch {
        reject(new AppError(400, 'INVALID_JSON', 'Corpo da requisição JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function extractUser(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const decoded = verifyToken(token);
  return decoded ? { id: Number(decoded.sub), email: decoded.email, name: decoded.name } : null;
}

function requireAuth(user) {
  // RNF04: Exigir autenticação para cadastrar ou modificar anúncios e interações
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Autenticação obrigatória. Faça login para realizar esta ação.');
  }
  return user;
}

function serveStaticFile(reqPath, res) {
  const safeSuffix = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolvedPath = path.resolve(PUBLIC_DIR, safeSuffix);

  if (!resolvedPath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Acesso negado.' } });
    return;
  }

  if (!fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
    const indexFallback = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexFallback)) {
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
      fs.createReadStream(indexFallback).pipe(res);
      return;
    }
    sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Recurso não encontrado.' } });
    return;
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(resolvedPath).pipe(res);
}

function createApp(db) {
  const service = createReHardwareService(db);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method.toUpperCase();

      if (!pathname.startsWith('/api')) {
        serveStaticFile(pathname, res);
        return;
      }

      const user = extractUser(req);
      const body = await parseBody(req);

      // Metadados (DRY: frontend consome constantes direto da API)
      if (method === 'GET' && pathname === '/api/meta') {
        return sendJson(res, 200, constants);
      }

      // Dashboard Ambiental (RF10 — público para visitantes e usuários)
      if (method === 'GET' && pathname === '/api/dashboard') {
        return sendJson(res, 200, service.getDashboardStats());
      }

      // Autenticação e Perfil (RF01)
      if (method === 'POST' && pathname === '/api/auth/register') {
        return sendJson(res, 201, service.registerUser(body));
      }
      if (method === 'POST' && pathname === '/api/auth/login') {
        return sendJson(res, 200, service.loginUser(body));
      }
      if (method === 'GET' && pathname === '/api/auth/me') {
        const authUser = requireAuth(user);
        return sendJson(res, 200, { user: service.getUserById(authUser.id) });
      }
      if (method === 'PUT' && pathname === '/api/auth/me') {
        const authUser = requireAuth(user);
        return sendJson(res, 200, { user: service.updateUserProfile(authUser.id, body) });
      }

      // Área pessoal do usuário logado (meus anúncios + meus interesses)
      if (method === 'GET' && pathname === '/api/me/workspace') {
        const authUser = requireAuth(user);
        return sendJson(res, 200, service.getUserWorkspace(authUser.id));
      }

      // Catálogo e Criação de Anúncios (RF02, RF04, RF05)
      if (method === 'GET' && pathname === '/api/items') {
        const filters = Object.fromEntries(url.searchParams.entries());
        return sendJson(res, 200, { items: service.listItems(filters) });
      }
      if (method === 'POST' && pathname === '/api/items') {
        const authUser = requireAuth(user);
        return sendJson(res, 201, { item: service.createItem(authUser.id, body) });
      }

      // Rotas com ID de anúncio: /api/items/:id
      const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
      if (itemMatch) {
        const itemId = Number(itemMatch[1]);
        if (method === 'GET') {
          return sendJson(res, 200, { item: service.getItemDetail(itemId, user?.id || null) });
        }
        if (method === 'PUT') {
          const authUser = requireAuth(user);
          return sendJson(res, 200, { item: service.updateItem(authUser.id, itemId, body) });
        }
        if (method === 'DELETE') {
          const authUser = requireAuth(user);
          return sendJson(res, 200, service.deleteItem(authUser.id, itemId));
        }
      }

      // Manifestar interesse em um anúncio (RF06): POST /api/items/:id/interests
      const itemInterestMatch = pathname.match(/^\/api\/items\/(\d+)\/interests$/);
      if (itemInterestMatch && method === 'POST') {
        const authUser = requireAuth(user);
        const itemId = Number(itemInterestMatch[1]);
        return sendJson(res, 201, { interest: service.expressInterest(authUser.id, itemId, body) });
      }

      // Aceitar ou recusar interesse (RF07): PATCH /api/interests/:id
      const decideInterestMatch = pathname.match(/^\/api\/interests\/(\d+)$/);
      if (decideInterestMatch && (method === 'PATCH' || method === 'PUT')) {
        const authUser = requireAuth(user);
        const interestId = Number(decideInterestMatch[1]);
        return sendJson(res, 200, { item: service.decideInterest(authUser.id, interestId, body) });
      }

      // Registrar reparo / reaproveitamento (RF08): POST /api/items/:id/outcome
      const outcomeMatch = pathname.match(/^\/api\/items\/(\d+)\/outcome$/);
      if (outcomeMatch && method === 'POST') {
        const authUser = requireAuth(user);
        const itemId = Number(outcomeMatch[1]);
        return sendJson(res, 201, { item: service.registerOutcome(authUser.id, itemId, body) });
      }

      // Confirmar conclusão pelo proprietário (RF09): POST /api/items/:id/outcome/confirm
      const confirmOutcomeMatch = pathname.match(/^\/api\/items\/(\d+)\/outcome\/confirm$/);
      if (confirmOutcomeMatch && method === 'POST') {
        const authUser = requireAuth(user);
        const itemId = Number(confirmOutcomeMatch[1]);
        return sendJson(res, 200, { item: service.confirmOutcome(authUser.id, itemId) });
      }

      // Solicitar correção antes da confirmação: POST /api/items/:id/outcome/contest
      const contestOutcomeMatch = pathname.match(/^\/api\/items\/(\d+)\/outcome\/contest$/);
      if (contestOutcomeMatch && method === 'POST') {
        const authUser = requireAuth(user);
        const itemId = Number(contestOutcomeMatch[1]);
        return sendJson(res, 200, { item: service.contestOutcome(authUser.id, itemId) });
      }

      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Endpoint da API não encontrado.' } });
    } catch (err) {
      if (err instanceof AppError) {
        sendJson(res, err.statusCode, { error: { code: err.code, message: err.message } });
        return;
      }
      console.error('[ReHardware API Error]', err);
      sendJson(res, 500, {
        error: { code: 'INTERNAL_ERROR', message: 'Erro interno inesperado no servidor.' }
      });
    }
  });

  return { server, service };
}

module.exports = { createApp };
