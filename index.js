const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 8080;


app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'client')));

const RASP_URL = 'http://192.168.1.100/vagas'; 
const RESERVA_EXPIRA_MS = 15 * 60 * 1000; // 15 minutos

const reservas = new Map();


async function buscarVagasRasp() {
  const resp = await fetch(RASP_URL);
  if (!resp.ok) throw new Error(`Raspberry respondeu com status ${resp.status}`);
  return resp.json();
}

function limparReservasExpiradas() {
  const agora = Date.now();
  for (const [id, reserva] of reservas.entries()) {
    if (agora > new Date(reserva.expiresAt).getTime()) {
      reservas.delete(id);
      console.log(`[reserva] Expirada e removida: ${id}`);
    }
  }
}

function montarVaga(vagaRasp) {
  limparReservasExpiradas();

  const reserva  = reservas.get(vagaRasp.idVaga) ?? null;
  const reservado = !vagaRasp.ocupado && reserva !== null;

  let status;
  if (vagaRasp.ocupado)  status = 'occupied';
  else if (reservado)    status = 'reserved';
  else                   status = 'free';

  return {
    idVaga:    vagaRasp.idVaga,
    ocupado:   vagaRasp.ocupado,
    horario:   vagaRasp.horario,
    reservado,
    status,                        // campo extra usado pelo frontend
    reserva,                       // detalhes da reserva (null se não houver)
  };
}


app.get('/vagas', async (req, res) => {
  try {
    const vagasRasp = await buscarVagasRasp();
    const vagas     = vagasRasp.map(montarVaga);
    res.json(vagas);
  } catch (err) {
    console.error('[GET /vagas]', err.message);
    res.status(502).json({ erro: 'Não foi possível comunicar com o Raspberry Pi.' });
  }
});


app.get('/vagas/:id', async (req, res) => {
  try {
    const vagasRasp = await buscarVagasRasp();
    const vagaRasp  = vagasRasp.find(v => v.idVaga === req.params.id);

    if (!vagaRasp) {
      return res.status(404).json({ erro: `Vaga "${req.params.id}" não encontrada.` });
    }

    res.json(montarVaga(vagaRasp));
  } catch (err) {
    console.error('[GET /vagas/:id]', err.message);
    res.status(502).json({ erro: 'Não foi possível comunicar com o Raspberry Pi.' });
  }
});


app.post('/vagas/:id/reservar', async (req, res) => {
  const { id }          = req.params;
  const { placa, nome } = req.body;

  if (!placa) {
    return res.status(400).json({ erro: 'O campo "placa" é obrigatório.' });
  }

  try {
    const vagasRasp = await buscarVagasRasp();
    const vagaRasp  = vagasRasp.find(v => v.idVaga === id);

    if (!vagaRasp) {
      return res.status(404).json({ erro: `Vaga "${id}" não encontrada.` });
    }

    if (vagaRasp.ocupado) {
      return res.status(409).json({ erro: 'Vaga já está ocupada fisicamente.' });
    }

    limparReservasExpiradas();

    if (reservas.has(id)) {
      return res.status(409).json({ erro: 'Vaga já possui uma reserva ativa.' });
    }

    const criadaEm = new Date().toISOString();
    const expiresAt = new Date(Date.now() + RESERVA_EXPIRA_MS).toISOString();

    reservas.set(id, { placa, nome: nome ?? null, criadaEm, expiresAt });
    console.log(`[reserva] Criada: ${id} — placa: ${placa}`);

    try {
      const respRasp = await fetch(`${RASP_URL}/${id}/reservar`, { method: 'POST' });
      if (!respRasp.ok) {
        console.warn(`[Aviso] Falha ao enviar reserva para Raspberry Pi: HTTP ${respRasp.status}`);
      }
    } catch (e) {
      console.error(`[Erro] Falha na comunicação com Raspberry Pi:`, e.message);
    }

    res.status(201).json({
      idVaga:    vagaRasp.idVaga,
      ocupado:   vagaRasp.ocupado,
      horario:   vagaRasp.horario,
      reservado: true,
    });
  } catch (err) {
    console.error('[POST /vagas/:id/reservar]', err.message);
    res.status(502).json({ erro: 'Não foi possível comunicar com o Raspberry Pi.' });
  }
});

/**
 * DELETE /vagas/:id/reservar
 * Cancela a reserva de uma vaga
 *
 * Retorna:
 * {
 *   "idVaga"   : "VAGA_01",
 *   "ocupado"  : false,
 *   "horario"  : "2026-06-15T21:55:37.166392",
 *   "reservado": false
 * }
 */
app.delete('/vagas/:id/reservar', async (req, res) => {
  const { id } = req.params;

  if (!reservas.has(id)) {
    return res.status(404).json({ erro: `Nenhuma reserva ativa para a vaga "${id}".` });
  }

  try {
    const vagasRasp = await buscarVagasRasp();
    const vagaRasp  = vagasRasp.find(v => v.idVaga === id);

    reservas.delete(id);
    console.log(`[reserva] Cancelada: ${id}`);

    try {
      const respRasp = await fetch(`${RASP_URL}/${id}/reservar`, { method: 'DELETE' });
      if (!respRasp.ok) {
        console.warn(`[Aviso] Falha ao cancelar reserva no Raspberry Pi: HTTP ${respRasp.status}`);
      }
    } catch (e) {
      console.error(`[Erro] Falha na comunicação com Raspberry Pi:`, e.message);
    }

    res.json({
      idVaga:    id,
      ocupado:   vagaRasp?.ocupado  ?? false,
      horario:   vagaRasp?.horario  ?? new Date().toISOString(),
      reservado: false,
    });
  } catch (err) {
    reservas.delete(id);
    res.json({
      idVaga:    id,
      ocupado:   false,
      horario:   new Date().toISOString(),
      reservado: false,
    });
  }
});

app.get('/reservas', (req, res) => {
  limparReservasExpiradas();
  const lista = [...reservas.entries()].map(([idVaga, dados]) => ({ idVaga, ...dados }));
  res.json(lista);
});

app.get("/", (req,res) => {
    res.sendFile(path.join(__dirname, "client", "home.html"))
})


app.use((req, res) => {
  res.status(404).json({ erro: 'Rota não encontrada.' });
});


app.listen(PORT, () => {
  console.log(`\n  Vaga Smart — servidor rodando em http://localhost:${PORT}`);
  console.log(` Raspberry Pi configurado em: ${RASP_URL}\n`);
});