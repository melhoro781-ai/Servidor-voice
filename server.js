const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");

const PORTA = process.env.PORT || 3000;
const SEGREDO = process.env.SEGREDO || "troque-esta-senha";
const ALCANCE = 32; // blocos: acima disso ninguém se ouve

const app = express();
app.use(express.json());
app.use(express.static("public")); // aqui vai o app do navegador (peça 3)

// Última posição conhecida de cada jogador
const posicoes = new Map();

// Clientes conectados: nome do jogador -> conexão
const clientes = new Map();

// O addon manda as posições aqui
app.post("/posicoes", (req, res) => {
  if (req.headers.authorization !== SEGREDO) return res.sendStatus(401);
  const lista = (req.body && req.body.jogadores) || [];
  posicoes.clear();
  for (const j of lista) posicoes.set(j.nome, j);
  res.sendStatus(204);
});

const servidor = http.createServer(app);
const wss = new WebSocketServer({ server: servidor });

wss.on("connection", (ws) => {
  let meuNome = null;

  ws.on("message", (dados) => {
    let msg;
    try { msg = JSON.parse(dados); } catch { return; }

    // O app diz quem é o jogador
    if (msg.tipo === "entrar" && typeof msg.nome === "string") {
      meuNome = msg.nome.slice(0, 32);
      clientes.set(meuNome, ws);
      return;
    }

    // Repassa a negociação WebRTC para o outro jogador
    if (msg.tipo === "sinal" && meuNome) {
      const destino = clientes.get(msg.para);
      if (destino) {
        destino.send(JSON.stringify({ tipo: "sinal", de: meuNome, dados: msg.dados }));
      }
    }
  });

  ws.on("close", () => {
    if (meuNome) clientes.delete(meuNome);
  });
});

// Duas vezes por segundo, diz a cada cliente quem está perto e a que distância
setInterval(() => {
  for (const [nome, ws] of clientes) {
    const eu = posicoes.get(nome);
    if (!eu || ws.readyState !== 1) continue;

    const vizinhos = [];
    for (const [outroNome, outro] of posicoes) {
      if (outroNome === nome) continue;
      if (outro.dimensao !== eu.dimensao) continue;
      const dx = outro.x - eu.x;
      const dy = outro.y - eu.y;
      const dz = outro.z - eu.z;
      const distancia = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (distancia <= ALCANCE) {
        // volume vai de 1 (colado) até 0 (no limite do alcance)
        vizinhos.push({ nome: outroNome, volume: 1 - distancia / ALCANCE, dx, dz });
      }
    }
    ws.send(JSON.stringify({ tipo: "vizinhos", vizinhos }));
  }
}, 500);

servidor.listen(PORTA, () => console.log("Servidor de voz na porta " + PORTA));