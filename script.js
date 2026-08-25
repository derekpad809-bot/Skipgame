const canvas = document.querySelector("#gameCanvas");
const ctx = canvas.getContext("2d");
const coinsEl = document.querySelector("#coins");
const scoreEl = document.querySelector("#score");
const bestScoreEl = document.querySelector("#bestScore");
const heartsEl = document.querySelector("#hearts");
const startOverlay = document.querySelector("#startOverlay");
const startButton = document.querySelector("#startButton");
const pauseButton = document.querySelector("#pauseButton");
const restartButton = document.querySelector("#restartButton");
const leftButton = document.querySelector("#leftButton");
const rightButton = document.querySelector("#rightButton");
const toast = document.querySelector("#toast");

const state = {
  best: Number(localStorage.getItem("kuromi-city-run-best") || 0),
  coins: 0,
  score: 0,
  lives: 3,
  lane: 1,
  targetLane: 1,
  playerX: 0,
  running: false,
  paused: false,
  lastTime: 0,
  gameTime: 0,
  speed: 340,
  spawnTimer: 0,
  objects: [],
  particles: [],
  roadOffset: 0,
  swipeStart: null,
};

let toastTimer = 0;

// Safe ID generator replacement for mobile webviews
function generateId() {
  return Math.random().toString(36).substring(2, 9);
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * ratio);
  canvas.height = Math.floor(rect.height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  state.playerX = laneX(state.lane);
}

function rand(min, max) {
  return Math.random() * (max - min) + min;
}

function roadMetrics() {
  const rect = canvas.getBoundingClientRect();
  const horizon = rect.height * 0.13;
  const bottomWidth = Math.min(rect.width * 0.82, 720);
  const topWidth = bottomWidth * 0.22;
  const center = rect.width / 2;
  const bottomY = rect.height;
  const roadLeft = center - bottomWidth / 2;
  const roadRight = center + bottomWidth / 2;
  return { rect, horizon, bottomY, center, bottomWidth, topWidth, roadLeft, roadRight };
}

function perspective(y) {
  const { rect, horizon } = roadMetrics();
  const t = Math.max(0, Math.min(1, (y - horizon) / (rect.height - horizon)));
  return t * t;
}

function laneX(lane, y = canvas.getBoundingClientRect().height * 0.78) {
  const { center, bottomWidth, topWidth } = roadMetrics();
  const p = perspective(y);
  const width = topWidth + (bottomWidth - topWidth) * p;
  const laneWidth = width / 3;
  return center - width / 2 + laneWidth * (lane + 0.5);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 650);
}

function updateHud() {
  coinsEl.textContent = state.coins;
  scoreEl.textContent = Math.floor(state.score);
  bestScoreEl.textContent = state.best;
  heartsEl.innerHTML = Array.from({ length: 3 }, (_, index) => {
    const className = index >= state.lives ? "heart lost" : "heart";
    return `<span class="${className}">&hearts;</span>`;
  }).join("");
}

function resetGame() {
  state.coins = 0;
  state.score = 0;
  state.lives = 3;
  state.lane = 1;
  state.targetLane = 1;
  state.playerX = laneX(1);
  state.running = true;
  state.paused = false;
  state.lastTime = performance.now();
  state.gameTime = 0;
  state.speed = 340;
  state.spawnTimer = 250;
  state.objects = [];
  state.particles = [];
  state.roadOffset = 0;
  state.swipeStart = null;
  pauseButton.textContent = "Pause";
  startOverlay.classList.add("hidden");
  updateHud();
  requestAnimationFrame(loop);
}

function endGame() {
  state.running = false;
  state.paused = false;
  state.best = Math.max(state.best, Math.floor(state.score));
  localStorage.setItem("kuromi-city-run-best", String(state.best));
  updateHud();
  startOverlay.classList.remove("hidden");
  startOverlay.querySelector("h1").textContent = "Game Over";
  startOverlay.querySelector("p").textContent = `Coins: ${state.coins}. Score: ${Math.floor(state.score)}. Dodge the bins and grab a bigger run.`;
  startButton.textContent = "Play Again";
}

