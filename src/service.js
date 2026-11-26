'use strict';

const {
  CATEGORIES,
  CATEGORY_MAP,
  ITEM_TYPES,
  CONDITIONS,
  AVAILABILITIES,
  ITEM_STATUSES,
  OUTCOME_TYPES
} = require('./constants');
const { AppError } = require('./errors');
const { hashPassword, verifyPassword, signToken } = require('./security');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignora se já revertido
    }
    throw err;
  }
}

function createReHardwareService(db) {
  // Helper DRY para validação de cadastro/edição de anúncios (RF02, RF03)
  function validateItemInput(payload) {
    const title = cleanText(payload?.title, 120);
    const itemType = cleanText(payload?.itemType, 30);
    const category = cleanText(payload?.category, 40);
    const brand = cleanText(payload?.brand, 60);
    const model = cleanText(payload?.model, 80);
    const conditionState = cleanText(payload?.conditionState, 40);
    const availabilityType = cleanText(payload?.availabilityType, 40);
    const defectDescription = cleanText(payload?.defectDescription, 1500);
    const imageUrl = cleanText(payload?.imageUrl, 2_000_000);

    if (title.length < 3) {
      throw new AppError(400, 'INVALID_TITLE', 'O nome do equipamento/componente deve ter pelo menos 3 caracteres.');
    }
    if (!ITEM_TYPES[itemType]) {
      throw new AppError(400, 'INVALID_ITEM_TYPE', 'Tipo de anúncio inválido (selecione Equipamento ou Componente).');
    }
    if (!CATEGORY_MAP[category]) {
      throw new AppError(400, 'INVALID_CATEGORY', 'Categoria inválida.');
    }
    if (!CONDITIONS[conditionState]) {
      throw new AppError(400, 'INVALID_CONDITION', 'Estado de conservação inválido.');
    }
    if (!AVAILABILITIES[availabilityType]) {
      throw new AppError(400, 'INVALID_AVAILABILITY', 'Tipo de disponibilidade gratuita inválido.');
    }
    if (defectDescription.length < 5) {
      throw new AppError(
        400,
        'INVALID_DESCRIPTION',
        'Descreva o defeito ou condição com pelo menos 5 caracteres.'
      );
    }
    if (imageUrl && !/^https?:\/\/|^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(imageUrl)) {
      throw new AppError(
        400,
        'INVALID_IMAGE',
        'A imagem deve ser uma URL válida (http/https) ou arquivo de imagem (PNG, JPG, WEBP).'
      );
    }

    let estimatedWeightKg;
    let weightIsReference = 0;

    if (
      payload?.estimatedWeightKg !== undefined &&
      payload?.estimatedWeightKg !== null &&
      String(payload.estimatedWeightKg).trim() !== ''
    ) {
      const parsed = Number(payload.estimatedWeightKg);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 250) {
        throw new AppError(400, 'INVALID_WEIGHT', 'A massa estimada deve ser um número entre 0.01 kg e 250 kg.');
      }
      estimatedWeightKg = Math.round(parsed * 100) / 100;
    } else {
      estimatedWeightKg = CATEGORY_MAP[category].referenceWeightKg;
      weightIsReference = 1;
    }

    return {
      title,
      itemType,
      category,
      brand,
      model,
      conditionState,
      availabilityType,
      defectDescription,
      estimatedWeightKg,
      weightIsReference,
      imageUrl
    };
  }

  function mapPublicUser(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      contactInfo: row.contact_info,
      location: row.location,
      createdAt: row.created_at
    };
  }

  function mapItemSummary(row) {
    return {
      id: row.id,
      ownerId: row.owner_id,
      ownerName: row.owner_name,
      ownerLocation: row.owner_location,
      title: row.title,
      itemType: row.item_type,
      itemTypeLabel: ITEM_TYPES[row.item_type],
      category: row.category,
      categoryLabel: CATEGORY_MAP[row.category]?.label || row.category,
      brand: row.brand,
      model: row.model,
      conditionState: row.condition_state,
      conditionLabel: CONDITIONS[row.condition_state] || row.condition_state,
      availabilityType: row.availability_type,
      availabilityLabel: AVAILABILITIES[row.availability_type] || row.availability_type,
      defectDescription: row.defect_description,
      estimatedWeightKg: row.estimated_weight_kg,
      weightIsReference: Boolean(row.weight_is_reference),
      imageUrl: row.image_url,
      status: row.status,
      statusLabel: ITEM_STATUSES[row.status] || row.status,
      interestCount: Number(row.interest_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  // ==================== RF01: USUÁRIOS E AUTENTICAÇÃO ====================

  function registerUser(payload) {
    const name = cleanText(payload?.name, 100);
    const email = cleanText(payload?.email, 120).toLowerCase();
    const password = typeof payload?.password === 'string' ? payload.password : '';
    const contactInfo = cleanText(payload?.contactInfo, 140);
    const location = cleanText(payload?.location, 100);

    if (name.length < 2) {
      throw new AppError(400, 'INVALID_NAME', 'Informe seu nome (mínimo de 2 caracteres).');
    }
    if (!EMAIL_REGEX.test(email)) {
      throw new AppError(400, 'INVALID_EMAIL', 'Informe um endereço de e-mail válido.');
    }
    if (password.length < 6) {
      throw new AppError(400, 'WEAK_PASSWORD', 'A senha deve ter no mínimo 6 caracteres.');
    }
    if (contactInfo.length < 5) {
      throw new AppError(
        400,
        'INVALID_CONTACT',
        'Informe um meio de contato (WhatsApp, telefone ou e-mail) para combinar retiradas gratuitas.'
      );
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'Já existe uma conta cadastrada com este e-mail.');
    }

    const passwordHash = hashPassword(password);
    const info = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, contact_info, location)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(name, email, passwordHash, contactInfo, location);

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    const user = mapPublicUser(userRow);
    return { user, token: signToken(user) };
  }

  function loginUser(payload) {
    const email = cleanText(payload?.email, 120).toLowerCase();
    const password = typeof payload?.password === 'string' ? payload.password : '';

    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    }

    const user = mapPublicUser(userRow);
    return { user, token: signToken(user) };
  }

  function getUserById(userId) {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!row) throw new AppError(404, 'USER_NOT_FOUND', 'Usuário não encontrado.');
    return mapPublicUser(row);
  }

  function updateUserProfile(userId, payload) {
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!current) throw new AppError(404, 'USER_NOT_FOUND', 'Usuário não encontrado.');

    const name = payload?.name !== undefined ? cleanText(payload.name, 100) : current.name;
    const contactInfo =
      payload?.contactInfo !== undefined ? cleanText(payload.contactInfo, 140) : current.contact_info;
    const location = payload?.location !== undefined ? cleanText(payload.location, 100) : current.location;

    if (name.length < 2) {
      throw new AppError(400, 'INVALID_NAME', 'O nome deve ter no mínimo 2 caracteres.');
    }
    if (contactInfo.length < 5) {
      throw new AppError(400, 'INVALID_CONTACT', 'Informe um contato válido.');
    }

    db.prepare('UPDATE users SET name = ?, contact_info = ?, location = ? WHERE id = ?').run(
      name,
      contactInfo,
      location,
      userId
    );
    return getUserById(userId);
  }

  // ==================== RF02, RF03, RF04, RF05: ANÚNCIOS ====================

  function createItem(ownerId, payload) {
    const data = validateItemInput(payload);
    const info = db
      .prepare(
        `INSERT INTO items (
          owner_id, title, item_type, category, brand, model,
          condition_state, availability_type, defect_description,
          estimated_weight_kg, weight_is_reference, image_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ownerId,
        data.title,
        data.itemType,
        data.category,
        data.brand,
        data.model,
        data.conditionState,
        data.availabilityType,
        data.defectDescription,
        data.estimatedWeightKg,
        data.weightIsReference,
        data.imageUrl
      );

    return getItemDetail(Number(info.lastInsertRowid), ownerId);
  }

  function updateItem(userId, itemId, payload) {
    const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!existing) {
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    }
    // RN01: Apenas o proprietário pode editar seus anúncios
    if (existing.owner_id !== userId) {
      throw new AppError(403, 'FORBIDDEN_NOT_OWNER', 'Apenas o proprietário pode editar este anúncio.');
    }
    if (existing.status === 'CONCLUIDO') {
      throw new AppError(
        409,
        'ITEM_ALREADY_CONCLUDED',
        'Anúncios já concluídos e contabilizados não podem ser alterados.'
      );
    }

    const data = validateItemInput(payload);
    db.prepare(
      `UPDATE items SET
        title = ?, item_type = ?, category = ?, brand = ?, model = ?,
        condition_state = ?, availability_type = ?, defect_description = ?,
        estimated_weight_kg = ?, weight_is_reference = ?, image_url = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.title,
      data.itemType,
      data.category,
      data.brand,
      data.model,
      data.conditionState,
      data.availabilityType,
      data.defectDescription,
      data.estimatedWeightKg,
      data.weightIsReference,
      data.imageUrl,
      itemId
    );

    return getItemDetail(itemId, userId);
  }

  function deleteItem(userId, itemId) {
    const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!existing) {
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    }
    // RN01: Apenas o proprietário pode excluir seus anúncios
    if (existing.owner_id !== userId) {
      throw new AppError(403, 'FORBIDDEN_NOT_OWNER', 'Apenas o proprietário pode excluir este anúncio.');
    }
    if (existing.status === 'CONCLUIDO') {
      throw new AppError(
        409,
        'ITEM_ALREADY_CONCLUDED',
        'Anúncios concluídos integram o histórico ambiental auditável e não podem ser excluídos.'
      );
    }

    db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
    return { deleted: true, id: Number(itemId) };
  }

  function listItems(filters = {}) {
    const conditions = [];
    const params = [];

    const status = cleanText(filters.status, 30);
    if (!status || status === 'DISPONIVEL') {
      conditions.push("i.status = 'DISPONIVEL'");
    } else if (status !== 'TODOS' && ITEM_STATUSES[status]) {
      conditions.push('i.status = ?');
      params.push(status);
    }

    const category = cleanText(filters.category, 40);
    if (category && CATEGORY_MAP[category]) {
      conditions.push('i.category = ?');
      params.push(category);
    }

    const availabilityType = cleanText(filters.availabilityType, 40);
    if (availabilityType && AVAILABILITIES[availabilityType]) {
      conditions.push('i.availability_type = ?');
      params.push(availabilityType);
    }

    const conditionState = cleanText(filters.conditionState, 40);
    if (conditionState && CONDITIONS[conditionState]) {
      conditions.push('i.condition_state = ?');
      params.push(conditionState);
    }

    const itemType = cleanText(filters.itemType, 30);
    if (itemType && ITEM_TYPES[itemType]) {
      conditions.push('i.item_type = ?');
      params.push(itemType);
    }

    if (filters.ownerId) {
      conditions.push('i.owner_id = ?');
      params.push(Number(filters.ownerId));
    }

    const search = cleanText(filters.search, 100);
    if (search) {
      const matchingCategories = CATEGORIES.filter((c) =>
        c.label.toLowerCase().includes(search.toLowerCase())
      ).map((c) => c.id);

      const likeTerm = `%${search}%`;
      if (matchingCategories.length > 0) {
        const placeholders = matchingCategories.map(() => '?').join(', ');
        conditions.push(
          `(i.title LIKE ? OR i.defect_description LIKE ? OR i.brand LIKE ? OR i.model LIKE ? OR i.category IN (${placeholders}))`
        );
        params.push(likeTerm, likeTerm, likeTerm, likeTerm, ...matchingCategories);
      } else {
        conditions.push(
          '(i.title LIKE ? OR i.defect_description LIKE ? OR i.brand LIKE ? OR i.model LIKE ? OR i.category LIKE ?)'
        );
        params.push(likeTerm, likeTerm, likeTerm, likeTerm, likeTerm);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT
          i.*,
          u.name AS owner_name,
          u.location AS owner_location,
          (SELECT COUNT(*) FROM interests ir WHERE ir.item_id = i.id) AS interest_count
         FROM items i
         JOIN users u ON u.id = i.owner_id
         ${whereClause}
         ORDER BY i.id DESC`
      )
      .all(...params);

    return rows.map(mapItemSummary);
  }

  function getItemDetail(itemId, viewerUserId = null) {
    const row = db
      .prepare(
        `SELECT
          i.*,
          u.name AS owner_name,
          u.location AS owner_location,
          u.contact_info AS owner_contact_info,
          u.email AS owner_email,
          (SELECT COUNT(*) FROM interests ir WHERE ir.item_id = i.id) AS interest_count
         FROM items i
         JOIN users u ON u.id = i.owner_id
         WHERE i.id = ?`
      )
      .get(itemId);

    if (!row) {
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    }

    const detail = mapItemSummary(row);
    const isOwner = viewerUserId !== null && Number(viewerUserId) === row.owner_id;

    // Busca resultado (outcome), se houver
    const outcomeRow = db
      .prepare(
        `SELECT o.*, u.name AS reporter_name
         FROM outcomes o
         JOIN users u ON u.id = o.reported_by_user_id
         WHERE o.item_id = ?`
      )
      .get(itemId);

    detail.outcome = outcomeRow
      ? {
          id: outcomeRow.id,
          itemId: outcomeRow.item_id,
          interestId: outcomeRow.interest_id,
          reportedByUserId: outcomeRow.reported_by_user_id,
          reporterName: outcomeRow.reporter_name,
          outcomeType: outcomeRow.outcome_type,
          outcomeLabel: OUTCOME_TYPES[outcomeRow.outcome_type],
          reusedComponentsCount: outcomeRow.reused_components_count,
          notes: outcomeRow.notes,
          confirmed: Boolean(outcomeRow.confirmed),
          createdAt: outcomeRow.created_at,
          confirmedAt: outcomeRow.confirmed_at
        }
      : null;

    if (isOwner) {
      detail.ownerContact = {
        contactInfo: row.owner_contact_info,
        email: row.owner_email
      };
      const interestRows = db
        .prepare(
          `SELECT ir.*, u.name AS user_name, u.email AS user_email, u.contact_info AS user_contact, u.location AS user_location
           FROM interests ir
           JOIN users u ON u.id = ir.interested_user_id
           WHERE ir.item_id = ?
           ORDER BY ir.id DESC`
        )
        .all(itemId);

      detail.interests = interestRows.map((ir) => ({
        id: ir.id,
        itemId: ir.item_id,
        interestedUserId: ir.interested_user_id,
        userName: ir.user_name,
        userLocation: ir.user_location,
        userContact: ir.user_contact,
        userEmail: ir.user_email,
        message: ir.message,
        status: ir.status,
        createdAt: ir.created_at
      }));
    } else if (viewerUserId) {
      const myInterest = db
        .prepare('SELECT * FROM interests WHERE item_id = ? AND interested_user_id = ?')
        .get(itemId, viewerUserId);

      detail.myInterest = myInterest
        ? {
            id: myInterest.id,
            status: myInterest.status,
            message: myInterest.message,
            createdAt: myInterest.created_at
          }
        : null;

      // Libera contato básico do proprietário apenas se a solicitação deste usuário foi aceita
      if (myInterest && myInterest.status === 'ACEITO') {
        detail.ownerContact = {
          contactInfo: row.owner_contact_info,
          email: row.owner_email
        };
      }
    }

    return detail;
  }

  // ==================== RF06, RF07: MANIFESTAÇÃO E GESTÃO DE INTERESSE ====================

  function expressInterest(userId, itemId, payload) {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!item) {
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    }

    // RN02: Um usuário não pode demonstrar interesse no próprio anúncio
    if (item.owner_id === userId) {
      throw new AppError(
        403,
        'CANNOT_INTEREST_OWN_ITEM',
        'Você não pode manifestar interesse no seu próprio anúncio.'
      );
    }

    // RN03: Um anúncio concluído não pode receber novas solicitações
    if (item.status === 'CONCLUIDO') {
      throw new AppError(
        409,
        'ITEM_CONCLUDED',
        'Este anúncio já foi concluído e não pode receber novas solicitações.'
      );
    }

    if (item.status !== 'DISPONIVEL') {
      throw new AppError(
        409,
        'ITEM_NOT_AVAILABLE',
        'Este anúncio já está em andamento com outro interessado no momento.'
      );
    }

    const message = cleanText(payload?.message, 600);
    if (message.length < 5) {
      throw new AppError(
        400,
        'INVALID_MESSAGE',
        'Explique brevemente como pretende reparar ou reaproveitar o item (mínimo de 5 caracteres).'
      );
    }

    const existing = db
      .prepare('SELECT * FROM interests WHERE item_id = ? AND interested_user_id = ?')
      .get(itemId, userId);

    if (existing) {
      throw new AppError(409, 'ALREADY_INTERESTED', 'Você já registrou interesse neste anúncio.');
    }

    const info = db
      .prepare('INSERT INTO interests (item_id, interested_user_id, message) VALUES (?, ?, ?)')
      .run(itemId, userId, message);

    return {
      id: Number(info.lastInsertRowid),
      itemId: Number(itemId),
      interestedUserId: userId,
      message,
      status: 'PENDENTE'
    };
  }

  function decideInterest(ownerId, interestId, payload) {
    const decision = cleanText(payload?.decision, 20);
    if (!['ACEITO', 'RECUSADO'].includes(decision)) {
      throw new AppError(400, 'INVALID_DECISION', 'A decisão deve ser ACEITO ou RECUSADO.');
    }

    const interest = db.prepare('SELECT * FROM interests WHERE id = ?').get(interestId);
    if (!interest) {
      throw new AppError(404, 'INTEREST_NOT_FOUND', 'Solicitação de interesse não encontrada.');
    }

    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(interest.item_id);
    if (item.owner_id !== ownerId) {
      throw new AppError(
        403,
        'FORBIDDEN_NOT_OWNER',
        'Apenas o proprietário do anúncio pode aceitar ou recusar solicitações.'
      );
    }
    if (item.status === 'CONCLUIDO') {
      throw new AppError(409, 'ITEM_CONCLUDED', 'O anúncio já foi concluído.');
    }

    return runInTransaction(db, () => {
      if (decision === 'ACEITO') {
        // Garante que apenas um interessado fique ACEITO ativo por vez
        db.prepare(
          "UPDATE interests SET status = 'RECUSADO' WHERE item_id = ? AND id != ? AND status = 'ACEITO'"
        ).run(item.id, interestId);
        db.prepare('DELETE FROM outcomes WHERE item_id = ? AND confirmed = 0').run(item.id);
        db.prepare("UPDATE interests SET status = 'ACEITO' WHERE id = ?").run(interestId);
        db.prepare("UPDATE items SET status = 'EM_ANDAMENTO', updated_at = datetime('now') WHERE id = ?").run(
          item.id
        );
      } else {
        const wasAccepted = interest.status === 'ACEITO';
        db.prepare("UPDATE interests SET status = 'RECUSADO' WHERE id = ?").run(interestId);
        if (wasAccepted) {
          db.prepare('DELETE FROM outcomes WHERE item_id = ? AND confirmed = 0').run(item.id);
          db.prepare("UPDATE items SET status = 'DISPONIVEL', updated_at = datetime('now') WHERE id = ?").run(
            item.id
          );
        }
      }

      return getItemDetail(item.id, ownerId);
    });
  }

  // ==================== RF08, RF09: REGISTRO E CONFIRMAÇÃO DE RESULTADOS ====================

  function registerOutcome(userId, itemId, payload) {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!item) {
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    }
    if (item.status === 'CONCLUIDO') {
      throw new AppError(
        409,
        'OUTCOME_ALREADY_CONFIRMED',
        'Este anúncio já possui conclusão confirmada e contabilizada.'
      );
    }

    const acceptedInterest = db
      .prepare("SELECT * FROM interests WHERE item_id = ? AND status = 'ACEITO'")
      .get(itemId);

    if (!acceptedInterest) {
      throw new AppError(
        409,
        'NO_ACCEPTED_INTEREST',
        'É necessário que haja uma solicitação de interesse aceita antes de registrar o resultado.'
      );
    }

    const isAcceptedRecipient = acceptedInterest.interested_user_id === userId;
    const isOwner = item.owner_id === userId;
    if (!isAcceptedRecipient && !isOwner) {
      throw new AppError(
        403,
        'FORBIDDEN_OUTCOME_REPORTER',
        'Apenas o interessado aceito ou o proprietário do item podem registrar o resultado.'
      );
    }

    const existingOutcome = db.prepare('SELECT * FROM outcomes WHERE item_id = ?').get(itemId);
    if (existingOutcome && existingOutcome.confirmed === 1) {
      // RN05: O mesmo reparo ou componente não pode ser contabilizado mais de uma vez
      throw new AppError(
        409,
        'OUTCOME_ALREADY_CONFIRMED',
        'Este item já teve o resultado confirmado anteriormente.'
      );
    }

    const outcomeType = cleanText(payload?.outcomeType, 30);
    if (!OUTCOME_TYPES[outcomeType]) {
      throw new AppError(400, 'INVALID_OUTCOME_TYPE', 'Tipo de resultado inválido.');
    }

    let reusedComponentsCount = 0;
    if (outcomeType === 'PECAS_REUTILIZADAS') {
      const parsed = Number(payload?.reusedComponentsCount);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
        throw new AppError(
          400,
          'INVALID_COMPONENTS_COUNT',
          'Informe a quantidade de componentes reutilizados (mínimo 1).'
        );
      }
      reusedComponentsCount = parsed;
    } else if (outcomeType === 'REPARADO') {
      const parsed =
        payload?.reusedComponentsCount !== undefined && payload?.reusedComponentsCount !== ''
          ? Number(payload.reusedComponentsCount)
          : 0;
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 500) {
        throw new AppError(400, 'INVALID_COMPONENTS_COUNT', 'Quantidade de componentes inválida.');
      }
      reusedComponentsCount = parsed;
    }

    const notes = cleanText(payload?.notes, 1000);
    if (notes.length < 5) {
      throw new AppError(
        400,
        'INVALID_OUTCOME_NOTES',
        'Descreva o reparo realizado, as peças aproveitadas ou o motivo da não recuperação (mínimo 5 caracteres).'
      );
    }

    return runInTransaction(db, () => {
      if (existingOutcome) {
        db.prepare(
          `UPDATE outcomes SET
            reported_by_user_id = ?, outcome_type = ?, reused_components_count = ?, notes = ?, created_at = datetime('now')
           WHERE item_id = ? AND confirmed = 0`
        ).run(userId, outcomeType, reusedComponentsCount, notes, itemId);
      } else {
        db.prepare(
          `INSERT INTO outcomes (
            item_id, interest_id, reported_by_user_id, outcome_type, reused_components_count, notes, confirmed
          ) VALUES (?, ?, ?, ?, ?, ?, 0)`
        ).run(itemId, acceptedInterest.id, userId, outcomeType, reusedComponentsCount, notes);
      }

      db.prepare(
        "UPDATE items SET status = 'AGUARDANDO_CONFIRMACAO', updated_at = datetime('now') WHERE id = ?"
      ).run(itemId);

      return getItemDetail(itemId, userId);
    });
  }

  function confirmOutcome(ownerId, itemId) {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!item) {
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    }
    // RF09: Apenas o proprietário confirma a conclusão
    if (item.owner_id !== ownerId) {
      throw new AppError(
        403,
        'FORBIDDEN_NOT_OWNER',
        'Apenas o proprietário do anúncio pode confirmar a conclusão do reparo ou reaproveitamento.'
      );
    }

    const outcome = db.prepare('SELECT * FROM outcomes WHERE item_id = ?').get(itemId);
    if (!outcome) {
      throw new AppError(404, 'OUTCOME_NOT_FOUND', 'Nenhum registro de reparo/reaproveitamento encontrado.');
    }
    // RN05: Evita dupla confirmação/contabilização
    if (outcome.confirmed === 1) {
      throw new AppError(
        409,
        'OUTCOME_ALREADY_CONFIRMED',
        'A conclusão deste item já foi confirmada e contabilizada.'
      );
    }

    return runInTransaction(db, () => {
      db.prepare("UPDATE outcomes SET confirmed = 1, confirmed_at = datetime('now') WHERE id = ?").run(
        outcome.id
      );
      db.prepare("UPDATE items SET status = 'CONCLUIDO', updated_at = datetime('now') WHERE id = ?").run(
        itemId
      );
      db.prepare(
        "UPDATE interests SET status = 'RECUSADO' WHERE item_id = ? AND status = 'PENDENTE'"
      ).run(itemId);

      return getItemDetail(itemId, ownerId);
    });
  }

  function contestOutcome(ownerId, itemId) {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Anúncio não encontrado.');
    if (item.owner_id !== ownerId) {
      throw new AppError(403, 'FORBIDDEN_NOT_OWNER', 'Apenas o proprietário pode solicitar revisão do registro.');
    }
    const outcome = db.prepare('SELECT * FROM outcomes WHERE item_id = ?').get(itemId);
    if (!outcome) {
      throw new AppError(404, 'OUTCOME_NOT_FOUND', 'Nenhum registro pendente encontrado.');
    }
    if (outcome.confirmed === 1) {
      throw new AppError(409, 'OUTCOME_ALREADY_CONFIRMED', 'Resultados já confirmados não podem ser desfeitos.');
    }

    return runInTransaction(db, () => {
      db.prepare('DELETE FROM outcomes WHERE id = ?').run(outcome.id);
      db.prepare("UPDATE items SET status = 'EM_ANDAMENTO', updated_at = datetime('now') WHERE id = ?").run(
        itemId
      );
      return getItemDetail(itemId, ownerId);
    });
  }

  // ==================== PAINEL DO USUÁRIO LOGADO ====================

  function getUserWorkspace(userId) {
    const myItems = listItems({ ownerId: userId, status: 'TODOS' }).map((item) =>
      getItemDetail(item.id, userId)
    );

    const interestRows = db
      .prepare(
        `SELECT
          ir.id AS interest_id,
          ir.status AS interest_status,
          ir.message AS interest_message,
          ir.created_at AS interest_created_at,
          i.*,
          u.name AS owner_name,
          u.location AS owner_location,
          u.contact_info AS owner_contact_info,
          u.email AS owner_email
         FROM interests ir
         JOIN items i ON i.id = ir.item_id
         JOIN users u ON u.id = i.owner_id
         WHERE ir.interested_user_id = ?
         ORDER BY ir.id DESC`
      )
      .all(userId);

    const myInterests = interestRows.map((row) => {
      const outcome = db.prepare('SELECT * FROM outcomes WHERE item_id = ?').get(row.id);
      return {
        interestId: row.interest_id,
        interestStatus: row.interest_status,
        interestMessage: row.interest_message,
        interestCreatedAt: row.interest_created_at,
        item: mapItemSummary(row),
        ownerContact:
          row.interest_status === 'ACEITO'
            ? { contactInfo: row.owner_contact_info, email: row.owner_email }
            : null,
        outcome: outcome
          ? {
              outcomeType: outcome.outcome_type,
              outcomeLabel: OUTCOME_TYPES[outcome.outcome_type],
              reusedComponentsCount: outcome.reused_components_count,
              notes: outcome.notes,
              confirmed: Boolean(outcome.confirmed)
            }
          : null
      };
    });

    return { myItems, myInterests };
  }

  // ==================== RF10, RN04, RN05: DASHBOARD AMBIENTAL ====================

  function getDashboardStats() {
    // RN04: Apenas reparos e reaproveitamentos confirmados (o.confirmed = 1) são contabilizados
    // RN05: outcomes.item_id é UNIQUE, impedindo dupla contagem de itens ou massa
    const summary = db
      .prepare(
        `SELECT
          COUNT(*) AS total_confirmed_cases,
          COALESCE(SUM(CASE WHEN o.outcome_type = 'REPARADO' THEN 1 ELSE 0 END), 0) AS repaired_equipment_count,
          COALESCE(SUM(CASE WHEN o.outcome_type = 'PECAS_REUTILIZADAS' THEN 1 ELSE 0 END), 0) AS reused_cases_count,
          COALESCE(SUM(CASE WHEN o.outcome_type IN ('REPARADO', 'PECAS_REUTILIZADAS') THEN o.reused_components_count ELSE 0 END), 0) AS reused_components_count,
          COALESCE(SUM(CASE WHEN o.outcome_type IN ('REPARADO', 'PECAS_REUTILIZADAS') THEN i.estimated_weight_kg ELSE 0 END), 0) AS reclaimed_mass_kg,
          COALESCE(SUM(CASE WHEN o.outcome_type = 'SEM_RECUPERACAO' THEN 1 ELSE 0 END), 0) AS unrecovered_count
         FROM outcomes o
         JOIN items i ON i.id = o.item_id
         WHERE o.confirmed = 1`
      )
      .get();

    const totalConfirmed = Number(summary.total_confirmed_cases || 0);
    const repairedCount = Number(summary.repaired_equipment_count || 0);
    const reusedCasesCount = Number(summary.reused_cases_count || 0);
    const reusedComponentsCount = Number(summary.reused_components_count || 0);
    const reclaimedMassKg = Math.round(Number(summary.reclaimed_mass_kg || 0) * 100) / 100;
    const unrecoveredCount = Number(summary.unrecovered_count || 0);

    const successfulCases = repairedCount + reusedCasesCount;
    const recoveryRatePercent =
      totalConfirmed > 0 ? Math.round((successfulCases / totalConfirmed) * 1000) / 10 : 0;

    const catalogCounts = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status = 'DISPONIVEL' THEN 1 ELSE 0 END), 0) AS available_count,
          COALESCE(SUM(CASE WHEN status IN ('EM_ANDAMENTO', 'AGUARDANDO_CONFIRMACAO') THEN 1 ELSE 0 END), 0) AS in_progress_count
         FROM items`
      )
      .get();

    const byCategoryRows = db
      .prepare(
        `SELECT
          i.category,
          COUNT(*) AS confirmed_count,
          COALESCE(SUM(CASE WHEN o.outcome_type = 'REPARADO' THEN 1 ELSE 0 END), 0) AS repaired_count,
          COALESCE(SUM(CASE WHEN o.outcome_type IN ('REPARADO', 'PECAS_REUTILIZADAS') THEN o.reused_components_count ELSE 0 END), 0) AS components_count,
          COALESCE(SUM(CASE WHEN o.outcome_type IN ('REPARADO', 'PECAS_REUTILIZADAS') THEN i.estimated_weight_kg ELSE 0 END), 0) AS mass_kg
         FROM outcomes o
         JOIN items i ON i.id = o.item_id
         WHERE o.confirmed = 1 AND o.outcome_type IN ('REPARADO', 'PECAS_REUTILIZADAS')
         GROUP BY i.category
         ORDER BY mass_kg DESC`
      )
      .all();

    const byCategory = byCategoryRows.map((r) => ({
      category: r.category,
      categoryLabel: CATEGORY_MAP[r.category]?.label || r.category,
      confirmedCount: Number(r.confirmed_count),
      repairedCount: Number(r.repaired_count),
      componentsCount: Number(r.components_count),
      massKg: Math.round(Number(r.mass_kg) * 100) / 100
    }));

    const recentRows = db
      .prepare(
        `SELECT
          o.id,
          o.outcome_type,
          o.reused_components_count,
          o.notes,
          o.confirmed_at,
          i.id AS item_id,
          i.title AS item_title,
          i.category AS item_category,
          i.estimated_weight_kg,
          i.weight_is_reference,
          owner.name AS donor_name,
          recipient.name AS recipient_name
         FROM outcomes o
         JOIN items i ON i.id = o.item_id
         JOIN users owner ON owner.id = i.owner_id
         JOIN interests ir ON ir.id = o.interest_id
         JOIN users recipient ON recipient.id = ir.interested_user_id
         WHERE o.confirmed = 1
         ORDER BY o.confirmed_at DESC, o.id DESC
         LIMIT 10`
      )
      .all();

    const recentConfirmed = recentRows.map((r) => ({
      id: r.id,
      itemId: r.item_id,
      itemTitle: r.item_title,
      categoryLabel: CATEGORY_MAP[r.item_category]?.label || r.item_category,
      outcomeType: r.outcome_type,
      outcomeLabel: OUTCOME_TYPES[r.outcome_type],
      reusedComponentsCount: r.reused_components_count,
      estimatedWeightKg: r.estimated_weight_kg,
      weightIsReference: Boolean(r.weight_is_reference),
      donorName: r.donor_name,
      recipientName: r.recipient_name,
      notes: r.notes,
      confirmedAt: r.confirmed_at
    }));

    return {
      indicators: {
        repairedEquipmentCount: repairedCount,
        reusedComponentsCount,
        reclaimedMassKg,
        recoveryRatePercent,
        unrecoveredCount,
        totalConfirmedCases: totalConfirmed
      },
      catalogOverview: {
        availableCount: Number(catalogCounts.available_count || 0),
        inProgressCount: Number(catalogCounts.in_progress_count || 0)
      },
      byCategory,
      recentConfirmed,
      methodologyNote:
        'Indicadores calculados exclusivamente a partir de reparos e reaproveitamentos confirmados pelos doadores, sem dupla contagem. As massas utilizam valores informados pelos usuários ou médias de referência por categoria (estimativas).'
    };
  }

  return {
    registerUser,
    loginUser,
    getUserById,
    updateUserProfile,
    createItem,
    updateItem,
    deleteItem,
    listItems,
    getItemDetail,
    expressInterest,
    decideInterest,
    registerOutcome,
    confirmOutcome,
    contestOutcome,
    getUserWorkspace,
    getDashboardStats
  };
}

module.exports = { createReHardwareService };
