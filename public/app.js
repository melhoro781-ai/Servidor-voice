const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

let ws, meuNome, microfone;
let contexto; // contexto de áudio
const pares = new Map(); // nome -> { pc, ganho, pan, fonte, audio }

const status = document.getElementById("status");
const lista = document.getElementById("lista");

document.getElementById("botao").onclick = async () => {
  meuNome = document.getElementById("nome").value.trim();
  if (!meuNome) return;

  try {
    microfone = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (e) {
    status.textContent = "Não consegui acessar o microfone. Libere nas permissões.";
    return;
  }

  contexto = new (window.AudioContext || window.webkitAudioContext)();
  await contexto.resume(); // o iPhone exige isso depois de um toque

  const protocolo = location.protocol === "https:" ? "wss://" : "ws://";
  ws = new WebSocket(protocolo + location.host);
  ws.onopen = () => {
    ws.send(JSON.stringify({ tipo: "entrar", nome: meuNome }));
    status.textContent = "Conectado. Entre no mundo e fique perto de alguém.";
    document.getElementById("entrada").style.display = "none";
  };
  ws.onmessage = (ev) => tratar(JSON.parse(ev.data));
  ws.onclose = () => (status.textContent = "Desconectado. Recarregue a página.");
};

function criarPar(nome, iniciador) {
  if (pares.has(nome)) return pares.get(nome);

  const pc = new RTCPeerConnection(ICE);
  const par = { pc, ganho: contexto.createGain(), pan: contexto.createStereoPanner() };
  par.ganho.gain.value = 0;
  par.ganho.connect(par.pan);
  par.pan.connect(contexto.destination);

  microfone.getTracks().forEach((t) => pc.addTrack(t, microfone));

  pc.onicecandidate = (e) => {
    if (e.candidate) enviarSinal(nome, { candidato: e.candidate });
  };

  pc.ontrack = (e) => {
    // Alguns navegadores só tocam o stream se ele estiver preso a um elemento de áudio
    par.audio = new Audio();
    par.audio.srcObject = e.streams[0];
    par.audio.muted = true;
    par.audio.play().catch(() => {});
    par.fonte = contexto.createMediaStreamSource(e.streams[0]);
    par.fonte.connect(par.ganho);
  };

  pares.set(nome, par);

  if (iniciador) {
    pc.createOffer()
      .then((o) => pc.setLocalDescription(o))
      .then(() => enviarSinal(nome, { descricao: pc.localDescription }));
  }
  return par;
}

function enviarSinal(para, dados) {
  ws.send(JSON.stringify({ tipo: "sinal", para, dados }));
}

async function tratar(msg) {
  if (msg.tipo === "vizinhos") return atualizarVizinhos(msg.vizinhos);

  if (msg.tipo === "sinal") {
    const par = criarPar(msg.de, false);
    const pc = par.pc;
    if (msg.dados.descricao) {
      await pc.setRemoteDescription(msg.dados.descricao);
      if (msg.dados.descricao.type === "offer") {
        const resposta = await pc.createAnswer();
        await pc.setLocalDescription(resposta);
        enviarSinal(msg.de, { descricao: pc.localDescription });
      }
    } else if (msg.dados.candidato) {
      try { await pc.addIceCandidate(msg.dados.candidato); } catch {}
    }
  }
}

function atualizarVizinhos(vizinhos) {
  const pertos = new Set(vizinhos.map((v) => v.nome));

  for (const v of vizinhos) {
    // Quem tem o nome menor em ordem alfabética inicia a conexão, para não duplicar
    const par = criarPar(v.nome, meuNome < v.nome);
    par.ganho.gain.value = v.volume;
    // Lado do som: pelo ângulo no mapa. Simplificação: usa o eixo x
    const lado = Math.max(-1, Math.min(1, v.dx / 16));
    par.pan.pan.value = lado;
  }

  // Quem saiu do alcance fica mudo, mas a conexão continua aberta
  for (const [nome, par] of pares) {
    if (!pertos.has(nome)) par.ganho.gain.value = 0;
  }

  lista.innerHTML = "";
  for (const v of vizinhos) {
    const li = document.createElement("li");
    li.textContent = v.nome + " (" + Math.round(v.volume * 100) + "%)";
    lista.appendChild(li);
  }
}