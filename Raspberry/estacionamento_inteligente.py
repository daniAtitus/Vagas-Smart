"""
Estacionamento Inteligente - Raspberry Pi
==========================================
Lê a serial de cada Arduino, mantém o estado das vagas em memória
e expõe um endpoint GET /dados para o webapp consultar quando quiser.

Dependências:
    pip install flask pyserial

Configuração (vagas.json na mesma pasta):
    [
        {"vaga_id": "vaga_001", "serial_port": "/dev/ttyACM0", "baud_rate": 9600}
    ]

Variáveis de ambiente:
    VAGAS_CONFIG  → caminho do JSON de configuração (padrão: vagas.json)
    FLASK_PORT    → porta do servidor Flask         (padrão: 8080)
"""

import json
import os
import re
import threading
import time
import logging
from datetime import datetime, timezone
from pathlib import Path

import serial
from flask import Flask, jsonify

# ---------------------------------------------------------------------------
# Configurações
# ---------------------------------------------------------------------------

VAGAS_CONFIG              = os.getenv("VAGAS_CONFIG", "vagas.json")
FLASK_PORT                = int(os.getenv("FLASK_PORT", 8080))
SERIAL_RECONNECT_INTERVAL = 5   # segundos entre tentativas de reconexão

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

logging.basicConfig(
    level=logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Estado compartilhado
# { "vaga_001": { "vaga_id", "ocupada", "timestamp", "serial_port", "baud_rate" } }
# ---------------------------------------------------------------------------

estado_vagas: dict[str, dict] = {}
estado_lock = threading.Lock()

# ---------------------------------------------------------------------------
# Flask
# ---------------------------------------------------------------------------

app = Flask(__name__)


@app.route("/vagas", methods=["GET"])
def dados():
    """
    Retorna o estado atual de todas as vagas.
    Chamado pelo webapp quando quiser consultar a Raspberry.

    Resposta:
    [
        { "idVaga": "vaga_001", "ocupado": false, "horario": "2026-06-16T14:32:01+00:00" },
        ...
    ]
    """
    with estado_lock:
        payload = [
            {
                "idVaga":  vid,
                "ocupado": dados["ocupada"],
                "horario": dados["timestamp"],
                "reservado": dados.get("reservado", False),
            }
            for vid, dados in estado_vagas.items()
        ]
    log.debug("[GET /dados] Respondendo com %d vaga(s)", len(payload))
    return jsonify(payload), 200



@app.route("/vagas/<vaga_id>/reservar", methods=["POST"])
def reservar(vaga_id):
    """Envia o comando 'R' para o Arduino reservar a vaga."""
    with estado_lock:
        if vaga_id not in estado_vagas:
            return jsonify({"erro": "Vaga não encontrada"}), 404
        serial_obj = estado_vagas[vaga_id].get("serial_obj")
        if not serial_obj or not serial_obj.is_open:
            return jsonify({"erro": "Serial inativa"}), 503
        try:
            serial_obj.write(b"R\n")
            estado_vagas[vaga_id]["reservado"] = True
            return jsonify({"status": "ok"}), 200
        except Exception as e:
            log.error("[%s] Erro ao enviar comando R: %s", vaga_id, e)
            return jsonify({"erro": str(e)}), 500

@app.route("/vagas/<vaga_id>/reservar", methods=["DELETE"])
def cancelar_reserva(vaga_id):
    """Envia o comando 'L' para o Arduino cancelar a reserva."""
    with estado_lock:
        if vaga_id not in estado_vagas:
            return jsonify({"erro": "Vaga não encontrada"}), 404
        serial_obj = estado_vagas[vaga_id].get("serial_obj")
        if not serial_obj or not serial_obj.is_open:
            return jsonify({"erro": "Serial inativa"}), 503
        try:
            serial_obj.write(b"L\n")
            estado_vagas[vaga_id]["reservado"] = False
            return jsonify({"status": "ok"}), 200
        except Exception as e:
            log.error("[%s] Erro ao enviar comando L: %s", vaga_id, e)
            return jsonify({"erro": str(e)}), 500

@app.route("/health", methods=["GET"])
def health():
    """Health-check — útil para o webapp saber se a Raspberry está online."""
    with estado_lock:
        total    = len(estado_vagas)
        ocupadas = sum(1 for v in estado_vagas.values() if v["ocupada"] is True)
        livres   = sum(1 for v in estado_vagas.values() if v["ocupada"] is False)
        sem_dado = sum(1 for v in estado_vagas.values() if v["ocupada"] is None)
    return jsonify({
        "status": "ok",
        "vagas":  {"total": total, "ocupadas": ocupadas, "livres": livres, "sem_dado": sem_dado},
    }), 200


# ---------------------------------------------------------------------------
# Configuração
# ---------------------------------------------------------------------------

def carregar_config() -> list[dict]:
    caminho = Path(VAGAS_CONFIG)
    if not caminho.exists():
        log.error("Arquivo não encontrado: %s", caminho.resolve())
        log.error('Crie vagas.json: [{"vaga_id":"vaga_001","serial_port":"/dev/ttyACM0","baud_rate":9600}]')
        raise SystemExit(1)
    config = json.loads(caminho.read_text(encoding="utf-8"))
    if not isinstance(config, list) or not config:
        log.error("vagas.json deve ser uma lista não-vazia.")
        raise SystemExit(1)
    log.info("%d vaga(s) carregada(s)", len(config))
    return config


# ---------------------------------------------------------------------------
# Leitura serial
# ---------------------------------------------------------------------------

def parse_linha(linha: str) -> int | None:
    """
    Interpreta uma linha recebida pela serial.
    Aceita: 'vaga=0', 'vaga=1', 'vaga: 0', 'vaga: 1', '0', '1', '2'
    Retorna 0 (livre), 1 (ocupada), 2 (reservada) ou None se não reconhecido.
    """
    linha = linha.strip().lower()
    match = re.search(r"vaga[\w]*\s*[=:]\s*([012])", linha)
    if match:
        return int(match.group(1))
    if linha in ("0", "1", "2"):
        return int(linha)
    return None


def abrir_serial(serial_port: str, baud_rate: int) -> serial.Serial:
    """
    Abre a porta serial usando double-open para contornar o bug do driver
    USB-serial (CH340, CP2102) que causa:
    'device reports readiness to read but returned no data'

    O reset do Arduino via DTR ocorre na 1ª abertura. A 2ª abertura
    acontece depois do boot do Arduino, com DTR já desabilitado.
    """
    # 1ª abertura: inicializa o driver e aciona o reset do Arduino via DTR
    log.debug("[serial] Abertura inicial em %s para limpar driver...", serial_port)
    ser_init = serial.Serial()
    ser_init.port     = serial_port
    ser_init.baudrate = baud_rate
    ser_init.timeout  = 1
    ser_init.dtr      = False
    ser_init.open()
    ser_init.close()

    # Aguarda o Arduino terminar o boot (~2 s para a maioria dos boards)
    log.debug("[serial] Aguardando boot do Arduino...")
    time.sleep(2)

    # 2ª abertura: DTR desabilitado, Arduino já estável
    ser = serial.Serial()
    ser.port     = serial_port
    ser.baudrate = baud_rate
    ser.timeout  = 2      # readline retorna b"" após 2 s sem dados (sem bloqueio eterno)
    ser.dtr      = False  # não provoca novo reset
    ser.open()
    ser.reset_input_buffer()  # descarta bytes espúrios do boot

    log.info("[serial] Porta %s aberta e estável.", serial_port)
    return ser


def leitura_serial(vaga_id: str, serial_port: str, baud_rate: int) -> None:
    """
    Thread dedicada a um Arduino.
    Lê a serial continuamente e atualiza o estado da vaga em memória.
    Reconecta automaticamente em caso de falha.
    """
    while True:
        ser = None
        try:
            log.info("[%s] Conectando a %s @ %d baud...", vaga_id, serial_port, baud_rate)
            ser = abrir_serial(serial_port, baud_rate)
            log.info("[%s] Aguardando dados...", vaga_id)

            with estado_lock:
                estado_vagas[vaga_id]["serial_obj"] = ser

            while True:
                linha_raw = ser.readline()

                if not linha_raw:
                    # Timeout de 2 s sem dados — normal se a vaga não mudou
                    log.debug("[%s] Sem dados nos últimos 2s.", vaga_id)
                    continue

                log.debug("[%s] Bytes recebidos: %r", vaga_id, linha_raw)

                try:
                    linha = linha_raw.decode("utf-8", errors="replace")
                except Exception as exc:
                    log.warning("[%s] Erro ao decodificar: %s", vaga_id, exc)
                    continue

                valor = parse_linha(linha)
                if valor is None:
                    log.debug("[%s] Linha ignorada: %r", vaga_id, linha.strip())
                    continue

                agora = datetime.now(timezone.utc).isoformat()

                # Atualiza o estado — lock mantido o menor tempo possível
                with estado_lock:
                    anterior_ocupada = estado_vagas[vaga_id]["ocupada"]
                    anterior_reservada = estado_vagas[vaga_id].get("reservado", False)
                    
                    novo_ocupada = (valor == 1)
                    novo_reservada = (valor == 2)
                    
                    mudou = (anterior_ocupada is None) or (novo_ocupada != anterior_ocupada) or (novo_reservada != anterior_reservada)
                    
                    if mudou:
                        estado_vagas[vaga_id]["ocupada"]   = novo_ocupada
                        estado_vagas[vaga_id]["reservado"] = novo_reservada
                        estado_vagas[vaga_id]["timestamp"] = agora

                if mudou:
                    log.info(
                        "[%s] ocupada: %s, reservada: %s",
                        vaga_id,
                        novo_ocupada,
                        novo_reservada,
                    )
                else:
                    log.debug("[%s] Estado inalterado.", vaga_id)

        except serial.SerialException as exc:
            log.error("[%s] Erro serial: %s. Reconectando em %ds...", vaga_id, exc, SERIAL_RECONNECT_INTERVAL)
        except Exception as exc:
            log.exception("[%s] Erro inesperado: %s", vaga_id, exc)
        finally:
            with estado_lock:
                if vaga_id in estado_vagas:
                    estado_vagas[vaga_id]["serial_obj"] = None
            if ser and ser.is_open:
                ser.close()
                log.info("[%s] Porta serial fechada.", vaga_id)
            time.sleep(SERIAL_RECONNECT_INTERVAL)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    config = carregar_config()

    for cfg in config:
        estado_vagas[cfg["vaga_id"]] = {
            "vaga_id":     cfg["vaga_id"],
            "ocupada":     None,
            "timestamp":   None,
            "serial_port": cfg["serial_port"],
            "baud_rate":   cfg.get("baud_rate", 9600),
            "serial_obj":  None,
            "reservado":   False,
        }

    log.info("=== Estacionamento Inteligente ===")
    for cfg in config:
        log.info("  %s → %s @ %d baud", cfg["vaga_id"], cfg["serial_port"], cfg.get("baud_rate", 9600))

    # Uma thread de leitura por Arduino
    for cfg in config:
        t = threading.Thread(
            target=leitura_serial,
            args=(cfg["vaga_id"], cfg["serial_port"], cfg.get("baud_rate", 9600)),
            daemon=True,
            name=f"serial-{cfg['vaga_id']}",
        )
        t.start()
        log.info("Thread iniciada: %s", t.name)

    log.info("Servidor Flask em http://0.0.0.0:%d", FLASK_PORT)
    log.info("  GET /dados   → estado de todas as vagas")
    log.info("  GET /health  → health-check")

    # Flask bloqueia aqui — as threads serial rodam em background
    app.run(host="0.0.0.0", port=FLASK_PORT, debug=False)