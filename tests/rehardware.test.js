'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db');
const { createApp } = require('../src/app');

async function requestJson(baseUrl, path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const start = performance.now();
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const elapsedMs = performance.now() - start;
  const json = await res.json();
  return { status: res.status, data: json, elapsedMs };
}

describe('ReHardware MVP — Rastreabilidade de Requisitos (RF, RNF e RN)', () => {
  let db;
  let server;
  let baseUrl;

  let donorToken;
  let donorUser;
  let makerToken;
  let makerUser;
  let thirdToken;

  before(async () => {
    db = createDatabase(':memory:');
    const app = createApp(db);
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  it('RF01 + RNF03: permite cadastro, armazena senha com hash seguro scrypt e autentica login', async () => {
    const regDonor = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'João Doador',
        email: 'joao@teste.com',
        password: 'senhaSegura123',
        contactInfo: '(11) 99999-1111',
        location: 'Campinas - SP'
      }
    });
    assert.equal(regDonor.status, 201);
    assert.ok(regDonor.data.token);
    donorToken = regDonor.data.token;
    donorUser = regDonor.data.user;

    // Verifica no banco que a senha NUNCA é salva em texto plano (RNF03)
    const rawUser = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(donorUser.id);
    assert.notEqual(rawUser.password_hash, 'senhaSegura123');
    assert.ok(rawUser.password_hash.includes(':'));

    const regMaker = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Maria Técnica',
        email: 'maria@teste.com',
        password: 'senhaSegura123',
        contactInfo: '(11) 98888-2222',
        location: 'Campinas - SP'
      }
    });
    assert.equal(regMaker.status, 201);
    makerToken = regMaker.data.token;
    makerUser = regMaker.data.user;

    const regThird = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Pedro Terceiro',
        email: 'pedro@teste.com',
        password: 'senhaSegura123',
        contactInfo: '(11) 97777-3333'
      }
    });
    thirdToken = regThird.data.token;

    // Login válido e inválido
    const badLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'joao@teste.com', password: 'errada' }
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'joao@teste.com', password: 'senhaSegura123' }
    });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.data.user.email, 'joao@teste.com');
  });

  it('RNF04: bloqueia cadastro/modificação de anúncios para visitantes não autenticados', async () => {
    const res = await requestJson(baseUrl, '/api/items', {
      method: 'POST',
      body: {
        title: 'Notebook Sem Auth',
        itemType: 'EQUIPAMENTO',
        category: 'NOTEBOOK',
        conditionState: 'NAO_LIGA',
        availabilityType: 'REPARO',
        defectDescription: 'Não liga nada'
      }
    });
    assert.equal(res.status, 401);
  });

  it('RF02 + RF03 + RN01: cadastra anúncios, edita/exclui pelo dono e bloqueia terceiros (RN01)', async () => {
    // Cria item temporário para testar edição, RN01 e exclusão
    const created = await requestJson(baseUrl, '/api/items', {
      method: 'POST',
      token: donorToken,
      body: {
        title: 'Mouse Gamer com duplo clique',
        itemType: 'EQUIPAMENTO',
        category: 'PERIFERICO',
        conditionState: 'DEFEITO_PARCIAL',
        availabilityType: 'REPARO',
        defectDescription: 'Switch esquerdo falhando ocasionalmente'
      }
    });
    assert.equal(created.status, 201);
    const tempId = created.data.item.id;
    assert.equal(created.data.item.weightIsReference, true);

    // RN01: outro usuário NÃO pode editar nem excluir
    const forbiddenEdit = await requestJson(baseUrl, `/api/items/${tempId}`, {
      method: 'PUT',
      token: makerToken,
      body: {
        title: 'Tentativa Invasiva',
        itemType: 'EQUIPAMENTO',
        category: 'PERIFERICO',
        conditionState: 'DEFEITO_PARCIAL',
        availabilityType: 'REPARO',
        defectDescription: 'Alterado indevidamente'
      }
    });
    assert.equal(forbiddenEdit.status, 403);

    const forbiddenDelete = await requestJson(baseUrl, `/api/items/${tempId}`, {
      method: 'DELETE',
      token: makerToken
    });
    assert.equal(forbiddenDelete.status, 403);

    // Proprietário consegue editar e excluir (RF03)
    const ownerEdit = await requestJson(baseUrl, `/api/items/${tempId}`, {
      method: 'PUT',
      token: donorToken,
      body: {
        title: 'Mouse Logitech G203 (duplo clique)',
        itemType: 'EQUIPAMENTO',
        category: 'PERIFERICO',
        brand: 'Logitech',
        conditionState: 'DEFEITO_PARCIAL',
        availabilityType: 'REPARO',
        estimatedWeightKg: 0.12,
        defectDescription: 'Switch esquerdo precisa de troca'
      }
    });
    assert.equal(ownerEdit.status, 200);
    assert.equal(ownerEdit.data.item.title, 'Mouse Logitech G203 (duplo clique)');
    assert.equal(ownerEdit.data.item.weightIsReference, false);

    const ownerDel = await requestJson(baseUrl, `/api/items/${tempId}`, {
      method: 'DELETE',
      token: donorToken
    });
    assert.equal(ownerDel.status, 200);
  });

  it('RF04 + RF05 + RNF05: visitante lista e pesquisa anúncios por nome e categoria rapidamente (< 3s)', async () => {
    await requestJson(baseUrl, '/api/items', {
      method: 'POST',
      token: donorToken,
      body: {
        title: 'Notebook ThinkPad T440 sem carregar',
        itemType: 'EQUIPAMENTO',
        category: 'NOTEBOOK',
        brand: 'Lenovo',
        conditionState: 'NAO_LIGA',
        availabilityType: 'REPARO',
        estimatedWeightKg: 1.9,
        defectDescription: 'Entrada de fonte danificada, tela e SSD ok.'
      }
    });

    await requestJson(baseUrl, '/api/items', {
      method: 'POST',
      token: donorToken,
      body: {
        title: 'Lote Placa-mãe AM4 + Cooler p/ retirada de peças',
        itemType: 'COMPONENTE',
        category: 'PLACA_FONTE',
        conditionState: 'PARA_RETIRADA_PECAS',
        availabilityType: 'RETIRADA_PECAS',
        estimatedWeightKg: 1.1,
        defectDescription: 'Chipset em curto, mas reguladores VRM, soquete e cooler intactos.'
      }
    });

    const allRes = await requestJson(baseUrl, '/api/items');
    assert.equal(allRes.status, 200);
    assert.equal(allRes.data.items.length, 2);
    assert.ok(allRes.elapsedMs < 3000, `Tempo de resposta excedeu 3s: ${allRes.elapsedMs}ms`);

    const byName = await requestJson(baseUrl, '/api/items?search=ThinkPad');
    assert.equal(byName.data.items.length, 1);
    assert.equal(byName.data.items[0].category, 'NOTEBOOK');

    const byCategory = await requestJson(baseUrl, '/api/items?category=PLACA_FONTE');
    assert.equal(byCategory.data.items.length, 1);
  });

  it('RF06 + RF07 + RN02: impede interesse no próprio anúncio, gerencia aceite e libera contato', async () => {
    const listRes = await requestJson(baseUrl, '/api/items?search=ThinkPad');
    const notebookId = listRes.data.items[0].id;

    // RN02: Proprietário não pode demonstrar interesse no próprio anúncio
    const selfInterest = await requestJson(baseUrl, `/api/items/${notebookId}/interests`, {
      method: 'POST',
      token: donorToken,
      body: { message: 'Quero pegar meu próprio item' }
    });
    assert.equal(selfInterest.status, 403);

    // Maria manifesta interesse (RF06)
    const interestRes = await requestJson(baseUrl, `/api/items/${notebookId}/interests`, {
      method: 'POST',
      token: makerToken,
      body: { message: 'Sou técnica e vou reparar o conector de carga.' }
    });
    assert.equal(interestRes.status, 201);
    const interestId = interestRes.data.interest.id;

    // Antes do aceite, contato privado do doador não é exposto
    const beforeAccept = await requestJson(baseUrl, `/api/items/${notebookId}`, { token: makerToken });
    assert.equal(beforeAccept.data.item.ownerContact, undefined);

    // Proprietário aceita solicitação (RF07)
    const acceptRes = await requestJson(baseUrl, `/api/interests/${interestId}`, {
      method: 'PATCH',
      token: donorToken,
      body: { decision: 'ACEITO' }
    });
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.data.item.status, 'EM_ANDAMENTO');

    // Após o aceite, Maria visualiza o contato do doador
    const afterAccept = await requestJson(baseUrl, `/api/items/${notebookId}`, { token: makerToken });
    assert.equal(afterAccept.data.item.ownerContact.contactInfo, '(11) 99999-1111');
  });

  it('RF08 + RF09 + RF10 + RN03 + RN04 + RN05: fluxo de reparo/reúso, confirmação única e exatidão do Dashboard', async () => {
    const allItems = await requestJson(baseUrl, '/api/items?status=TODOS');
    const notebook = allItems.data.items.find((i) => i.category === 'NOTEBOOK');
    const board = allItems.data.items.find((i) => i.category === 'PLACA_FONTE');

    // 1. Maria registra reparo no Notebook (RF08), mas João ainda NÃO confirmou
    const regOutcome = await requestJson(baseUrl, `/api/items/${notebook.id}/outcome`, {
      method: 'POST',
      token: makerToken,
      body: {
        outcomeType: 'REPARADO',
        reusedComponentsCount: 1,
        notes: 'Conector DC substituído com sucesso.'
      }
    });
    assert.equal(regOutcome.status, 201);
    assert.equal(regOutcome.data.item.status, 'AGUARDANDO_CONFIRMACAO');

    // RN04: Antes da confirmação do proprietário, o Dashboard DEVE continuar zerado
    const dashBefore = await requestJson(baseUrl, '/api/dashboard');
    assert.equal(dashBefore.data.indicators.repairedEquipmentCount, 0);
    assert.equal(dashBefore.data.indicators.reclaimedMassKg, 0);

    // RF09: Maria (não proprietária) NÃO pode confirmar o próprio reparo
    const unauthorizedConfirm = await requestJson(
      baseUrl,
      `/api/items/${notebook.id}/outcome/confirm`,
      { method: 'POST', token: makerToken }
    );
    assert.equal(unauthorizedConfirm.status, 403);

    // RF09: João (proprietário) confirma a conclusão
    const ownerConfirm = await requestJson(
      baseUrl,
      `/api/items/${notebook.id}/outcome/confirm`,
      { method: 'POST', token: donorToken }
    );
    assert.equal(ownerConfirm.status, 200);
    assert.equal(ownerConfirm.data.item.status, 'CONCLUIDO');

    // RN05: Tentativa de confirmar novamente o mesmo item deve ser rejeitada (sem dupla contagem)
    const duplicateConfirm = await requestJson(
      baseUrl,
      `/api/items/${notebook.id}/outcome/confirm`,
      { method: 'POST', token: donorToken }
    );
    assert.equal(duplicateConfirm.status, 409);

    // RN03: Anúncio concluído NÃO pode receber novas solicitações de interesse
    const interestAfterConcluded = await requestJson(baseUrl, `/api/items/${notebook.id}/interests`, {
      method: 'POST',
      token: thirdToken,
      body: { message: 'Ainda está disponível?' }
    });
    assert.equal(interestAfterConcluded.status, 409);

    // 2. Agora realiza reaproveitamento de 3 peças na Placa-mãe
    const boardInt = await requestJson(baseUrl, `/api/items/${board.id}/interests`, {
      method: 'POST',
      token: makerToken,
      body: { message: 'Vou reaproveitar cooler, capacitores e MOSFETs.' }
    });
    await requestJson(baseUrl, `/api/interests/${boardInt.data.interest.id}`, {
      method: 'PATCH',
      token: donorToken,
      body: { decision: 'ACEITO' }
    });
    await requestJson(baseUrl, `/api/items/${board.id}/outcome`, {
      method: 'POST',
      token: makerToken,
      body: {
        outcomeType: 'PECAS_REUTILIZADAS',
        reusedComponentsCount: 3,
        notes: 'Cooler e 2 MOSFETs transplantados para outra placa funcional.'
      }
    });
    await requestJson(baseUrl, `/api/items/${board.id}/outcome/confirm`, {
      method: 'POST',
      token: donorToken
    });

    // RF10: Verifica exatidão matemática no Dashboard Ambiental
    const dashAfter = await requestJson(baseUrl, '/api/dashboard');
    assert.equal(dashAfter.data.indicators.repairedEquipmentCount, 1);
    assert.equal(dashAfter.data.indicators.reusedComponentsCount, 4); // 1 do notebook + 3 da placa
    assert.equal(dashAfter.data.indicators.reclaimedMassKg, 3); // 1.9 kg + 1.1 kg = 3.0 kg sem dupla contagem
    assert.equal(dashAfter.data.indicators.recoveryRatePercent, 100);
    assert.equal(dashAfter.data.indicators.unrecoveredCount, 0);
  });
});