function moveLane(direction) {
  if (!state.running || state.paused) return;
  state.targetLane = Math.max(0, Math.min(2, state.targetLane + direction));
}

function spawnObject() {
  const last = state.objects[state.objects.length - 1];
  const blockedLane = Math.floor(rand(0, 3));
  const coinLane = Math.floor(rand(0, 3));
  const makeTrash = Math.random() < 0.42;
  const baseY = -70 - rand(0, 50);

  if (makeTrash) {
    state.objects.push({
      id: generateId(),
      type: "trash",
      lane: blockedLane,
      y: baseY,
      hit: false,
    });
  }

  if (!last || Math.abs(last.y - baseY) > 38 || Math.random() > 0.45) {
    state.objects.push({
      id: generateId(),
      type: "coin",
      lane: makeTrash && coinLane === blockedLane ? (coinLane + 1) % 3 : coinLane,
      y: baseY - rand(28, 92),
      hit: false,
      bob: rand(0, Math.PI * 2),
    });
  }
}

function addBurst(x, y, color, count) {
  for (let i = 0; i < count; i += 1) {
    state.particles.push({
      x,
      y,
      vx: rand(-4.5, 4.5),
      vy: rand(-6, 2),
      size: rand(3, 8),
      life: rand(350, 760),
      color,
    });
  }
}

function playerBounds() {
  const { rect } = roadMetrics();
  const y = rect.height * 0.78;
  const size = Math.min(86, Math.max(58, rect.width * 0.12));
  return { x: state.playerX, y, width: size * 0.76, height: size };
}

function objectBounds(item) {
  const p = perspective(item.y);
  const size = (item.type === "trash" ? 54 : 34) * (0.45 + p * 0.85);
  return { x: laneX(item.lane, item.y), y: item.y, width: size, height: size };
}

function overlaps(a, b) {
  return Math.abs(a.x - b.x) < (a.width + b.width) * 0.42 && Math.abs(a.y - b.y) < (a.height + b.height) * 0.42;
}

function update(dt) {
  const seconds = dt / 1000;
  const { rect } = roadMetrics();
  state.gameTime += dt;
  state.speed = 340 + Math.min(250, state.gameTime / 110);
  state.score += seconds * 12 + seconds * state.coins * 0.35;
  state.roadOffset = (state.roadOffset + state.speed * seconds) % 88;
  state.spawnTimer -= dt;

  if (state.spawnTimer <= 0) {
    spawnObject();
    state.spawnTimer = Math.max(380, 820 - state.gameTime / 120);
  }

  state.lane += (state.targetLane - state.lane) * Math.min(1, seconds * 14);
  state.playerX += (laneX(state.targetLane) - state.playerX) * Math.min(1, seconds * 12);

  for (const item of state.objects) {
    item.y += state.speed * seconds * (0.68 + perspective(item.y) * 0.8);
    if (item.type === "coin") item.bob += seconds * 8;
  }

  const player = playerBounds();
  for (const item of state.objects) {
    if (item.hit) continue;
    const bounds = objectBounds(item);
    if (!overlaps(player, bounds)) continue;

    item.hit = true;
    if (item.type === "coin") {
      state.coins += 1;
      state.score += 50;
      addBurst(bounds.x, bounds.y, "#ffd257", 14);
      showToast("+1 Coin");
    } else {
      state.lives -= 1;
      addBurst(bounds.x, bounds.y, "#ff5b6b", 24);
      showToast("Ouch!");
      if (state.lives <= 0) endGame();
    }
    updateHud();
  }

  state.objects = state.objects.filter((item) => !item.hit && item.y < rect.height + 120);
  state.particles = state.particles.filter((particle) => particle.life > 0);
}

