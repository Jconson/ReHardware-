# ReHardware — MVP

**Plataforma Web de Reparo e Reaproveitamento Gratuito de Equipamentos Eletrônicos**  
*Projeto Interdisciplinar — Meio Ambiente e Desenvolvimento (ODS 12 / PNRS) | Qualidade de Software*

O **ReHardware** conecta pessoas que desejam disponibilizar gratuitamente equipamentos eletrônicos danificados ou sem uso a estudantes, técnicos e makers interessados em consertá-los ou reaproveitar componentes funcionais, acompanhando o impacto ambiental a partir de resultados confirmados.

---

## Como Executar o Projeto

Pré-requisito único: **Node.js >= 22.5** (utiliza os módulos nativos `node:http`, `node:sqlite`, `node:crypto` e `node:test`, **sem dependências externas** — máxima aderência ao princípio **KISS**).

```bash
# Iniciar o servidor web + API REST (cria e popula o banco SQLite automaticamente na 1ª execução)
node --no-warnings src/server.js
```

Acesse no navegador: **http://localhost:3000**

*(Se preferir via npm no PowerShell do Windows: `npm.cmd start` e `npm.cmd test`)*

### Executar os Testes Automatizados

```bash
node --no-warnings --test tests/*.test.js
```

---

## Contas de Demonstração (1 clique na tela de Login)

| Usuário | E-mail | Senha | Papel sugerido no teste |
|---|---|---|---|
| **Ana Paula Souza** | `ana@rehardware.org` | `123456` | Doadora com solicitação pendente e reparo aguardando confirmação |
| **Carlos Eduardo Lima** | `carlos@rehardware.org` | `123456` | Técnico/Maker com itens reparados e componentes anunciados |
| **Marina Ferreira** | `marina@rehardware.org` | `123456` | Estudante com interesses enviados e reaproveitamento registrado |

---

## Arquitetura (Princípios KISS & DRY)

- **`src/constants.js`**: Fonte única da verdade (*DRY*) para categorias, pesos médios de referência, estados de conservação, disponibilidades e tipos de desfecho — compartilhada entre backend e frontend via `GET /api/meta`.
- **`src/db.js`**: Banco relacional SQLite (`data/rehardware.db`) com `FOREIGN KEY`, índices e restrição `UNIQUE(item_id)` na tabela `outcomes` impedindo dupla contagem na origem.
- **`src/security.js`**: Hash de senhas com `crypto.scryptSync` + salt aleatório de 16 bytes + `timingSafeEqual` e tokens assinados via `HMAC-SHA256`.
- **`src/service.js`**: Regras de negócio isoladas e transacionais (`RF01–RF10` e `RN01–RN05`).
- **`src/app.js` / `src/server.js`**: Servidor HTTP enxuto servindo a API REST e os arquivos estáticos responsivos (`public/`).
- **`tests/rehardware.test.js`**: Testes automatizados de integração e regras de negócio sobre banco em memória isolado.

---

## Matriz de Rastreabilidade (Requisitos × Código × Testes)

| Código | Requisito / Regra | Implementação | Cobertura em `tests/rehardware.test.js` |
|---|---|---|---|
| **RF01** | Cadastro, login e perfil de usuários | `src/service.js` (`registerUser`, `loginUser`, `updateUserProfile`) | `RF01 + RNF03` |
| **RF02** | Cadastrar equipamentos/componentes gratuitos | `src/service.js` (`createItem`, `validateItemInput`) | `RF02 + RF03 + RN01` |
| **RF03** | Editar e excluir os próprios anúncios | `src/service.js` (`updateItem`, `deleteItem`) | `RF02 + RF03 + RN01` |
| **RF04** | Exibir catálogo de itens disponíveis | `src/service.js` (`listItems`), `public/app.js` | `RF04 + RF05 + RNF05` |
| **RF05** | Pesquisar por nome/categoria e filtros | `src/service.js` (`listItems`), `public/index.html` | `RF04 + RF05 + RNF05` |
| **RF06** | Manifestar interesse em anúncios | `src/service.js` (`expressInterest`) | `RF06 + RF07 + RN02` |
| **RF07** | Aceitar/recusar interesse e liberar contato | `src/service.js` (`decideInterest`, `getItemDetail`) | `RF06 + RF07 + RN02` |
| **RF08** | Registrar reparo, reúso de peças ou sem recuperação | `src/service.js` (`registerOutcome`) | `RF08 + RF09 + RF10...` |
| **RF09** | Proprietário confirma conclusão | `src/service.js` (`confirmOutcome`) | `RF08 + RF09 + RF10...` |
| **RF10** | Dashboard com indicadores ambientais consolidados | `src/service.js` (`getDashboardStats`), `public/app.js` | `RF08 + RF09 + RF10...` |
| **RNF01/02** | Interface intuitiva e responsiva (desktop/mobile) | `public/index.html`, `public/styles.css` | Layout CSS Grid responsivo |
| **RNF03** | Senhas com hash seguro | `src/security.js` (`hashPassword`, `verifyPassword`) | `RF01 + RNF03` |
| **RNF04** | Exigir autenticação para criar/modificar dados | `src/app.js` (`requireAuth`) | `RNF04` |
| **RNF05** | Tempo de resposta < 3 segundos | SQLite indexado + HTTP nativo | `RF04 + RF05 + RNF05` |
| **RNF06** | Armazenamento em banco de dados | `src/db.js` (`data/rehardware.db`) | Persistência SQLite |
| **RN01** | Apenas o proprietário edita/exclui seus anúncios | `src/service.js` (`updateItem`, `deleteItem`) | `RF02 + RF03 + RN01` |
| **RN02** | Usuário não pode ter interesse no próprio anúncio | `src/service.js` (`expressInterest`) | `RF06 + RF07 + RN02` |
| **RN03** | Anúncio concluído não recebe novas solicitações | `src/service.js` (`expressInterest`) | `RF08 + RF09 + RF10...` |
| **RN04** | Apenas registros confirmados entram no dashboard | `src/service.js` (`WHERE o.confirmed = 1`) | `RF08 + RF09 + RF10...` |
| **RN05** | Sem dupla contagem de reparo/componente/massa | `UNIQUE(item_id)` em `outcomes` + `confirmOutcome` | `RF08 + RF09 + RF10...` |
