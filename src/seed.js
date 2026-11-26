'use strict';

const { createDatabase } = require('./db');
const { createReHardwareService } = require('./service');

function ensureSeedData(db) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existing.count > 0) return false;

  const service = createReHardwareService(db);

  // 1. Usuários de demonstração (senha padrão: 123456)
  const { user: ana } = service.registerUser({
    name: 'Ana Paula Souza',
    email: 'ana@rehardware.org',
    password: '123456',
    contactInfo: 'WhatsApp (11) 98765-1001',
    location: 'São Paulo - Vila Mariana'
  });

  const { user: carlos } = service.registerUser({
    name: 'Carlos Eduardo Lima',
    email: 'carlos@rehardware.org',
    password: '123456',
    contactInfo: 'WhatsApp (11) 99123-2002',
    location: 'São Paulo - Butantã'
  });

  const { user: marina } = service.registerUser({
    name: 'Marina Ferreira',
    email: 'marina@rehardware.org',
    password: '123456',
    contactInfo: 'WhatsApp (11) 97654-3003',
    location: 'São Bernardo do Campo - Centro'
  });

  // 2. Caso já REPARADO e CONFIRMADO (entra no Dashboard)
  const itemRepaired = service.createItem(ana.id, {
    title: 'Notebook Dell Inspiron 14 5458',
    itemType: 'EQUIPAMENTO',
    category: 'NOTEBOOK',
    brand: 'Dell',
    model: 'Inspiron 5458',
    conditionState: 'NAO_LIGA',
    availabilityType: 'REPARO',
    estimatedWeightKg: 2.05,
    defectDescription:
      'Parou de ligar após queda de energia. Tela LED 14", teclado, carcaça e pente de 8GB DDR3L em ótimo estado.'
  });
  const int1 = service.expressInterest(carlos.id, itemRepaired.id, {
    message: 'Posso diagnosticar o circuito de entrada DC-Jack e recuperar o notebook para uso estudantil.'
  });
  service.decideInterest(ana.id, int1.id, { decision: 'ACEITO' });
  service.registerOutcome(carlos.id, itemRepaired.id, {
    outcomeType: 'REPARADO',
    reusedComponentsCount: 1,
    notes: 'Substituído capacitor em curto na linha 19V e pasta térmica renovada. Equipamento 100% operacional.'
  });
  service.confirmOutcome(ana.id, itemRepaired.id);

  // 3. Caso de PEÇAS REUTILIZADAS e CONFIRMADO (entra no Dashboard)
  const itemParts = service.createItem(carlos.id, {
    title: 'Gabinete Desktop HP Compaq c/ placa-mãe oxidada',
    itemType: 'EQUIPAMENTO',
    category: 'DESKTOP',
    brand: 'HP',
    model: 'Compaq Pro 6300',
    conditionState: 'PARA_RETIRADA_PECAS',
    availabilityType: 'RETIRADA_PECAS',
    defectDescription:
      'Placa-mãe oxidada sem reparo, mas possui fonte 320W, 2x memórias 4GB DDR3, HD 500GB saudável e cooler original.'
  });
  const int2 = service.expressInterest(marina.id, itemParts.id, {
    message: 'Estou montando computadores para laboratório comunitário e preciso da fonte, memórias e HD.'
  });
  service.decideInterest(carlos.id, int2.id, { decision: 'ACEITO' });
  service.registerOutcome(marina.id, itemParts.id, {
    outcomeType: 'PECAS_REUTILIZADAS',
    reusedComponentsCount: 4,
    notes: 'Fonte, dois módulos de memória RAM DDR3 e HD 500GB testados e instalados em 2 máquinas de estudo.'
  });
  service.confirmOutcome(carlos.id, itemParts.id);

  // 4. Caso SEM RECUPERAÇÃO e CONFIRMADO (entra na taxa de aproveitamento do Dashboard)
  const itemUnrecovered = service.createItem(marina.id, {
    title: 'Smartphone Motorola Moto G5 (molhado)',
    itemType: 'EQUIPAMENTO',
    category: 'SMARTPHONE',
    brand: 'Motorola',
    model: 'Moto G5',
    conditionState: 'NAO_LIGA',
    availabilityType: 'RETIRADA_PECAS',
    defectDescription: 'Caiu na água há meses; bateria estufada e placa sem sinal.'
  });
  const int3 = service.expressInterest(carlos.id, itemUnrecovered.id, {
    message: 'Vou verificar se o display e câmeras ainda podem ser salvos.'
  });
  service.decideInterest(marina.id, int3.id, { decision: 'ACEITO' });
  service.registerOutcome(carlos.id, itemUnrecovered.id, {
    outcomeType: 'SEM_RECUPERACAO',
    reusedComponentsCount: 0,
    notes: 'Oxidação severa atingiu conectores do display e placa. Encaminhado a ponto oficial de coleta de e-waste.'
  });
  service.confirmOutcome(marina.id, itemUnrecovered.id);

  // 5. Caso AGUARDANDO CONFIRMAÇÃO de Ana (para testar RF09 com 1 clique!)
  const itemPendingConfirm = service.createItem(ana.id, {
    title: 'Monitor LG Flatron 21.5" Full HD (pisca e apaga)',
    itemType: 'EQUIPAMENTO',
    category: 'MONITOR_TV',
    brand: 'LG',
    model: '22MP55HQ',
    conditionState: 'DEFEITO_PARCIAL',
    availabilityType: 'REPARO',
    estimatedWeightKg: 2.8,
    defectDescription: 'Liga normalmente por 5 segundos e depois a luz de fundo apaga. Painel LCD sem riscos.'
  });
  const int4 = service.expressInterest(carlos.id, itemPendingConfirm.id, {
    message: 'Provável capacitor estufado na fonte interna; tenho bancada para consertar.'
  });
  service.decideInterest(ana.id, int4.id, { decision: 'ACEITO' });
  service.registerOutcome(carlos.id, itemPendingConfirm.id, {
    outcomeType: 'REPARADO',
    reusedComponentsCount: 0,
    notes: 'Trocados 2 capacitores eletrolíticos da placa inversora. Monitor funcionando perfeitamente.'
  });

  // 6. Anúncios DISPONÍVEIS no catálogo (para testar busca, filtros e interesse)
  const itemAvail1 = service.createItem(ana.id, {
    title: 'Notebook Asus VivoBook X510U (dobradiça quebrada)',
    itemType: 'EQUIPAMENTO',
    category: 'NOTEBOOK',
    brand: 'Asus',
    model: 'VivoBook X510U',
    conditionState: 'DANIFICADO_FISICAMENTE',
    availabilityType: 'DOACAO',
    estimatedWeightKg: 1.7,
    defectDescription:
      'Placa-mãe i5 8ª geração e tela funcionam ligados em monitor externo, mas dobradiça soltou e cabo flat falhou.'
  });
  // Solicitação pendente de Marina para Ana avaliar
  service.expressInterest(marina.id, itemAvail1.id, {
    message: 'Gostaria de trocar o cabo flat e reconstruir o suporte da dobradiça para usar na faculdade!'
  });

  service.createItem(carlos.id, {
    title: 'Kit 2x Memória RAM Kingston 4GB DDR4 2400MHz Desktop',
    itemType: 'COMPONENTE',
    category: 'MEMORIA_ARMAZENAMENTO',
    brand: 'Kingston',
    model: 'KVR24N17S6/4',
    conditionState: 'FUNCIONAL_SEM_USO',
    availabilityType: 'DOACAO',
    estimatedWeightKg: 0.08,
    defectDescription: 'Módulos retirados após upgrade. Testados no MemTest86 sem nenhum erro.'
  });

  service.createItem(marina.id, {
    title: 'Fonte ATX Corsair CX450 (ventoinha travando)',
    itemType: 'COMPONENTE',
    category: 'PLACA_FONTE',
    brand: 'Corsair',
    model: 'CX450 80 Plus Bronze',
    conditionState: 'DEFEITO_PARCIAL',
    availabilityType: 'REPARO',
    estimatedWeightKg: 1.45,
    defectDescription: 'Tensões normais no multímetro, porém o cooler faz ruído e trava após aquecer.'
  });

  service.createItem(ana.id, {
    title: 'Teclado Mecânico HyperX Alloy FPS (algumas teclas falham)',
    itemType: 'EQUIPAMENTO',
    category: 'PERIFERICO',
    brand: 'HyperX',
    model: 'Alloy FPS Red',
    conditionState: 'DEFEITO_PARCIAL',
    availabilityType: 'REPARO',
    defectDescription: 'Switches das teclas A, S e Espaço precisam de limpeza ou substituição com ferro de solda.'
  });

  return true;
}

if (require.main === module) {
  const db = createDatabase();
  const seeded = ensureSeedData(db);
  console.log(
    seeded
      ? 'Dados de demonstração inseridos com sucesso!'
      : 'O banco de dados já possui registros (nenhuma alteração feita).'
  );
}

module.exports = { ensureSeedData };