function drawCity(width, height) {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#2b2240");
  sky.addColorStop(0.55, "#171a27");
  sky.addColorStop(1, "#10121a");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "rgba(255, 210, 87, 0.85)";
  ctx.beginPath();
  ctx.arc(width * 0.77, height * 0.13, 30, 0, Math.PI * 2);
  ctx.fill();

  for (let side = 0; side < 2; side += 1) {
    const fromLeft = side === 0;
    for (let i = 0; i < 7; i += 1) {
      const buildingWidth = 58 + ((i * 29) % 70);
      const x = fromLeft ? i * 88 - 20 : width - i * 92 - buildingWidth + 24;
      const h = height * (0.25 + ((i * 17) % 24) / 100);
      ctx.fillStyle = i % 2 ? "#242739" : "#202334";
      ctx.fillRect(x, height * 0.34 - h * 0.28, buildingWidth, h);
      ctx.fillStyle = "rgba(98, 243, 211, 0.45)";
      for (let wy = height * 0.2; wy < height * 0.53; wy += 30) {
        for (let wx = x + 12; wx < x + buildingWidth - 10; wx += 24) {
          ctx.fillRect(wx, wy, 9, 13);
        }
      }
    }
  }
}

function drawRoad(width, height) {
  const { horizon, bottomY, center, bottomWidth, topWidth } = roadMetrics();
  const roadGradient = ctx.createLinearGradient(0, horizon, 0, bottomY);
  roadGradient.addColorStop(0, "#3b3648");
  roadGradient.addColorStop(1, "#242330");
  ctx.fillStyle = roadGradient;
  ctx.beginPath();
  ctx.moveTo(center - topWidth / 2, horizon);
  ctx.lineTo(center + topWidth / 2, horizon);
  ctx.lineTo(center + bottomWidth / 2, bottomY);
  ctx.lineTo(center - bottomWidth / 2, bottomY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 3;
  for (let divider = 1; divider <= 2; divider += 1) {
    for (let y = horizon + state.roadOffset - 88; y < height; y += 88) {
      const p1 = perspective(y);
      const p2 = perspective(y + 42);
      const w1 = topWidth + (bottomWidth - topWidth) * p1;
      const w2 = topWidth + (bottomWidth - topWidth) * p2;
      const x1 = center - w1 / 2 + (w1 / 3) * divider;
      const x2 = center - w2 / 2 + (w2 / 3) * divider;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y + 42);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "rgba(255, 124, 200, 0.55)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(center - topWidth / 2, horizon);
  ctx.lineTo(center - bottomWidth / 2, bottomY);
  ctx.moveTo(center + topWidth / 2, horizon);
  ctx.lineTo(center + bottomWidth / 2, bottomY);
  ctx.stroke();
}

function drawCoin(item) {
  const { x, y, width } = objectBounds(item);
  const bob = Math.sin(item.bob) * width * 0.12;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = "#ffd257";
  ctx.strokeStyle = "#fff3a1";
  ctx.lineWidth = Math.max(2, width * 0.08);
  ctx.beginPath();
  ctx.ellipse(0, 0, width * 0.45, width * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#b67618";
  ctx.font = `${Math.max(12, width * 0.56)}px Arial`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("$", 0, 1);
  ctx.restore();
}

function drawTrash(item) {
  const { x, y, width, height } = objectBounds(item);
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#53606d";
  ctx.strokeStyle = "#9ba7b4";
  ctx.lineWidth = Math.max(2, width * 0.06);
  ctx.fillRect(-width * 0.42, -height * 0.32, width * 0.84, height * 0.68);
  ctx.strokeRect(-width * 0.42, -height * 0.32, width * 0.84, height * 0.68);
  ctx.fillStyle = "#3c4450";
  ctx.fillRect(-width * 0.52, -height * 0.45, width * 1.04, height * 0.16);
  ctx.fillStyle = "#ff5b6b";
  ctx.fillRect(-width * 0.13, -height * 0.55, width * 0.26, height * 0.1);
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * width * 0.18, -height * 0.22);
    ctx.lineTo(i * width * 0.18, height * 0.22);
    ctx.stroke();
  }
  ctx.restore();
}

function drawKuromi() {
  const { x, y, width, height } = playerBounds();
  const bounce = Math.sin(state.gameTime / 115) * 4;
  const s = height / 92;
  ctx.save();
  ctx.translate(x, y + bounce);
  ctx.scale(s, s);

  ctx.fillStyle = "rgba(0,0,0,0.24)";
  ctx.beginPath();
  ctx.ellipse(0, 48, 34, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1f1d29";
  ctx.beginPath();
  ctx.moveTo(-30, -30);
  ctx.lineTo(-50, -70);
  ctx.lineTo(-22, -52);
  ctx.lineTo(0, -60);
  ctx.lineTo(22, -52);
  ctx.lineTo(50, -70);
  ctx.lineTo(30, -30);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ff7cc8";
  ctx.beginPath();
  ctx.arc(0, -38, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fff7fb";
  ctx.beginPath();
  ctx.ellipse(0, -16, 32, 34, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1d1a24";
  ctx.beginPath();
  ctx.arc(-12, -20, 4.2, 0, Math.PI * 2);
  ctx.arc(12, -20, 4.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#1d1a24";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-5, -9);
  ctx.quadraticCurveTo(0, -5, 5, -9);
  ctx.stroke();

  ctx.fillStyle = "#2b2436";
  ctx.beginPath();
  ctx.ellipse(0, 26, (width * 0.42) / s, 25, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#fff7fb";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-18, 16);
  ctx.lineTo(-31, 34);
  ctx.moveTo(18, 16);
  ctx.lineTo(31, 34);
  ctx.stroke();
  ctx.restore();
}

function drawParticles(dt) {
  for (const particle of state.particles) {
    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.vy += 0.18;
    particle.life -= dt;
    ctx.globalAlpha = Math.max(0, particle.life / 760);
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function draw(dt) {
  const rect = canvas.getBoundingClientRect();
  drawCity(rect.width, rect.height);
  drawRoad(rect.width, rect.height);
  [...state.objects]
    .sort((a, b) => a.y - b.y)
    .forEach((item) => {
      if (item.type === "coin") drawCoin(item);
      else drawTrash(item);
    });
  drawKuromi();
  drawParticles(dt);
}

function loop(time) {
  if (!state.running) return;
  const dt = Math.min(40, time - state.lastTime);
  state.lastTime = time;
  if (!state.paused) update(dt);
  draw(dt);
  requestAnimationFrame(loop);
}

function togglePause() {
  if (!state.running) return;
  state.paused = !state.paused;
  pauseButton.textContent = state.paused ? "Resume" : "Pause";
  showToast(state.paused ? "Paused" : "Go!");
}

canvas.addEventListener("pointerdown", (event) => {
  state.swipeStart = { x: event.clientX, y: event.clientY };
});

canvas.addEventListener("pointerup", (event) => {
  if (!state.swipeStart) return;
  const dx = event.clientX - state.swipeStart.x;
  if (Math.abs(dx) > 28) moveLane(dx > 0 ? 1 : -1);
  state.swipeStart = null;
});

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") moveLane(-1);
  if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") moveLane(1);
  if (event.key === " " || event.key.toLowerCase() === "p") togglePause();
});

startButton.addEventListener("click", () => {
  startOverlay.querySelector("h1").textContent = "Kuromi City Run";
  resetGame();
});
restartButton.addEventListener("click", resetGame);
pauseButton.addEventListener("click", togglePause);
leftButton.addEventListener("click", () => moveLane(-1));
rightButton.addEventListener("click", () => moveLane(1));
window.addEventListener("resize", resizeCanvas);

resizeCanvas();
updateHud();
draw(0);
        
