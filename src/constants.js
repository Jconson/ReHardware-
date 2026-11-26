'use strict';

/**
 * Fonte única da verdade (DRY) para domínios, categorias, estados
 * e valores médios de massa estimada de referência (em kg).
 */

const CATEGORIES = [
  { id: 'NOTEBOOK', label: 'Notebook / Laptop', referenceWeightKg: 2.1 },
  { id: 'DESKTOP', label: 'Computador Desktop / Gabinete', referenceWeightKg: 6.5 },
  { id: 'SMARTPHONE', label: 'Celular / Tablet', referenceWeightKg: 0.22 },
  { id: 'MONITOR_TV', label: 'Monitor / TV', referenceWeightKg: 3.8 },
  { id: 'MEMORIA_ARMAZENAMENTO', label: 'Memória RAM / HD / SSD', referenceWeightKg: 0.15 },
  { id: 'PLACA_FONTE', label: 'Placa-mãe / Placa de Vídeo / Fonte', referenceWeightKg: 0.95 },
  { id: 'PERIFERICO', label: 'Periférico (Teclado, Mouse, Áudio, Impressora)', referenceWeightKg: 0.65 },
  { id: 'OUTROS', label: 'Outros Eletrônicos / Componentes', referenceWeightKg: 0.8 }
];

const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

const ITEM_TYPES = {
  EQUIPAMENTO: 'Equipamento completo',
  COMPONENTE: 'Componente / Peça avulsa'
};

const CONDITIONS = {
  DEFEITO_PARCIAL: 'Liga, mas apresenta defeito pontual',
  NAO_LIGA: 'Não liga / Sem sinal de energia',
  DANIFICADO_FISICAMENTE: 'Avaria física (tela quebrada, carcaça, conectores)',
  PARA_RETIRADA_PECAS: 'Inoperante — indicado para retirada de peças',
  FUNCIONAL_SEM_USO: 'Componente funcional sem utilização'
};

const AVAILABILITIES = {
  REPARO: 'Doação gratuita para reparo e uso',
  RETIRADA_PECAS: 'Doação gratuita para reaproveitamento de peças',
  DOACAO: 'Doação gratuita aberta (reparo ou peças)'
};

const ITEM_STATUSES = {
  DISPONIVEL: 'Disponível',
  EM_ANDAMENTO: 'Em reparo / retirada combinada',
  AGUARDANDO_CONFIRMACAO: 'Aguardando confirmação do doador',
  CONCLUIDO: 'Concluído e verificado'
};

const OUTCOME_TYPES = {
  REPARADO: 'Equipamento reparado (voltou a funcionar)',
  PECAS_REUTILIZADAS: 'Componentes / peças reaproveitadas',
  SEM_RECUPERACAO: 'Tentativa malsucedida (sem recuperação viável)'
};

module.exports = {
  CATEGORIES,
  CATEGORY_MAP,
  ITEM_TYPES,
  CONDITIONS,
  AVAILABILITIES,
  ITEM_STATUSES,
  OUTCOME_TYPES
};
