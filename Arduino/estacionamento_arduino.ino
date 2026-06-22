// Definição dos pinos originais do HC-SR04 e LED RGB
const int trigPin = 3;
const int echoPin = 2;
const int ledR = 4;
const int ledB = 5;
const int ledG = 6;

// Configurações do Sistema
const String ID_VAGA = "vaga_001";
const int DISTANCIA_LIMITE = 10; // Distância em cm para considerar a vaga ocupada

// Variáveis de controle de estado
int estadoAnterior = -1; 
int estadoAtual = 0;     // 0 = Livre, 1 = Ocupado, 2 = Reservado
bool reservado = false;

void setup() {
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  pinMode(ledR, OUTPUT);
  pinMode(ledG, OUTPUT);
  pinMode(ledB, OUTPUT);

  // Inicia a comunicação serial
  Serial.begin(9600);
}

void loop() {
  // Verifica comandos na porta serial
  if (Serial.available() > 0) {
    char cmd = Serial.read();
    if (cmd == 'R') {
      reservado = true;
    } else if (cmd == 'L') {
      reservado = false;
    }
  }

  // 1. Lê a distância atual
  float distancia = lerDistancia();

  // 2. Define o estado atual (Ocupado, Livre ou Reservado)
  if (distancia > 0 && distancia < DISTANCIA_LIMITE) {
    reservado = false; // Consome ou anula a reserva
    estadoAtual = 1; 
  } else {
    if (reservado) {
      estadoAtual = 2;
    } else {
      estadoAtual = 0; 
    }
  }

  // 3. Verifica se houve mudança no estado da vaga
  if (estadoAtual != estadoAnterior) {
    
    // Atualiza a cor do LED localmente
    atualizarLED(estadoAtual);
    
    // Envia a mensagem no formato "ID:ESTADO" para a Raspberry escutar
    Serial.print(ID_VAGA);
    Serial.print(":");
    Serial.println(estadoAtual);
    
    estadoAnterior = estadoAtual;
  }

  delay(100); // Pequena pausa de estabilidade
}

// --- FUNÇÕES AUXILIARES ---

float lerDistancia() {
  // Envia pulso ultrassônico
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  
  digitalWrite(trigPin, LOW);

  // Lê retorno e calcula distância em cm
  long duracao = pulseIn(echoPin, HIGH);
  return duracao * 0.034 / 2;
}

void atualizarLED(int estado) {
  if (estado == 1) {
    // Vermelho: Vaga ocupada
    digitalWrite(ledR, HIGH);
    digitalWrite(ledG, LOW);
    digitalWrite(ledB, LOW);
  } else if (estado == 2) {
    // Vermelho: Vaga reservada
    digitalWrite(ledR, HIGH);
    digitalWrite(ledG, LOW);
    digitalWrite(ledB, LOW);
  } else {
    // Verde: Vaga livre
    digitalWrite(ledR, LOW);
    digitalWrite(ledG, HIGH);
    digitalWrite(ledB, LOW);
  }
}