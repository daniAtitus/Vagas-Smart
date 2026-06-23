# 🅿️ Estacionamento Inteligente — Frontend

Dashboard web para monitoramento e gestão de vagas em tempo real, integrado à API REST rodando no Raspberry Pi.

---

## Visão geral

Interface single-page em HTML/CSS/JS puro (sem frameworks, sem build tools) que exibe um mapa interativo de vagas, estatísticas ao vivo e permite reservar ou cancelar vagas diretamente pelo navegador.

---

## Funcionalidades

- **Mapa de vagas interativo** — visualização em grade com linhas A, B, C… e 10 colunas por linha
- **Estados de vaga** com cores distintas: Livre, Ocupada, Reservada e Acessível (PCD)
- **Polling automático** a cada 15 segundos para manter os dados atualizados
- **Indicador ao vivo** — badge verde "Ao vivo" vira vermelho "Offline" se a API não responder
- **Painel de detalhes** ao clicar em uma vaga: status, placa, nome, tempo na vaga, horário de expiração de reserva
- **Reservar vaga** — modal com campos de placa (obrigatório) e nome (opcional)
- **Cancelar reserva** — botão direto no painel de detalhes
- **Vagas PCD** — IDs configuráveis que sempre exibem ícone de cadeira de rodas e cor verde

```

O projeto é um único arquivo autocontido, sem dependências locais.

**Dependência externa:**
- [Tabler Icons](https://tabler.io/icons) via CDN — apenas ícones SVG como webfont

---

## Configuração

No topo do `<script>`, ajuste as constantes conforme o ambiente:

```js
const API_BASE     = 'http://10.1.25.68:5000/dados'; // IP e porta do servidor Flask
const POLL_MS      = 15_000;                          // Intervalo de atualização (ms)
const COLS_PER_ROW = 10;                              // Vagas por linha no mapa
```

Para definir vagas acessíveis (PCD), adicione os IDs ao Set:

```js
const ACCESSIBLE_IDS = new Set([
  'vaga_001',
  'vaga_002',
]);
```

---

## API esperada

### `GET /dados/vagas`

Retorna a lista de todas as vagas. Campos obrigatórios:

| Campo      | Tipo      | Descrição                              |
|------------|-----------|----------------------------------------|
| `idVaga`   | `string`  | Identificador único da vaga            |
| `ocupado`  | `boolean` | `true` se há veículo presente          |
| `reservado`| `boolean` | `true` se a vaga está reservada        |
| `horario`  | `string`  | ISO 8601 — horário de entrada/reserva  |

Campos opcionais (exibidos quando presentes):

| Campo               | Tipo     | Descrição                        |
|---------------------|----------|----------------------------------|
| `placa`             | `string` | Placa do veículo                 |
| `reserva.nome`      | `string` | Nome do responsável pela reserva |
| `reserva.placa`     | `string` | Placa associada à reserva        |
| `reserva.expiresAt` | `string` | ISO 8601 — expiração da reserva  |

Exemplo de resposta mínima:

```json
[
  {
    "idVaga": "vaga_001",
    "ocupado": false,
    "reservado": false,
    "horario": "2026-06-22T23:07:46.733435+00:00"
  }
]
```

---

### `POST /dados/vagas/:id/reservar`

Cria uma reserva para a vaga.

**Body JSON:**
```json
{
  "placa": "ABC-1234",
  "nome": "João Silva"
}
```

**Respostas esperadas:**
- `200` — reserva criada com sucesso
- `409` — vaga já ocupada ou reservada (retorna `{ "erro": "mensagem" }`)

---

### `DELETE /dados/vagas/:id/reservar`

Cancela a reserva da vaga.

**Respostas esperadas:**
- `200` — reserva cancelada
- `404` — vaga sem reserva (tratado silenciosamente pelo frontend)

---

## CORS

O servidor Flask precisa liberar CORS para que o navegador aceite as respostas. Instale e configure no backend:

```bash
pip install flask-cors
```

```python
from flask_cors import CORS
CORS(app)
```

---

## Estados e cores

| Estado      | Fundo       | Borda       | Situação                          |
|-------------|-------------|-------------|-----------------------------------|
| `free`      | `#E6F1FB`   | `#85B7EB`   | Vaga disponível                   |
| `occupied`  | `#FAECE7`   | `#F0997B`   | Veículo detectado pelo sensor     |
| `reserved`  | `#FAEEDA`   | `#EF9F27`   | Reservada, aguardando veículo     |
| `accessible`| `#EAF3DE`   | `#97C459`   | Vaga PCD (definida via `ACCESSIBLE_IDS`) |

---

## Como usar

1. Certifique-se de que o servidor Flask está rodando e acessível na rede
2. Abra `home.html` diretamente no navegador ou sirva via qualquer servidor HTTP estático
3. O painel carrega as vagas automaticamente e atualiza a cada 15 segundos
4. Clique em qualquer vaga para ver detalhes e opções de ação

Para servir localmente com Python:

```bash
python3 -m http.server 8080
# Acesse: http://localhost:8080/home.html
```