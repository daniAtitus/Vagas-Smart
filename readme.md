# 🚗 Vaga Smart — Backend

API REST em Node.js + Express para o sistema de estacionamento inteligente. Atua como camada intermediária entre o Raspberry Pi (sensores ultrassônicos) e o frontend, adicionando a lógica de reservas que o hardware não suporta nativamente.

---

## Tecnologias

- **Node.js** (v18+)
- **Express** — servidor HTTP
- **CORS** — liberação de origens cruzadas para o frontend

---

## Instalação

```bash
# Clone ou copie os arquivos para uma pasta
npm init -y
npm install express cors
```

Coloque o `server.js` na raiz do projeto e o frontend estático (HTML/CSS/JS) dentro de uma pasta chamada `public/`.

```
projeto/
├── index.js.js
├── package.json
└── public/
    ├── index.html
    └── cadastro-estacionamento.html
```

---

## Configuração

As variáveis de ambiente podem ser definidas antes de iniciar o servidor:

| Variável   | Padrão                          | Descrição                        |
|------------|---------------------------------|----------------------------------|
| `PORT`     | `3000`                          | Porta em que o servidor sobe     |
| `RASP_URL` | `http://192.168.1.100/vagas`    | Endereço HTTP do Raspberry Pi    |

```bash
# Exemplo com IP real do Raspberry
RASP_URL=http://192.168.0.55/vagas node server.js
```

---

## Iniciando o servidor

```bash
node server.js
```

Saída esperada no terminal:

```
🚗  Vaga Smart — servidor rodando em http://localhost:8080
📡  Raspberry Pi configurado em: http://192.168.0.55/vagas
```

---

## Como funciona

O Raspberry Pi retorna apenas o estado físico das vagas via sensor. O backend é responsável por sobrepor o estado lógico de reserva:

```
Sensor ocupado              →  OCUPADA   (prioridade máxima)
Sensor livre + reserva ativa →  RESERVADA
Sensor livre + sem reserva   →  LIVRE
```

As reservas ficam armazenadas em memória e expiram automaticamente após **15 minutos**. A limpeza ocorre a cada requisição recebida.

---

## Formato de dados do Raspberry

O Raspberry responde com um array de objetos no seguinte formato:

```json
[
  {
    "idVaga": "VAGA_01",
    "ocupado": true,
    "horario": "2026-06-15T21:55:37.166392" 
  }
]
```

---

## Rotas da API

### `GET /vagas`

Retorna todas as vagas com o estado mesclado (sensor + reservas).

**Resposta `200`:**
```json
[
  {
    "idVaga": "VAGA_01",
    "ocupado": true,
    "horario": "2026-06-15T21:55:37.166392",
    "reservado": false,
    "status": "occupied",
    "reserva": null
  },
  {
    "idVaga": "VAGA_02",
    "ocupado": false,
    "horario": "2026-06-15T21:55:37.166392",
    "reservado": true,
    "status": "reserved",
    "reserva": {
      "placa": "ABC-1234",
      "nome": "João Silva",
      "criadaEm": "2026-06-15T22:00:00.000Z",
      "expiresAt": "2026-06-15T22:15:00.000Z"
    }
  }
]
```

---

### `GET /vagas/:id`

Retorna uma vaga específica pelo ID.

**Parâmetro:** `id` — ex: `VAGA_01`

**Resposta `200`:** mesmo formato de um item do `GET /vagas`.

**Resposta `404`:**
```json
{ "erro": "Vaga \"VAGA_99\" não encontrada." }
```

---

### `POST /vagas/:id/reservar`

Reserva uma vaga livre.

**Parâmetro:** `id` — ex: `VAGA_02`

**Body (JSON):**
```json
{
  "placa": "ABC-1234",
  "nome": "João Silva"
}
```

> `nome` é opcional. `placa` é obrigatório.

**Resposta `201`:**
```json
{
  "idVaga": "VAGA_02",
  "ocupado": false,
  "horario": "2026-06-15T21:55:37.166392",
  "reservado": true
}
```

**Possíveis erros:**

| Status | Motivo |
|--------|--------|
| `400`  | Campo `placa` ausente no body |
| `404`  | Vaga não encontrada no Raspberry |
| `409`  | Vaga ocupada fisicamente ou já reservada |
| `502`  | Raspberry Pi inacessível |

---

### `DELETE /vagas/:id/reservar`

Cancela a reserva de uma vaga.

**Parâmetro:** `id` — ex: `VAGA_02`

**Resposta `200`:**
```json
{
  "idVaga": "VAGA_02",
  "ocupado": false,
  "horario": "2026-06-15T21:55:37.166392",
  "reservado": false
}
```

**Possíveis erros:**

| Status | Motivo |
|--------|--------|
| `404`  | Nenhuma reserva ativa para essa vaga |

> Se o Raspberry estiver inacessível no momento do cancelamento, a reserva é removida mesmo assim e a resposta retorna `200` com valores padrão.

---

### `GET /reservas`

Lista todas as reservas ativas. Útil para debug e painel administrativo.

**Resposta `200`:**
```json
[
  {
    "idVaga": "VAGA_02",
    "placa": "ABC-1234",
    "nome": "João Silva",
    "criadaEm": "2026-06-15T22:00:00.000Z",
    "expiresAt": "2026-06-15T22:15:00.000Z"
  }
]
```

---

## Erros comuns

**`502 Bad Gateway`** — O servidor não conseguiu se comunicar com o Raspberry Pi. Verifique se o IP em `RASP_URL` está correto e se o Raspberry está na mesma rede.

**`409 Conflict`** — Tentativa de reservar uma vaga já ocupada ou já reservada.

**Reservas desaparecem ao reiniciar** — As reservas são armazenadas em memória. Para persistência, considere integrar um banco de dados como SQLite.

---

## Estrutura do código

```
server.js
│
├── Middlewares         cors, json, static
├── Configuração        PORT, RASP_URL, RESERVA_EXPIRA_MS
├── Estado              Map reservas (em memória)
│
├── Helpers
│   ├── buscarVagasRasp()          fetch no Raspberry
│   ├── limparReservasExpiradas()  remove reservas vencidas
│   └── montarVaga()               mescla sensor + reserva → objeto final
│
└── Rotas
    ├── GET    /vagas
    ├── GET    /vagas/:id
    ├── POST   /vagas/:id/reservar
    ├── DELETE /vagas/:id/reservar
    └── GET    /reservas
```