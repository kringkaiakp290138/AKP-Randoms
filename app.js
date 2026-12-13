/* ============================================================================
   1. ตั้งค่า FIREBASE REALTIME DATABASE
   - ตั้งค่าการเชื่อมต่อจาก Firebase Console
   ============================================================================ */
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyCxb7Rf3L5fMfBya96htxFAjCqFDkudo68",
  authDomain: "random-akp.firebaseapp.com",
  databaseURL: "https://random-akp-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "random-akp",
  storageBucket: "random-akp.firebasestorage.app",
  messagingSenderId: "80115163027",
  appId: "1:80115163027:web:9c6aede0a0760a2f2e5266"
};

const STORAGE_KEYS = {
  DATA: "classshow_randomizer_data_v1"
};

const WHEEL_COLORS = [
  "#7B73F2", "#FF8A5B", "#38BDF8", "#2CC884",
  "#FF6B8B", "#FBBF24", "#A78BFA", "#2DD4BF"
];

const PLUSH_ICONS = ["🧸", "🐰", "🐼", "🐱", "🐶", "🦊", "🐸", "🐵", "🦄", "🐥", "🐙", "🦁"];

/* ============================================================================
   2. ระบบเสียงเอฟเฟกต์ (Web Audio API — ไม่ต้องโหลดไฟล์เสียงภายนอก)
   ============================================================================ */
const SoundFX = {
  ctx: null,
  enabled: true,

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  },

  tone(freq, duration = 0.08, type = "triangle", volume = 0.16, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  },

  tick(pitch = 780) {
    this.tone(pitch, 0.045, "triangle", 0.14);
  },

  flip() {
    this.tone(420, 0.06, "sine", 0.14, 0);
    this.tone(680, 0.08, "triangle", 0.14, 0.05);
  },

  coin() {
    this.tone(988, 0.09, "square", 0.12, 0);
    this.tone(1319, 0.22, "square", 0.12, 0.09);
  },

  clawGrab() {
    this.tone(240, 0.12, "sawtooth", 0.1, 0);
    this.tone(360, 0.14, "triangle", 0.12, 0.1);
  },

  fakeout() {
    this.tone(620, 0.1, "sawtooth", 0.14, 0);
    this.tone(490, 0.12, "sawtooth", 0.14, 0.09);
    this.tone(740, 0.18, "triangle", 0.16, 0.2);
  },

  countdown(go = false) {
    if (go) {
      this.tone(880, 0.16, "sawtooth", 0.18, 0);
      this.tone(1175, 0.34, "triangle", 0.2, 0.12);
    } else {
      this.tone(523, 0.18, "sine", 0.18, 0);
    }
  },

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => this.tone(n, 0.22, "triangle", 0.18, idx * 0.1));
    this.tone(1046.5, 0.55, "sawtooth", 0.14, 0.42);
    this.cheerBurst();
  },

  cheerBurst() {
    const ctx = this.ensure();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * 0.75);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.6));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1150;
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, ctx.currentTime + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(ctx.currentTime + 0.15);
  }
};

/* ============================================================================
   3. สถานะหลักของแอป & การเชื่อมโยง FIREBASE REALTIME DATABASE
   ============================================================================ */
const state = {
  classrooms: {},
  activeClassId: null,
  activeMode: "wheel",
  noRepeat: true,
  drawCount: 1,
  isBusy: false,
  isTvFullscreen: false,
  deferredInstallPrompt: null,
  db: null,
  isFirebaseOnline: false,

  // โหมดวงล้อ
  wheelRotation: 0,
  wheelUnequal: false,
  wheelFakeout: false,
  wheelWeights: {},

  // โหมดเปิดป้าย
  cardOrder: [],

  // โหมดตู้คีบ
  clawDolls: [],
  clawX: 410,
  clawY: 66,
  clawOpen: 0.7,
  clawCarried: [],
  clawAnimId: null,

  // โหมดแข่งขัน
  raceTheme: "duck",
  racers: [],
  raceAnimId: null,

  // โหมดกล้อง AI
  camStream: null,
  camFacing: "environment",
  camModelType: "blazeface",
  camModels: { blazeface: null, "coco-ssd": null },
  camDetections: [],
  camRunning: false,
  camLockedIndices: [],
  camLoopId: null
};

const dom = {};

function cacheDom() {
  const ids = [
    "btn-toggle-sidebar", "db-status", "db-status-text", "btn-install-app", "btn-sound", "btn-fullscreen",
    "sidebar", "class-select", "btn-add-class", "btn-rename-class", "btn-delete-class",
    "student-textarea", "btn-save-students", "stat-total", "stat-remaining", "stat-picked",
    "toggle-no-repeat", "draw-count", "btn-reset-picked", "picked-chips",
    "wheel-canvas", "btn-spin-wheel", "wheel-status",
    "toggle-wheel-unequal", "toggle-wheel-fakeout", "btn-randomize-slices",
    "btn-shuffle-cards", "btn-auto-flip", "cards-grid",
    "claw-canvas", "btn-start-claw", "claw-status",
    "race-theme-select", "btn-start-race", "race-countdown", "race-leader-bar", "race-canvas-wrap", "race-canvas",
    "camera-model-select", "btn-cam-start", "btn-cam-switch", "btn-cam-pick", "btn-cam-stop",
    "camera-status", "camera-video", "camera-canvas",
    "winner-modal", "winner-list", "winner-snapshot-wrap", "winner-snapshot", "btn-close-winner",
    "tv-floating-bar", "btn-tv-mode-toggle", "tv-mode-menu", "btn-tv-exit",
    "install-modal", "install-steps", "btn-close-install"
  ];
  ids.forEach((id) => {
    dom[id] = document.getElementById(id);
  });
}

function createSampleData() {
  const roomId = "room_sample_1";
  return {
    classrooms: {
      [roomId]: {
        name: "ม.1/1 (ตัวอย่าง)",
        students: [
          "กานต์", "ข้าวปั้น", "ต้นกล้า", "น้ำฝน",
          "ภูมิ", "มะลิ", "วิน", "ใบบัว",
          "ออมสิน", "เจเจ", "แพรวา", "ภูผา"
        ],
        picked: []
      }
    },
    activeClassId: roomId
  };
}

function getFirebaseConfig() {
  if (DEFAULT_FIREBASE_CONFIG.apiKey && DEFAULT_FIREBASE_CONFIG.databaseURL) {
    return DEFAULT_FIREBASE_CONFIG;
  }
  return null;
}

function updateDbStatusUI(online, text) {
  state.isFirebaseOnline = online;
  dom["db-status"].classList.toggle("online", online);
  dom["db-status"].classList.toggle("offline", !online);
  dom["db-status-text"].textContent = text;
}

function initStorageAndFirebase() {
  // โหลดจาก LocalStorage ก่อนเพื่อให้เปิดใช้ได้ทันที
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.DATA) || "null");
    if (raw && raw.classrooms && Object.keys(raw.classrooms).length > 0) {
      state.classrooms = raw.classrooms;
      state.activeClassId = raw.activeClassId || Object.keys(raw.classrooms)[0];
    } else {
      const sample = createSampleData();
      state.classrooms = sample.classrooms;
      state.activeClassId = sample.activeClassId;
    }
  } catch (_) {
    const sample = createSampleData();
    state.classrooms = sample.classrooms;
    state.activeClassId = sample.activeClassId;
  }

  const fbConfig = getFirebaseConfig();
  if (!fbConfig) {
    updateDbStatusUI(false, "โหมดออฟไลน์");
    renderAll();
    return;
  }

  if (typeof firebase === "undefined") {
    updateDbStatusUI(false, "โหมดออฟไลน์ (ใช้งานข้อมูลในเครื่อง)");
    renderAll();
    return;
  }

  try {
    if (!firebase.apps.length) {
      firebase.initializeApp(fbConfig);
    }
    state.db = firebase.database();
    updateDbStatusUI(true, "กำลังเชื่อม Firebase RTDB...");

    state.db.ref(".info/connected").on("value", (snap) => {
      if (snap.val() === true) {
        updateDbStatusUI(true, "Firebase RTDB: เชื่อมต่อแล้ว");
      } else {
        updateDbStatusUI(false, "Firebase: รอการเชื่อมต่อ...");
      }
    });

    state.db.ref("classrooms").on("value", (snapshot) => {
      const val = snapshot.val();
      if (val && Object.keys(val).length > 0) {
        // แปลงให้ทุกห้องมี students และ picked เป็น Array เสมอ
        const normalized = {};
        Object.keys(val).forEach((id) => {
          const r = val[id] || {};
          normalized[id] = {
            name: r.name || "ห้องเรียน",
            students: Array.isArray(r.students) ? r.students.filter(Boolean) : [],
            picked: Array.isArray(r.picked) ? r.picked.filter(Boolean) : []
          };
        });
        state.classrooms = normalized;
        if (!state.classrooms[state.activeClassId]) {
          state.activeClassId = Object.keys(state.classrooms)[0];
        }
        saveToLocalOnly();
        renderAll();
      } else {
        // ยังไม่มีข้อมูลบน Firebase — อัปโหลดข้อมูลเริ่มต้นขึ้นไป
        persistData();
      }
    });
  } catch (err) {
    console.error("Firebase Init Error:", err);
    updateDbStatusUI(false, "เชื่อมต่อ Firebase ไม่สำเร็จ (ตรวจค่า Config)");
    renderAll();
  }
}

function saveToLocalOnly() {
  localStorage.setItem(
    STORAGE_KEYS.DATA,
    JSON.stringify({
      classrooms: state.classrooms,
      activeClassId: state.activeClassId
    })
  );
}

function persistData() {
  saveToLocalOnly();
  if (state.db) {
    state.db.ref("classrooms").set(state.classrooms).catch((err) => {
      console.error("Firebase Write Error:", err);
    });
  }
}

/* ============================================================================
   4. จัดการห้องเรียนและรายชื่อ
   ============================================================================ */
function getActiveClass() {
  if (!state.activeClassId || !state.classrooms[state.activeClassId]) {
    const keys = Object.keys(state.classrooms);
    state.activeClassId = keys[0] || null;
  }
  return state.activeClassId ? state.classrooms[state.activeClassId] : null;
}

function getEligiblePool() {
  const cls = getActiveClass();
  if (!cls) return [];
  if (!state.noRepeat) return [...cls.students];
  const pickedSet = new Set(cls.picked || []);
  return cls.students.filter((name) => !pickedSet.has(name));
}

function markPicked(names) {
  if (!state.noRepeat) return;
  const cls = getActiveClass();
  if (!cls) return;
  const set = new Set(cls.picked || []);
  names.forEach((n) => set.add(n));
  cls.picked = Array.from(set);
  persistData();
  renderSidebarStats();
}

function renderSidebar() {
  const select = dom["class-select"];
  select.innerHTML = "";
  Object.entries(state.classrooms).forEach(([id, cls]) => {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = `${cls.name} (${cls.students.length} คน)`;
    if (id === state.activeClassId) opt.selected = true;
    select.appendChild(opt);
  });

  const active = getActiveClass();
  dom["student-textarea"].value = active ? active.students.join("\n") : "";
  renderSidebarStats();
}

function renderSidebarStats() {
  const active = getActiveClass();
  const total = active ? active.students.length : 0;
  const pickedList = active ? active.picked || [] : [];
  const pool = getEligiblePool();

  dom["stat-total"].textContent = total;
  dom["stat-remaining"].textContent = pool.length;
  dom["stat-picked"].textContent = pickedList.length;

  dom["picked-chips"].innerHTML = "";
  if (pickedList.length === 0) {
    dom["picked-chips"].innerHTML = `<span style="color:#8d94b2;font-size:0.82rem;">ยังไม่มีรายชื่อที่ถูกสุ่ม</span>`;
  } else {
    pickedList.forEach((name) => {
      const span = document.createElement("span");
      span.className = "chip";
      span.textContent = name;
      dom["picked-chips"].appendChild(span);
    });
  }
}

function renderAll() {
  renderSidebar();
  drawWheel();
  buildCardsGrid(false);
  initClawScene();
  initRaceScene();
}

function showWinnerModal(names, snapshots = null) {
  const nameList = Array.isArray(names) ? names.filter(Boolean) : [];
  dom["winner-list"].innerHTML = "";
  if (nameList.length > 0) {
    nameList.forEach((name, idx) => {
      const div = document.createElement("div");
      div.className = "winner-badge";
      div.textContent = nameList.length > 1 ? `อันดับ ${idx + 1}: ${name}` : name;
      dom["winner-list"].appendChild(div);
    });
    dom["winner-list"].classList.remove("hidden");
  } else {
    dom["winner-list"].classList.add("hidden");
  }

  const snapshotList = Array.isArray(snapshots)
    ? snapshots.filter(Boolean)
    : snapshots
      ? [snapshots]
      : [];

  const wrap = dom["winner-snapshot-wrap"];
  wrap.innerHTML = "";
  wrap.classList.remove("single-crop", "multi-crop");

  if (snapshotList.length > 0) {
    wrap.classList.add(snapshotList.length > 1 ? "multi-crop" : "single-crop");
    snapshotList.forEach((src, idx) => {
      const img = document.createElement("img");
      img.src = src;
      img.alt = `ภาพผู้โชคดีจากกล้อง AI คนที่ ${idx + 1}`;
      wrap.appendChild(img);
    });
    wrap.classList.remove("hidden");
  } else {
    wrap.classList.add("hidden");
  }

  dom["winner-modal"].classList.remove("hidden");
  SoundFX.win();
}

function checkPoolBeforeDraw() {
  const pool = getEligiblePool();
  if (pool.length === 0) {
    alert("ไม่มีรายชื่อคงเหลือให้สุ่มแล้วครับ กรุณากด 'รีเซ็ตชื่อที่สุ่มแล้ว' หรือเพิ่มรายชื่อนักเรียน");
    return null;
  }
  const requested = Math.max(1, parseInt(dom["draw-count"].value, 10) || 1);
  state.drawCount = requested;
  const actualCount = Math.min(requested, pool.length);
  return { pool, actualCount };
}

function pickRandomUnique(pool, count) {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

/* ============================================================================
   5. โหมด 1: วงล้อ (WHEEL OF FORTUNE)
   - รองรับองศาช่องไม่เท่ากัน (สุ่มอัตโนมัติ) และแบบหลอก (ทำท่าหยุดแล้วถอยหลังกลับ)
   - สามารถติ๊กใช้งานร่วมกันได้
   ============================================================================ */
function randomizeWheelWeights(pool = getEligiblePool()) {
  const nextWeights = {};
  pool.forEach((name) => {
    nextWeights[name] = Math.pow(Math.random(), 1.7) * 3.8 + 0.2;
  });
  state.wheelWeights = nextWeights;
}

function getWheelSlices(pool) {
  const n = pool.length;
  const twoPi = Math.PI * 2;
  if (n === 0) return [];

  if (!state.wheelUnequal || n === 1) {
    const arc = twoPi / n;
    return pool.map((name, i) => ({
      name,
      start: i * arc,
      end: i === n - 1 ? twoPi : (i + 1) * arc,
      angle: arc
    }));
  }

  // สร้างน้ำหนักสุ่มให้รายชื่อใหม่ที่ยังไม่มีน้ำหนัก
  const rawWeights = pool.map((name) => {
    if (typeof state.wheelWeights[name] !== "number") {
      state.wheelWeights[name] = Math.pow(Math.random(), 1.7) * 3.8 + 0.2;
    }
    return state.wheelWeights[name];
  });

  const totalWeight = rawWeights.reduce((sum, w) => sum + w, 0) || n;
  const minAngle = Math.min(twoPi / (n * 2.8), 0.11);
  const remainingAngle = twoPi - n * minAngle;

  const slices = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const angle = minAngle + remainingAngle * (rawWeights[i] / totalWeight);
    const end = i === n - 1 ? twoPi : acc + angle;
    slices.push({ name: pool[i], start: acc, end, angle: end - acc });
    acc = end;
  }
  return slices;
}

function drawWheel(highlightName = null, poolOverride = null) {
  const canvas = dom["wheel-canvas"];
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.min(cx, cy) - 12;
  const wheelR = outerR - 18;

  ctx.clearRect(0, 0, w, h);

  // ขอบวงล้อสไตล์พาสเทลโมเดิร์น + จุดไข่มุก
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  const rimGrad = ctx.createLinearGradient(0, 0, w, h);
  rimGrad.addColorStop(0, "#635ee8");
  rimGrad.addColorStop(0.55, "#9688f7");
  rimGrad.addColorStop(1, "#ff8e6b");
  ctx.fillStyle = rimGrad;
  ctx.fill();

  const bulbCount = 24;
  for (let i = 0; i < bulbCount; i++) {
    const angle = (i / bulbCount) * Math.PI * 2;
    const bx = cx + Math.cos(angle) * (outerR - 9);
    const by = cy + Math.sin(angle) * (outerR - 9);
    ctx.beginPath();
    ctx.arc(bx, by, 4, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? "rgba(255, 255, 255, 0.95)" : "rgba(255, 241, 224, 0.72)";
    ctx.fill();
  }

  const pool = poolOverride || getEligiblePool();
  if (pool.length === 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
    ctx.fillStyle = "#f2f1fc";
    ctx.fill();
    ctx.fillStyle = "#5f5ce6";
    ctx.font = "700 24px Kanit";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ไม่มีรายชื่อคงเหลือ", cx, cy);
    return;
  }

  const slices = getWheelSlices(pool);
  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i];
    const start = state.wheelRotation + slice.start;
    const end = state.wheelRotation + slice.end;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, wheelR, start, end);
    ctx.closePath();

    const baseColor = WHEEL_COLORS[i % WHEEL_COLORS.length];
    ctx.fillStyle = highlightName && slice.name === highlightName ? "#ffffff" : baseColor;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
    ctx.stroke();

    // ข้อความชื่อนักเรียน (ปรับขนาดตัวอักษรให้เหมาะกับความกว้างแต่ละช่อง)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(start + slice.angle / 2);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    const fontSize = state.wheelUnequal
      ? Math.max(10, Math.min(22, Math.floor(slice.angle * wheelR * 0.28)))
      : Math.max(11, Math.min(22, Math.floor(290 / pool.length)));
    ctx.font = `700 ${fontSize}px Kanit`;
    const isLightBg = baseColor === "#FBBF24" || baseColor === "#2DD4BF" || (highlightName && slice.name === highlightName);
    ctx.fillStyle = isLightBg ? "#1f243d" : "#ffffff";

    const label = slice.name.length > 15 ? slice.name.slice(0, 14) + "…" : slice.name;
    ctx.fillText(label, wheelR - 14, 0);
    ctx.restore();
  }

  // ดุมกลางวงล้อ
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#635ee8";
  ctx.stroke();

  ctx.fillStyle = "#5f5ce6";
  ctx.font = "800 17px Plus Jakarta Sans, Kanit";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SPIN", cx, cy + 1);
}

function getWheelIndexAtTop(slices, rotation) {
  const twoPi = Math.PI * 2;
  const pointerAngle = (((3 * Math.PI) / 2 - rotation) % twoPi + twoPi) % twoPi;
  for (let i = 0; i < slices.length; i++) {
    if (pointerAngle >= slices[i].start && pointerAngle < slices[i].end) {
      return i;
    }
  }
  return slices.length - 1;
}

function animateWheelSegment(slices, pool, fromRot, toRot, durationMs, easingFn, tickBasePitch = 680) {
  return new Promise((resolve) => {
    const startTime = performance.now();
    let lastIdx = getWheelIndexAtTop(slices, fromRot);

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const progress = easingFn(t);
      state.wheelRotation = fromRot + (toRot - fromRot) * progress;

      const currentIdx = getWheelIndexAtTop(slices, state.wheelRotation);
      if (currentIdx !== lastIdx) {
        SoundFX.tick(tickBasePitch + (1 - t) * 240);
        lastIdx = currentIdx;
      }

      drawWheel(null, pool);

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }

    requestAnimationFrame(frame);
  });
}

async function spinSingleRound(pool, durationMs) {
  const slices = getWheelSlices(pool);
  const startRot = state.wheelRotation;
  const extraSpins = (5 + Math.random() * 4) * Math.PI * 2;
  const targetRot = startRot + extraSpins;

  const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
  await animateWheelSegment(slices, pool, startRot, targetRot, durationMs, easeOutQuart, 680);

  // โหมดแบบหลอก: ทำท่าจะหยุดแล้วหมุนถอยหลังกลับ
  if (state.wheelFakeout && pool.length > 1) {
    const fakeIdx = getWheelIndexAtTop(slices, state.wheelRotation);
    dom["wheel-status"].textContent = `เกือบหยุดที่ "${pool[fakeIdx]}"... เอ๊ะ?!`;
    await sleep(420 + Math.random() * 200);

    SoundFX.fakeout();
    dom["wheel-status"].textContent = "🎭 อ๊ะ! วงล้อหมุนถอยหลังกลับแล้ว!";

    const reverseFrom = state.wheelRotation;
    const reverseSpan = (0.45 + Math.random() * 0.95) * Math.PI * 2;
    const reverseTo = reverseFrom - reverseSpan;
    const reverseDuration = 1800 + Math.random() * 600;

    // เร่งออกตัวถอยหลังเล็กน้อยแล้วค่อยๆ ชะลอหยุดอย่างนุ่มนวล
    const easeReverse = (t) => (t < 0.2 ? (4.8 / 0.704) * t * t : 1 - Math.pow(1 - t, 3) / 0.704);
    await animateWheelSegment(slices, pool, reverseFrom, reverseTo, reverseDuration, easeReverse, 540);
  }

  const winnerIndex = getWheelIndexAtTop(slices, state.wheelRotation);
  const winnerName = pool[winnerIndex];
  drawWheel(winnerName, pool);
  return winnerName;
}

function setWheelControlsDisabled(disabled) {
  dom["btn-spin-wheel"].disabled = disabled;
  dom["toggle-wheel-unequal"].disabled = disabled;
  dom["toggle-wheel-fakeout"].disabled = disabled;
  dom["btn-randomize-slices"].disabled = disabled;
}

async function handleSpinWheel() {
  if (state.isBusy) return;
  const check = checkPoolBeforeDraw();
  if (!check) return;

  state.isBusy = true;
  setWheelControlsDisabled(true);

  const winners = [];
  for (let round = 0; round < check.actualCount; round++) {
    const currentPool = getEligiblePool().filter((n) => !winners.includes(n));
    if (currentPool.length === 0) break;

    dom["wheel-status"].textContent =
      check.actualCount > 1
        ? `กำลังหมุนสุ่มคนที่ ${round + 1} / ${check.actualCount}...`
        : "กำลังหมุนวงล้อ...";

    const dur = round === 0 ? 3800 : Math.max(1200, 2000 - round * 120);
    const chosen = await spinSingleRound(currentPool, dur);
    winners.push(chosen);

    if (round < check.actualCount - 1) {
      dom["wheel-status"].textContent = `ได้คนที่ ${round + 1}: ${chosen} — เตรียมหมุนต่อ!`;
      SoundFX.flip();
      await sleep(750);
    }
  }

  markPicked(winners);
  drawWheel();
  dom["wheel-status"].textContent = `ผลล่าสุด: ${winners.join(", ")}`;
  showWinnerModal(winners);

  state.isBusy = false;
  setWheelControlsDisabled(false);
}

/* ============================================================================
   6. โหมด 2: เปิดป้าย (CARD FLIP)
   ============================================================================ */
function buildCardsGrid(shouldShuffle = false) {
  const cls = getActiveClass();
  const grid = dom["cards-grid"];
  grid.innerHTML = "";
  if (!cls || cls.students.length === 0) {
    grid.innerHTML = `<div style="color:#8d94b2;">ยังไม่มีรายชื่อนักเรียนในห้องนี้</div>`;
    return;
  }

  const pickedSet = new Set(cls.picked || []);
  const students = [...cls.students];

  if (shouldShuffle || state.cardOrder.length !== students.length || !students.every((s) => state.cardOrder.includes(s))) {
    state.cardOrder = pickRandomUnique(students, students.length);
  }

  state.cardOrder.forEach((name, idx) => {
    const isUsed = state.noRepeat && pickedSet.has(name);
    const card = document.createElement("div");
    card.className = `flip-card${isUsed ? " flipped used-card" : ""}`;
    card.dataset.name = name;
    card.dataset.index = idx;

    card.innerHTML = `
      <div class="flip-card-inner">
        <div class="flip-card-front">
          <div class="card-num">${idx + 1}</div>
          <div class="card-tag">เปิดป้าย</div>
        </div>
        <div class="flip-card-back">${escapeHtml(name)}</div>
      </div>
    `;

    card.addEventListener("click", () => handleManualCardFlip(card, name));
    grid.appendChild(card);
  });
}

function handleManualCardFlip(cardEl, name) {
  if (state.isBusy) return;
  if (cardEl.classList.contains("flipped")) return;

  SoundFX.flip();
  cardEl.classList.add("flipped");
  markPicked([name]);
  setTimeout(() => {
    showWinnerModal([name]);
    if (state.noRepeat) cardEl.classList.add("used-card");
  }, 550);
}

async function handleAutoFlipCards() {
  if (state.isBusy) return;
  const check = checkPoolBeforeDraw();
  if (!check) return;

  const availableCards = Array.from(dom["cards-grid"].querySelectorAll(".flip-card:not(.flipped)"));
  if (availableCards.length === 0) {
    buildCardsGrid(true);
    return;
  }

  state.isBusy = true;
  dom["btn-auto-flip"].disabled = true;

  const targetCount = Math.min(check.actualCount, availableCards.length);
  const chosenCards = pickRandomUnique(availableCards, targetCount);

  // แอนิเมชันไฟวิ่งสุ่มก่อนเปิดป้าย
  const totalSteps = 18;
  for (let s = 0; s < totalSteps; s++) {
    availableCards.forEach((c) => c.classList.remove("highlight"));
    const randCard = availableCards[Math.floor(Math.random() * availableCards.length)];
    randCard.classList.add("highlight");
    SoundFX.tick(620 + s * 25);
    await sleep(75 + s * 8);
  }
  availableCards.forEach((c) => c.classList.remove("highlight"));

  const winners = [];
  for (const card of chosenCards) {
    card.classList.add("highlight", "flipped");
    SoundFX.flip();
    winners.push(card.dataset.name);
    await sleep(320);
    card.classList.remove("highlight");
  }

  markPicked(winners);
  await sleep(320);
  showWinnerModal(winners);

  if (state.noRepeat) {
    chosenCards.forEach((c) => c.classList.add("used-card"));
  } else {
    setTimeout(() => chosenCards.forEach((c) => c.classList.remove("flipped")), 800);
  }

  state.isBusy = false;
  dom["btn-auto-flip"].disabled = false;
}

/* ============================================================================
   7. โหมด 3: ตู้คีบตุ๊กตา (CLAW MACHINE)
   - แสดงนักเรียนคงเหลือทุกคนรวมในเฟรมเดียวแบบกองตุ๊กตาซ้อนกันเป็นธรรมชาติ ไม่แบ่งช่องและไม่ทับกันสนิท
   ============================================================================ */
function initClawScene(forcedWinners = []) {
  const pool = getEligiblePool();
  const displayNames = [...pool];

  // กรณีมีรายชื่อผู้ชนะระบุมา ให้แน่ใจว่าอยู่ในกองตุ๊กตาเสมอ
  forcedWinners.forEach((w) => {
    if (!displayNames.includes(w)) {
      displayNames.push(w);
    }
  });

  const canvas = dom["claw-canvas"];
  const w = canvas.width;
  const n = displayNames.length;

  const pitLeft = 188;
  const pitRight = w - 42;
  const floorY = 438;
  const pileTopLimit = 165;

  // ปรับขนาดตุ๊กตาตามจำนวนนักเรียนให้พอดีเฟรมเดียวไม่ต้องเลื่อน
  let radius = 29;
  if (n > 36) radius = 19;
  else if (n > 24) radius = 22;
  else if (n > 12) radius = 25;

  const pitBottom = floorY - radius - 10;
  const pitW = pitRight - pitLeft;

  if (n === 0) {
    state.clawDolls = [];
  } else if (n === 1) {
    state.clawDolls = [{
      name: displayNames[0],
      icon: PLUSH_ICONS[0],
      color: WHEEL_COLORS[0],
      x: (pitLeft + pitRight) / 2,
      y: pitBottom,
      r: radius,
      grabbed: false,
      dropped: false
    }];
  } else {
    // สลับลำดับการจัดวางแบบอิสระเป็นกองตุ๊กตาซ้อนชั้นจากพื้นขึ้นไป
    const shuffledIndices = displayNames.map((_, i) => i);
    for (let i = shuffledIndices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledIndices[i], shuffledIndices[j]] = [shuffledIndices[j], shuffledIndices[i]];
    }

    const targetRows = n <= 6 ? 1 : Math.min(6, Math.max(2, Math.ceil(n / 8.5)));
    const perRow = Math.ceil(n / targetRows);
    const rowH = Math.min(
      radius * 2.05,
      Math.max(24, (pitBottom - pileTopLimit) / Math.max(1, targetRows - 1))
    );

    const dolls = shuffledIndices.map((origIdx, slotIdx) => {
      const row = Math.floor(slotIdx / perRow);
      const col = slotIdx % perRow;
      const inRow = Math.min(perRow, n - row * perRow);
      const tx = inRow === 1 ? 0.5 : col / (inRow - 1);
      const inset = Math.min(pitW * 0.14, row * radius * 0.25);
      const rowLeft = pitLeft + inset;
      const rowRight = pitRight - inset;

      let x = rowLeft + tx * Math.max(1, rowRight - rowLeft);
      x += ((row % 2) * 2 - 1) * (radius * 0.35) + (Math.random() - 0.5) * (radius * 0.85);
      let y = pitBottom - row * rowH + (Math.random() - 0.5) * (rowH * 0.38);

      return {
        name: displayNames[origIdx],
        icon: PLUSH_ICONS[origIdx % PLUSH_ICONS.length],
        color: WHEEL_COLORS[origIdx % WHEEL_COLORS.length],
        x: Math.max(pitLeft, Math.min(pitRight, x)),
        y: Math.max(pileTopLimit, Math.min(pitBottom, y)),
        r: radius,
        grabbed: false,
        dropped: false
      };
    });

    // จัดระยะห่างแบบผ่อนคลาย: ยอมให้ขอบซ้อนกันได้เล็กน้อยเหมือนกองตุ๊กตาจริง แต่ไม่ทับกันสนิท
    const minDist = radius * (n <= 24 ? 1.72 : 1.56);
    for (let iter = 0; iter < 45; iter++) {
      for (let i = 0; i < dolls.length; i++) {
        for (let j = i + 1; j < dolls.length; j++) {
          let dx = dolls[j].x - dolls[i].x;
          let dy = dolls[j].y - dolls[i].y;
          let dist = Math.hypot(dx, dy);
          if (dist < 0.001) {
            dx = 1;
            dy = 0.5;
            dist = Math.hypot(dx, dy);
          }
          if (dist < minDist) {
            const push = (minDist - dist) * 0.5;
            const nx = dx / dist;
            const ny = dy / dist;
            dolls[i].x -= nx * push;
            dolls[i].y -= ny * push;
            dolls[j].x += nx * push;
            dolls[j].y += ny * push;
          }
        }
      }
      for (let i = 0; i < dolls.length; i++) {
        dolls[i].x = Math.max(pitLeft, Math.min(pitRight, dolls[i].x));
        dolls[i].y = Math.max(pileTopLimit, Math.min(pitBottom, dolls[i].y));
      }
    }

    // เรียงจากบนลงล่างเพื่อให้ตุ๊กตาด้านหน้าวางซ้อนหน้าตุ๊กตาด้านหลังอย่างเป็นธรรมชาติ
    dolls.sort((a, b) => a.y - b.y);
    state.clawDolls = dolls;
  }

  state.clawX = 410;
  state.clawY = 74;
  state.clawOpen = 0.72;
  state.clawCarried = [];
  drawClawCanvas();
}

function drawClawCanvas() {
  const canvas = dom["claw-canvas"];
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  // พื้นหลังกระจกโล่งสไตล์พาสเทลสว่าง (ไม่แบ่งเส้นช่อง)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, "#ecebff");
  bgGrad.addColorStop(0.62, "#f7f6ff");
  bgGrad.addColorStop(1, "#fff1ea");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // แสงสะท้อนกระจกเฉียงอ่อนๆ ให้ความรู้สึกตู้กระจกใส
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  ctx.beginPath();
  ctx.moveTo(220, 0);
  ctx.lineTo(295, 0);
  ctx.lineTo(205, h);
  ctx.lineTo(130, h);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(570, 0);
  ctx.lineTo(615, 0);
  ctx.lineTo(525, h);
  ctx.lineTo(480, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // ช่องปล่อยตุ๊กตา (Prize Chute) ด้านซ้าย
  ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
  ctx.fillRect(16, 265, 134, 215);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 265, 134, 215);

  ctx.fillStyle = "#0284c7";
  ctx.font = "700 16px Kanit";
  ctx.textAlign = "center";
  ctx.fillText("ช่องรับรางวัล", 83, 294);
  ctx.fillText("⬇", 83, 318);

  // พื้นวางตุ๊กตา
  ctx.fillStyle = "#e4e1fd";
  ctx.fillRect(154, 444, w - 164, 36);
  ctx.strokeStyle = "#7b73f2";
  ctx.lineWidth = 3;
  ctx.strokeRect(154, 444, w - 164, 36);

  // รางด้านบน
  ctx.fillStyle = "#7b73f2";
  ctx.fillRect(20, 22, w - 40, 12);

  // สายเคเบิล & ตัวแขวนขาคีบ
  const cx = state.clawX;
  const cy = state.clawY;

  ctx.fillStyle = "#ff8254";
  ctx.fillRect(cx - 24, 14, 48, 26);

  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, 40);
  ctx.lineTo(cx, cy);
  ctx.stroke();

  if (state.clawDolls.length === 0) {
    ctx.fillStyle = "#5f5ce6";
    ctx.font = "700 22px Kanit";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ไม่มีรายชื่อคงเหลือในตู้คีบ", (154 + w) / 2, h / 2);
  } else {
    // วาดตุ๊กตาที่อยู่ในกองก่อน แล้วค่อยวาดตุ๊กตาที่ถูกคีบอยู่ด้านหน้าสุด
    const inPile = state.clawDolls.filter((d) => !d.dropped && !d.grabbed);
    const carried = state.clawDolls.filter((d) => !d.dropped && d.grabbed);
    inPile.forEach((doll) => drawPlushDoll(ctx, doll));
    carried.forEach((doll) => drawPlushDoll(ctx, doll));
  }

  // วาดขาคีบ (Left & Right Prongs)
  const spread = 14 + state.clawOpen * 32;
  ctx.save();
  ctx.translate(cx, cy);

  ctx.fillStyle = "#5f5ce6";
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // ขาซ้าย
  ctx.beginPath();
  ctx.moveTo(-6, 4);
  ctx.lineTo(-spread, 30);
  ctx.lineTo(-spread * 0.55, 58);
  ctx.stroke();

  // ขาขวา
  ctx.beginPath();
  ctx.moveTo(6, 4);
  ctx.lineTo(spread, 30);
  ctx.lineTo(spread * 0.55, 58);
  ctx.stroke();

  ctx.restore();
}

function drawPlushDoll(ctx, doll) {
  const r = doll.r || 28;
  const iconPx = Math.max(18, Math.round(r * 0.98));
  const tagFontPx = r <= 20 ? 10 : r <= 24 ? 11 : 12;
  const tagH = r <= 20 ? 17 : 20;
  const maxChars = r <= 20 ? 7 : 9;

  ctx.save();
  ctx.translate(doll.x, doll.y);

  // เงาอ่อนใต้ตุ๊กตาให้เห็นมิติซ้อนทับชัดเจน
  ctx.beginPath();
  ctx.arc(0, 3, r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(45, 42, 118, 0.14)";
  ctx.fill();

  // แคปซูล/กรอบสีสด
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = doll.color;
  ctx.fill();
  ctx.lineWidth = doll.grabbed ? 3.5 : 2.5;
  ctx.strokeStyle = doll.grabbed ? "#fbbf24" : "#ffffff";
  ctx.stroke();

  // ไอคอนตุ๊กตา
  ctx.font = `${iconPx}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(doll.icon, 0, -1);

  // ป้ายชื่อใต้ตุ๊กตา
  const label = doll.name.length > maxChars ? doll.name.slice(0, maxChars - 1) + "…" : doll.name;
  ctx.font = `600 ${tagFontPx}px Kanit`;
  const tagW = Math.max(r * 2.1, Math.min(86, ctx.measureText(label).width + 12));
  const tagY = r - Math.round(tagH * 0.42);

  ctx.fillStyle = doll.grabbed ? "#fff7d6" : "rgba(255, 255, 255, 0.96)";
  roundRect(ctx, -tagW / 2, tagY, tagW, tagH, 8);
  ctx.fill();
  ctx.strokeStyle = doll.grabbed ? "#f59e0b" : "#c7c4f7";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = "#1f243d";
  ctx.fillText(label, 0, tagY + tagH / 2 + 0.5);

  ctx.restore();
}

function animateClawTo(targetX, targetY, targetOpen, durationMs, onStep = null) {
  return new Promise((resolve) => {
    const startX = state.clawX;
    const startY = state.clawY;
    const startOpen = state.clawOpen;
    const t0 = performance.now();

    function frame(now) {
      const t = Math.min(1, (now - t0) / durationMs);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      state.clawX = startX + (targetX - startX) * ease;
      state.clawY = startY + (targetY - startY) * ease;
      state.clawOpen = startOpen + (targetOpen - startOpen) * ease;

      if (onStep) onStep(ease);
      drawClawCanvas();

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

async function handleStartClaw() {
  if (state.isBusy) return;
  const check = checkPoolBeforeDraw();
  if (!check) return;

  state.isBusy = true;
  dom["btn-start-claw"].disabled = true;

  const winners = pickRandomUnique(check.pool, check.actualCount);

  // คงตำแหน่งกองตุ๊กตาเดิมที่แสดงอยู่ หากยังตรงกับรายชื่อคงเหลือทั้งหมด (ไม่ต้องสลับกองใหม่ทุกครั้ง)
  const activeDolls = state.clawDolls.filter((d) => !d.dropped);
  const needsRebuild =
    activeDolls.length !== check.pool.length ||
    !check.pool.every((name) => activeDolls.some((d) => d.name === name));
  if (needsRebuild) {
    initClawScene(winners);
  }

  SoundFX.coin();
  dom["claw-status"].textContent = "🪙 หยอดเหรียญแล้ว! ขาคีบกำลังเล็งเป้าหมาย...";

  const targetDolls = state.clawDolls.filter((d) => !d.dropped && winners.includes(d.name));
  const primaryDoll = targetDolls[0] || state.clawDolls[0];
  const grabOffsetY = (primaryDoll.r || 28) + 14;

  // 1. เลื่อนสแกนไปมาสร้างความลุ้น
  await animateClawTo(240, 74, 0.85, 550);
  SoundFX.tick(520);
  await animateClawTo(700, 74, 0.85, 650);
  SoundFX.tick(620);
  await animateClawTo(primaryDoll.x, 74, 0.95, 650);
  SoundFX.tick(760);

  // 2. ปล่อยขาคีบลงไปที่ตุ๊กตา
  dom["claw-status"].textContent = "⬇️ กำลังหย่อนขาคีบลงไปจับตุ๊กตา!";
  await animateClawTo(primaryDoll.x, Math.max(82, primaryDoll.y - grabOffsetY), 1.0, 800);

  // 3. หนีบตุ๊กตา (ถ้าสุ่มหลายคน รวบตุ๊กตาเป้าหมายขึ้นมาพร้อมกัน)
  SoundFX.clawGrab();
  dom["claw-status"].textContent = "✊ หนีบติดแล้ว! กำลังยกขึ้น...";
  targetDolls.forEach((d) => { d.grabbed = true; });

  await animateClawTo(primaryDoll.x, Math.max(82, primaryDoll.y - grabOffsetY), 0.2, 320, () => {
    targetDolls.forEach((d, idx) => {
      const offset = (idx - (targetDolls.length - 1) / 2) * Math.min(26, (d.r || 24) * 1.05);
      d.x = state.clawX + offset;
      d.y = state.clawY + grabOffsetY;
    });
  });

  // 4. ยกขึ้นด้านบน
  await animateClawTo(primaryDoll.x, 82, 0.2, 800, () => {
    targetDolls.forEach((d, idx) => {
      const offset = (idx - (targetDolls.length - 1) / 2) * Math.min(24, (d.r || 24));
      d.x = state.clawX + offset;
      d.y = state.clawY + grabOffsetY;
    });
  });

  // 5. พาไปเหนือช่องรับรางวัลด้านซ้าย
  dom["claw-status"].textContent = "➡️ กำลังพามาที่ช่องรับรางวัล...";
  await animateClawTo(83, 82, 0.2, 950, () => {
    targetDolls.forEach((d, idx) => {
      const offset = (idx - (targetDolls.length - 1) / 2) * 18;
      d.x = state.clawX + offset;
      d.y = state.clawY + grabOffsetY;
    });
  });

  // 6. ปล่อยลงช่องรับรางวัล
  await animateClawTo(83, 82, 0.95, 220);
  const startDropY = state.clawY + grabOffsetY;
  await animateClawTo(83, 82, 0.95, 450, (t) => {
    targetDolls.forEach((d) => {
      d.y = startDropY + t * 340;
    });
  });

  targetDolls.forEach((d) => { d.dropped = true; });
  drawClawCanvas();

  markPicked(winners);
  dom["claw-status"].textContent = `🎉 คีบได้: ${winners.join(", ")}`;
  showWinnerModal(winners);

  state.isBusy = false;
  dom["btn-start-claw"].disabled = false;
}

/* ============================================================================
   8. โหมด 4: แข่งขันเข้าเส้นชัย (4 ธีม: เป็ด, รถแข่ง, ม้าแข่ง, จรวดอวกาศ)
   - สนามเปิดแบบอิสระไม่แบ่งลู่ทาง ทุกคนอยู่ในเฟรมเดียวพอดีจอ ไม่ต้องเลื่อน
   - ซ้อนกันได้บางส่วนเวลาเบียดแซง แต่กระจายระยะไม่ทับกันสนิท
   ============================================================================ */
const RACE_THEMES = {
  duck: {
    icon: "🦆",
    bg1: "#0ea5e9",
    bg2: "#0369a1",
    borderColor: "#34d399",
    trail: "〰️",
    flipIcon: true
  },
  car: {
    icon: "🏎️",
    bg1: "#334155",
    bg2: "#1e293b",
    borderColor: "#ef4444",
    trail: "💨",
    flipIcon: true
  },
  horse: {
    icon: "🐎",
    bg1: "#16a34a",
    bg2: "#166534",
    borderColor: "#fef3c7",
    trail: "💨",
    flipIcon: true
  },
  rocket: {
    icon: "🚀",
    bg1: "#1e1b4b",
    bg2: "#0f172a",
    borderColor: "#818cf8",
    trail: "🔥",
    flipIcon: false
  }
};

function initRaceScene() {
  const pool = getEligiblePool();
  const canvas = dom["race-canvas"];
  // ล็อกสัดส่วนเฟรมเดียวคงที่ (2:1) เพื่อให้เห็นผู้เข้าแข่งขันทุกคนพร้อมกันโดยไม่ต้องเลื่อน
  canvas.width = 960;
  canvas.height = 480;

  const n = pool.length;
  const padTop = 36;
  const padBottom = canvas.height - 36;
  const span = padBottom - padTop;

  // กระจายตำแหน่งแนวตั้งทั่วทั้งสนามแบบสุ่มลำดับ โดยคงระยะห่างไม่ให้ทับกันสนิท
  const slots = pool.map((_, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const step = n <= 1 ? 0 : span / (n - 1);
  const maxJitter = Math.min(5, step * 0.18);
  const swayAmp = Math.min(7, Math.max(2, 110 / Math.max(1, n)));

  state.racers = pool.map((name, idx) => {
    const slot = slots[idx];
    const baseY =
      n === 1
        ? canvas.height / 2
        : Math.max(
            padTop,
            Math.min(padBottom, padTop + slot * step + (Math.random() - 0.5) * 2 * maxJitter)
          );
    return {
      name,
      x: 112,
      baseY,
      y: baseY,
      speed: 1.5,
      bobOffset: Math.random() * Math.PI * 2,
      swayAmp,
      swaySpeed: 0.0022 + Math.random() * 0.0022,
      swayPhase: Math.random() * Math.PI * 2,
      tagStagger: n > 14 ? (slot % 2 === 0 ? 0 : 12) : 0,
      finished: false,
      finishRank: null,
      color: WHEEL_COLORS[idx % WHEEL_COLORS.length]
    };
  });

  dom["race-leader-bar"].textContent = `ผู้เข้าแข่งขัน: ${pool.length} คน — พร้อมปล่อยตัว!`;
  drawRaceCanvas(0);
}

function drawRaceCanvas(timeMs) {
  const canvas = dom["race-canvas"];
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const theme = RACE_THEMES[state.raceTheme] || RACE_THEMES.duck;
  const finishX = w - 80;
  const startLineX = 128;

  // พื้นหลังสนามเปิดกว้าง (ไม่แบ่งลู่ทาง)
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, theme.bg1);
  bg.addColorStop(1, theme.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // ขอบสนามบน-ล่างและบรรยากาศเฉพาะแต่ละธีม
  if (state.raceTheme === "duck") {
    // ริมตลิ่งหญ้าอ่อนด้านบนและล่าง
    ctx.fillStyle = "rgba(52, 211, 153, 0.35)";
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 14, w, 14);
    // ระลอกคลื่นน้ำไหลทั่วสนาม
    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 28; i++) {
      const wx = ((i * 107) + (timeMs * 0.045)) % w;
      const wy = 24 + ((i * 61) % (h - 48));
      ctx.beginPath();
      ctx.arc(wx, wy, 10, 0, Math.PI);
      ctx.stroke();
    }
  } else if (state.raceTheme === "car") {
    // ขอบเคิร์บแดง-ขาวสนามแข่งบน-ล่าง
    const curbW = 28;
    for (let x = 0; x < w; x += curbW) {
      const isRed = Math.floor(x / curbW) % 2 === 0;
      ctx.fillStyle = isRed ? "#ef4444" : "#f8fafc";
      ctx.fillRect(x, 0, curbW, 12);
      ctx.fillRect(x, h - 12, curbW, 12);
    }
    // เส้นประกลางถนนเพียงเส้นเดียวให้ความรู้สึกความเร็ว (ไม่ใช่ลู่รายคน)
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 24]);
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (state.raceTheme === "horse") {
    // แถบแสงหญ้าแนวตั้งอ่อนๆ และรั้วขาวขอบสนามบน-ล่าง
    ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
    for (let x = 0; x < w; x += 96) {
      ctx.fillRect(x, 12, 48, h - 24);
    }
    ctx.fillStyle = "rgba(254, 243, 199, 0.85)";
    ctx.fillRect(0, 8, w, 5);
    ctx.fillRect(0, h - 13, w, 5);
  } else if (state.raceTheme === "rocket") {
    // แสงเนบิวลาและดวงดาวลอยในอวกาศ
    const neb = ctx.createRadialGradient(w * 0.65, h * 0.45, 20, w * 0.65, h * 0.45, 320);
    neb.addColorStop(0, "rgba(139, 92, 246, 0.28)");
    neb.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    for (let i = 0; i < 60; i++) {
      const sx = ((i * 173) + Math.floor(timeMs * 0.04)) % w;
      const sy = (i * 97) % h;
      const sz = i % 3 === 0 ? 3 : 2;
      ctx.fillRect(w - sx, sy, sz, sz);
    }
  }

  // เส้นปล่อยตัว
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(startLineX, 14);
  ctx.lineTo(startLineX, h - 14);
  ctx.stroke();
  ctx.setLineDash([]);

  // เส้นชัยตารางหมากรุก
  const sq = 12;
  for (let y = 12; y < h - 12; y += sq) {
    for (let col = 0; col < 2; col++) {
      ctx.fillStyle = ((Math.floor(y / sq) + col) % 2 === 0) ? "#ffffff" : "#111827";
      ctx.fillRect(finishX + col * sq, y, sq, sq);
    }
  }

  const n = state.racers.length;
  if (n === 0) {
    ctx.fillStyle = "#fff";
    ctx.font = "700 24px Kanit";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ไม่มีรายชื่อคงเหลือสำหรับแข่งขัน", w / 2, h / 2);
    return;
  }

  // ปรับขนาดตัวละครและป้ายชื่ออัตโนมัติให้พอดีเฟรมเดียว
  let iconPx = 32;
  let fontPx = 14;
  let tagH = 24;
  if (n > 35) {
    iconPx = 20;
    fontPx = 11;
    tagH = 18;
  } else if (n > 20) {
    iconPx = 23;
    fontPx = 12;
    tagH = 20;
  } else if (n > 10) {
    iconPx = 27;
    fontPx = 13;
    tagH = 22;
  }

  // เรียงวาดจากบนลงล่าง (Painter's algorithm) และให้ผู้เข้าเส้นชัยแสดงเด่นด้านบนสุด
  const drawOrder = [...state.racers].sort((a, b) => {
    if (a.finishRank && !b.finishRank) return 1;
    if (!a.finishRank && b.finishRank) return -1;
    return a.y - b.y;
  });

  drawOrder.forEach((r) => {
    const bob = Math.sin(timeMs * 0.014 + r.bobOffset) * (n > 30 ? 2 : 3);
    const drawY = r.y + bob;

    // เอฟเฟกต์ความเร็วด้านหลัง
    if (r.x > 118 && !r.finished) {
      ctx.font = `${Math.max(13, Math.round(iconPx * 0.58))}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(theme.trail, r.x - iconPx * 0.85, drawY);
    }

    // ตัวละคร
    ctx.save();
    ctx.translate(r.x, drawY);
    if (theme.flipIcon) {
      ctx.scale(-1, 1);
    } else if (state.raceTheme === "rocket") {
      ctx.rotate(Math.PI / 4);
    }
    ctx.font = `${iconPx}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(theme.icon, 0, 0);
    ctx.restore();

    // ป้ายชื่อนักเรียนติดตามตัวละคร (มีแถบสีประจำตัวด้านซ้าย)
    const maxChars = n > 30 ? 10 : 14;
    const label = r.name.length > maxChars ? r.name.slice(0, maxChars - 1) + "…" : r.name;
    ctx.font = `700 ${fontPx}px Kanit`;
    const textW = ctx.measureText(label).width + 18;
    const startStagger = r.x <= 125 ? r.tagStagger : 0;
    const tagX = Math.max(8, r.x - textW - iconPx * 0.65 - startStagger);
    const tagY = drawY - tagH / 2;

    ctx.fillStyle = r.finishRank ? "#fbbf24" : "rgba(18, 22, 42, 0.84)";
    roundRect(ctx, tagX, tagY, textW, tagH, tagH / 2);
    ctx.fill();

    ctx.lineWidth = r.finishRank ? 2 : 1.2;
    ctx.strokeStyle = r.finishRank ? "#ffffff" : r.color;
    ctx.stroke();

    // จุดสีประจำตัวบนป้ายชื่อ
    ctx.beginPath();
    ctx.arc(tagX + 8, drawY, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = r.finishRank ? "#1f243d" : r.color;
    ctx.fill();

    ctx.fillStyle = r.finishRank ? "#1f243d" : "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, tagX + 14, drawY + 0.5);
  });
}

async function handleStartRace() {
  if (state.isBusy) return;
  const check = checkPoolBeforeDraw();
  if (!check) return;

  state.isBusy = true;
  dom["btn-start-race"].disabled = true;
  initRaceScene();

  // นับถอยหลัง 3 - 2 - 1 - GO!
  const overlay = dom["race-countdown"];
  overlay.classList.remove("hidden");
  for (const step of ["3", "2", "1", "GO!"]) {
    overlay.textContent = step;
    SoundFX.countdown(step === "GO!");
    await sleep(step === "GO!" ? 450 : 700);
  }
  overlay.classList.add("hidden");

  const canvas = dom["race-canvas"];
  const finishX = canvas.width - 84;
  const padTop = 36;
  const padBottom = canvas.height - 36;
  const targetWinners = check.actualCount;
  const finishedOrder = [];
  const minVertGap = Math.max(6, Math.min(18, 320 / Math.max(1, state.racers.length)));
  let lastTick = performance.now();

  await new Promise((resolve) => {
    function step(now) {
      const dt = Math.min(40, now - lastTick) / 16.67;
      lastTick = now;

      let leader = state.racers[0];

      state.racers.forEach((r) => {
        if (r.finished) return;
        // สุ่มจังหวะเร่งสปีด / ผ่อน เพื่อให้แซงกันได้ลุ้นตลอดทาง
        const burst = Math.random() < 0.08 ? 2.4 + Math.random() * 2.2 : 0;
        const base = 1.15 + Math.random() * 1.95 + burst;
        r.speed = r.speed * 0.82 + base * 0.18;
        r.x += r.speed * dt;

        // แกว่งตัวแนวตั้งเล็กน้อยอย่างเป็นธรรมชาติในสนามเปิด
        const targetY = r.baseY + Math.sin(now * r.swaySpeed + r.swayPhase) * r.swayAmp;
        r.y = Math.max(padTop, Math.min(padBottom, r.y + (targetY - r.y) * 0.15));

        if (r.x >= finishX) {
          r.x = finishX;
          r.finished = true;
          finishedOrder.push(r.name);
          r.finishRank = finishedOrder.length;
          SoundFX.tick(980);
        }
        if (r.x > leader.x) leader = r;
      });

      // ผ่อนแรงผลักแนวตั้งเบาๆ เฉพาะคู่ที่วิ่งขนานใกล้กันมาก เพื่อไม่ให้ทับกันสนิท
      for (let i = 0; i < state.racers.length; i++) {
        for (let j = i + 1; j < state.racers.length; j++) {
          const a = state.racers[i];
          const b = state.racers[j];
          if (Math.abs(a.x - b.x) < 28) {
            const dy = b.y - a.y;
            if (Math.abs(dy) < minVertGap) {
              const dir = dy >= 0 ? 1 : -1;
              const nudge = (minVertGap - Math.abs(dy)) * 0.18;
              a.y = Math.max(padTop, Math.min(padBottom, a.y - dir * nudge));
              b.y = Math.max(padTop, Math.min(padBottom, b.y + dir * nudge));
            }
          }
        }
      }

      if (leader) {
        dom["race-leader-bar"].textContent =
          finishedOrder.length > 0
            ? `เข้าเส้นชัยแล้ว: ${finishedOrder.join(", ")}`
            : `ผู้นำปัจจุบัน: ${leader.name}`;
      }

      drawRaceCanvas(now);

      if (finishedOrder.length >= targetWinners) {
        resolve();
      } else {
        state.raceAnimId = requestAnimationFrame(step);
      }
    }
    state.raceAnimId = requestAnimationFrame(step);
  });

  const winners = finishedOrder.slice(0, targetWinners);
  markPicked(winners);
  showWinnerModal(winners);

  state.isBusy = false;
  dom["btn-start-race"].disabled = false;
}

/* ============================================================================
   9. โหมด 5: เปิดกล้อง AI ตรวจจับใบหน้า / ตัวบุคคลจริงบนเบราว์เซอร์
   ============================================================================ */
async function ensureCameraModel(type) {
  if (state.camModels[type]) return state.camModels[type];

  dom["camera-status"].textContent = `กำลังโหลดโมเดล AI (${type === "blazeface" ? "BlazeFace ตรวจจับใบหน้า" : "COCO-SSD ตรวจจับตัวบุคคล"})... โปรดรอสักครู่`;

  if (typeof tf === "undefined") {
    throw new Error("ยังโหลด TensorFlow.js ไม่เสร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
  }

  if (type === "blazeface") {
    if (typeof blazeface === "undefined") {
      throw new Error("ไม่พบไลบรารี BlazeFace");
    }
    state.camModels.blazeface = await blazeface.load();
  } else {
    if (typeof cocoSsd === "undefined") {
      throw new Error("ไม่พบไลบรารี COCO-SSD");
    }
    state.camModels["coco-ssd"] = await cocoSsd.load();
  }
  return state.camModels[type];
}

async function startCameraAI() {
  stopCameraAI();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    dom["camera-status"].textContent = "เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง หรือต้องเปิดผ่าน HTTPS (เช่น GitHub Pages)";
    return;
  }

  try {
    state.camModelType = dom["camera-model-select"].value;
    await ensureCameraModel(state.camModelType);

    dom["camera-status"].textContent = "กำลังขอสิทธิ์เปิดกล้อง...";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.camFacing, width: { ideal: 960 }, height: { ideal: 540 } },
      audio: false
    });

    state.camStream = stream;
    const video = dom["camera-video"];
    video.srcObject = stream;
    await video.play();

    const canvas = dom["camera-canvas"];
    canvas.width = video.videoWidth || 840;
    canvas.height = video.videoHeight || 472;

    state.camRunning = true;
    state.camLockedIndices = [];
    dom["btn-cam-switch"].disabled = false;
    dom["btn-cam-pick"].disabled = false;
    dom["btn-cam-stop"].disabled = false;

    detectCameraLoop();
  } catch (err) {
    console.error("Camera AI Error:", err);
    dom["camera-status"].textContent = `ไม่สามารถเปิดกล้อง AI ได้: ${err.message || "โปรดอนุญาตสิทธิ์เข้าถึงกล้อง"}`;
  }
}

function stopCameraAI() {
  state.camRunning = false;
  if (state.camLoopId) {
    cancelAnimationFrame(state.camLoopId);
    state.camLoopId = null;
  }
  if (state.camStream) {
    state.camStream.getTracks().forEach((t) => t.stop());
    state.camStream = null;
  }
  state.camDetections = [];
  state.camLockedIndices = [];

  dom["btn-cam-switch"].disabled = true;
  dom["btn-cam-pick"].disabled = true;
  dom["btn-cam-stop"].disabled = true;
}

async function detectCameraLoop() {
  if (!state.camRunning) return;

  const video = dom["camera-video"];
  const canvas = dom["camera-canvas"];
  const ctx = canvas.getContext("2d");

  if (video.readyState >= 2) {
    const model = state.camModels[state.camModelType];
    if (model && !state.isBusy) {
      try {
        if (state.camModelType === "blazeface") {
          const preds = await model.estimateFaces(video, false);
          state.camDetections = preds.map((p) => {
            const [x1, y1] = p.topLeft;
            const [x2, y2] = p.bottomRight;
            return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
          });
        } else {
          const preds = await model.detect(video);
          state.camDetections = preds
            .filter((p) => p.class === "person" && p.score >= 0.42)
            .map((p) => ({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3] }));
        }
      } catch (err) {
        console.error("Detection frame error:", err);
      }
    }

    drawCameraFrame(ctx, video, canvas.width, canvas.height, -1);

    if (!state.isBusy) {
      dom["camera-status"].textContent =
        state.camDetections.length > 0
          ? `AI ตรวจพบเป้าหมายในภาพทั้งหมด ${state.camDetections.length} คน — กด "สุ่มล็อกเป้าหมาย" ได้เลย`
          : "กำลังสแกนหาใบหน้า/ตัวบุคคลในกล้อง... (ลองปรับมุมกล้องหรือแสงสว่าง)";
    }
  }

  state.camLoopId = requestAnimationFrame(detectCameraLoop);
}

function drawCameraFrame(ctx, source, width, height, scanningIdx = -1, sourceAlreadyMirrored = false) {
  const mirror = state.camFacing === "user";
  ctx.save();
  if (mirror && !sourceAlreadyMirrored) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, width, height);
  ctx.restore();

  state.camDetections.forEach((box, idx) => {
    const bx = mirror ? width - (box.x + box.w) : box.x;
    const by = box.y;
    const isLocked = state.camLockedIndices.includes(idx);
    const isScanning = idx === scanningIdx;

    ctx.lineWidth = isLocked ? 6 : isScanning ? 5 : 3;
    ctx.strokeStyle = isLocked ? "#fbbf24" : isScanning ? "#ff6b8b" : "#38bdf8";
    ctx.strokeRect(bx, by, box.w, box.h);

    const tag = isLocked ? `★ ผู้โชคดี #${idx + 1}` : `คนที่ ${idx + 1}`;
    ctx.font = "700 16px Kanit";
    const tw = ctx.measureText(tag).width + 16;
    ctx.fillStyle = isLocked ? "#fbbf24" : isScanning ? "#ff6b8b" : "rgba(56, 189, 248, 0.92)";
    ctx.fillRect(bx, Math.max(0, by - 28), tw, 26);

    ctx.fillStyle = isScanning ? "#ffffff" : "#1f243d";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(tag, bx + 8, Math.max(13, by - 15));
  });
}

function cropCameraBox(sourceCanvas, box, mirror) {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const rawX = mirror ? width - (box.x + box.w) : box.x;
  const rawY = box.y;

  // ครอปพอดีกรอบ AI และจำกัดขอบไม่ให้เกินขนาดภาพ
  const sx = Math.max(0, Math.min(width - 1, Math.round(rawX)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(rawY)));
  const ex = Math.max(sx + 1, Math.min(width, Math.round(rawX + box.w)));
  const ey = Math.max(sy + 1, Math.min(height, Math.round(rawY + box.h)));
  const sw = ex - sx;
  const sh = ey - sy;

  // ขยายภาพครอปเล็กน้อยหากกรอบเป้าหมายมีขนาดเล็ก เพื่อให้เห็นชัดบนหน้าจอและทีวี
  const minLongEdge = 420;
  const longEdge = Math.max(sw, sh);
  const scale = longEdge < minLongEdge ? minLongEdge / longEdge : 1;

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = Math.max(1, Math.round(sw * scale));
  cropCanvas.height = Math.max(1, Math.round(sh * scale));

  const cropCtx = cropCanvas.getContext("2d");
  cropCtx.imageSmoothingEnabled = true;
  cropCtx.imageSmoothingQuality = "high";
  cropCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, cropCanvas.width, cropCanvas.height);

  return cropCanvas.toDataURL("image/png");
}

async function handleCameraRandomPick() {
  if (state.isBusy || !state.camRunning) return;
  if (state.camDetections.length === 0) {
    alert("AI ยังตรวจไม่พบใบหน้าหรือตัวบุคคลในภาพครับ กรุณารอให้กรอบสีฟ้าขึ้นก่อน");
    return;
  }

  state.isBusy = true;
  state.camLockedIndices = [];
  dom["btn-cam-pick"].disabled = true;
  dom["camera-status"].textContent = "🎯 กำลังสุ่มสแกนล็อกเป้าหมาย...";

  const video = dom["camera-video"];
  const canvas = dom["camera-canvas"];
  const ctx = canvas.getContext("2d");
  const mirror = state.camFacing === "user";

  // จับภาพต้นฉบับแบบไร้กรอบในจังหวะเดียวกับพิกัดกรอบ AI เพื่อให้ครอปได้ตรงตัวบุคคลพอดี
  const frameW = video.videoWidth || canvas.width;
  const frameH = video.videoHeight || canvas.height;
  if (canvas.width !== frameW || canvas.height !== frameH) {
    canvas.width = frameW;
    canvas.height = frameH;
  }

  const cleanCanvas = document.createElement("canvas");
  cleanCanvas.width = frameW;
  cleanCanvas.height = frameH;
  const cleanCtx = cleanCanvas.getContext("2d");
  cleanCtx.save();
  if (mirror) {
    cleanCtx.translate(frameW, 0);
    cleanCtx.scale(-1, 1);
  }
  cleanCtx.drawImage(video, 0, 0, frameW, frameH);
  cleanCtx.restore();

  const snapshotBoxes = [...state.camDetections];
  const requested = Math.max(1, parseInt(dom["draw-count"].value, 10) || 1);
  const pickCount = Math.min(requested, snapshotBoxes.length);

  // วิ่งกรอบสแกนสุ่มบนภาพที่จับไว้
  const steps = 20;
  for (let s = 0; s < steps; s++) {
    const randIdx = Math.floor(Math.random() * snapshotBoxes.length);
    state.camDetections = snapshotBoxes;
    drawCameraFrame(ctx, cleanCanvas, frameW, frameH, randIdx, true);
    SoundFX.tick(600 + s * 30);
    await sleep(70 + s * 7);
  }

  // สุ่มล็อกผู้โชคดีและครอปเฉพาะภาพคนที่ถูกสุ่มพอดีกรอบ AI (ซ่อนป้ายข้อความในหน้าต่างผลลัพธ์)
  const allIndices = snapshotBoxes.map((_, i) => i);
  const chosenIndices = pickRandomUnique(allIndices, pickCount);
  state.camLockedIndices = chosenIndices;
  drawCameraFrame(ctx, cleanCanvas, frameW, frameH, -1, true);

  const croppedSnapshots = chosenIndices.map((idx) =>
    cropCameraBox(cleanCanvas, snapshotBoxes[idx], mirror)
  );

  dom["camera-status"].textContent =
    pickCount > 1
      ? `🎉 สุ่มล็อกผู้โชคดีเรียบร้อยแล้ว (${pickCount} คน)`
      : "🎉 สุ่มล็อกผู้โชคดีเรียบร้อยแล้ว!";
  showWinnerModal([], croppedSnapshots);

  state.isBusy = false;
  dom["btn-cam-pick"].disabled = false;
}

/* ============================================================================
   10. ฟังก์ชันช่วยเหลือ & การผูกเหตุการณ์ (EVENT BINDINGS)
   ============================================================================ */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function switchMode(mode) {
  if (state.isBusy) return;
  if (state.activeMode === "camera" && mode !== "camera") {
    stopCameraAI();
  }

  state.activeMode = mode;
  document.querySelectorAll(".mode-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  document.querySelectorAll(".tv-mode-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  if (dom["tv-mode-menu"]) {
    dom["tv-mode-menu"].classList.add("hidden");
  }
  document.querySelectorAll(".mode-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `panel-${mode}`);
  });

  if (mode === "wheel") drawWheel();
  if (mode === "cards") buildCardsGrid(false);
  if (mode === "claw") initClawScene();
  if (mode === "race") initRaceScene();
}


function bindEvents() {
  // สลับแท็บโหมด
  document.querySelectorAll(".mode-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchMode(tab.dataset.mode));
  });

  // แถบด้านบน
  dom["btn-toggle-sidebar"].addEventListener("click", () => {
    dom["sidebar"].classList.toggle("collapsed");
  });

  dom["btn-sound"].addEventListener("click", () => {
    SoundFX.enabled = !SoundFX.enabled;
    dom["btn-sound"].textContent = SoundFX.enabled ? "🔊 เสียง: เปิด" : "🔇 เสียง: ปิด";
  });

  const applyTvFullscreenState = (active) => {
    state.isTvFullscreen = active;
    document.body.classList.toggle("tv-fullscreen", active);
    dom["tv-floating-bar"].classList.toggle("hidden", !active);
    dom["tv-mode-menu"].classList.add("hidden");
    dom["btn-fullscreen"].textContent = active ? "✕ ออกจากเต็มจอ" : "⛶ เต็มจอแนวนอน";
    dom["sidebar"].classList.toggle("collapsed", active);
  };

  const enterTvFullscreen = async () => {
    applyTvFullscreenState(true);
    const el = document.documentElement;
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        }
      }
    } catch (_) {}

    try {
      if (screen.orientation && typeof screen.orientation.lock === "function") {
        await screen.orientation.lock("landscape");
      }
    } catch (_) {}
  };

  const exitTvFullscreen = async () => {
    try {
      if (screen.orientation && typeof screen.orientation.unlock === "function") {
        screen.orientation.unlock();
      }
    } catch (_) {}

    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    } catch (_) {}

    applyTvFullscreenState(false);
  };

  dom["btn-fullscreen"].addEventListener("click", () => {
    if (!state.isTvFullscreen) {
      enterTvFullscreen();
    } else {
      exitTvFullscreen();
    }
  });

  dom["btn-tv-exit"].addEventListener("click", () => {
    exitTvFullscreen();
  });

  dom["btn-tv-mode-toggle"].addEventListener("click", (e) => {
    e.stopPropagation();
    dom["tv-mode-menu"].classList.toggle("hidden");
  });

  document.querySelectorAll(".tv-mode-item").forEach((item) => {
    item.addEventListener("click", () => switchMode(item.dataset.mode));
  });

  document.addEventListener("click", (e) => {
    if (!dom["tv-mode-menu"].classList.contains("hidden") && !dom["tv-floating-bar"].contains(e.target)) {
      dom["tv-mode-menu"].classList.add("hidden");
    }
  });

  const handleNativeFullscreenChange = () => {
    const isNativeFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isNativeFs && state.isTvFullscreen) {
      try {
        if (screen.orientation && typeof screen.orientation.unlock === "function") {
          screen.orientation.unlock();
        }
      } catch (_) {}
      applyTvFullscreenState(false);
    }
  };

  document.addEventListener("fullscreenchange", handleNativeFullscreenChange);
  document.addEventListener("webkitfullscreenchange", handleNativeFullscreenChange);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.isTvFullscreen && !document.fullscreenElement && !document.webkitFullscreenElement) {
      exitTvFullscreen();
    }
  });

  // จัดการห้องเรียน
  dom["class-select"].addEventListener("change", (e) => {
    state.activeClassId = e.target.value;
    saveToLocalOnly();
    renderAll();
  });

  dom["btn-add-class"].addEventListener("click", () => {
    const name = prompt("กรอกชื่อห้องเรียนใหม่ (เช่น ม.2/1):");
    if (!name || !name.trim()) return;
    const id = `room_${Date.now()}`;
    state.classrooms[id] = { name: name.trim(), students: [], picked: [] };
    state.activeClassId = id;
    persistData();
    renderAll();
  });

  dom["btn-rename-class"].addEventListener("click", () => {
    const cls = getActiveClass();
    if (!cls) return;
    const name = prompt("เปลี่ยนชื่อห้องเรียนเป็น:", cls.name);
    if (!name || !name.trim()) return;
    cls.name = name.trim();
    persistData();
    renderSidebar();
  });

  dom["btn-delete-class"].addEventListener("click", () => {
    const keys = Object.keys(state.classrooms);
    if (keys.length <= 1) {
      alert("ต้องมีห้องเรียนอย่างน้อย 1 ห้องครับ");
      return;
    }
    const cls = getActiveClass();
    if (!confirm(`ต้องการลบห้อง "${cls.name}" ใช่หรือไม่?`)) return;
    delete state.classrooms[state.activeClassId];
    state.activeClassId = Object.keys(state.classrooms)[0];
    persistData();
    renderAll();
  });

  dom["btn-save-students"].addEventListener("click", () => {
    const cls = getActiveClass();
    if (!cls) return;
    const lines = dom["student-textarea"].value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    cls.students = lines;
    cls.picked = (cls.picked || []).filter((p) => lines.includes(p));
    persistData();
    renderAll();
    SoundFX.flip();
  });

  dom["toggle-no-repeat"].addEventListener("change", (e) => {
    state.noRepeat = e.target.checked;
    renderAll();
  });

  dom["draw-count"].addEventListener("change", (e) => {
    state.drawCount = Math.max(1, parseInt(e.target.value, 10) || 1);
    e.target.value = state.drawCount;
  });

  dom["btn-reset-picked"].addEventListener("click", () => {
    const cls = getActiveClass();
    if (!cls) return;
    cls.picked = [];
    persistData();
    renderAll();
    SoundFX.flip();
  });

  // โหมด 1: วงล้อ
  dom["btn-spin-wheel"].addEventListener("click", handleSpinWheel);
  dom["toggle-wheel-unequal"].addEventListener("change", (e) => {
    if (state.isBusy) return;
    state.wheelUnequal = e.target.checked;
    dom["btn-randomize-slices"].classList.toggle("hidden", !state.wheelUnequal);
    if (state.wheelUnequal) {
      randomizeWheelWeights();
    }
    SoundFX.flip();
    drawWheel();
  });
  dom["toggle-wheel-fakeout"].addEventListener("change", (e) => {
    if (state.isBusy) return;
    state.wheelFakeout = e.target.checked;
    SoundFX.tick(720);
  });
  dom["btn-randomize-slices"].addEventListener("click", () => {
    if (state.isBusy || !state.wheelUnequal) return;
    randomizeWheelWeights();
    SoundFX.flip();
    drawWheel();
  });

  // โหมด 2: เปิดป้าย
  dom["btn-shuffle-cards"].addEventListener("click", () => {
    if (state.isBusy) return;
    SoundFX.flip();
    buildCardsGrid(true);
  });
  dom["btn-auto-flip"].addEventListener("click", handleAutoFlipCards);

  // โหมด 3: ตู้คีบ
  dom["btn-start-claw"].addEventListener("click", handleStartClaw);

  // โหมด 4: แข่งขันเข้าเส้นชัย
  dom["race-theme-select"].addEventListener("change", (e) => {
    state.raceTheme = e.target.value;
    if (!state.isBusy) initRaceScene();
  });
  dom["btn-start-race"].addEventListener("click", handleStartRace);

  // โหมด 5: กล้อง AI
  dom["btn-cam-start"].addEventListener("click", startCameraAI);
  dom["btn-cam-stop"].addEventListener("click", () => {
    stopCameraAI();
    dom["camera-status"].textContent = "ปิดกล้องแล้ว";
  });
  dom["btn-cam-switch"].addEventListener("click", () => {
    state.camFacing = state.camFacing === "environment" ? "user" : "environment";
    startCameraAI();
  });
  dom["camera-model-select"].addEventListener("change", () => {
    if (state.camRunning) startCameraAI();
  });
  dom["btn-cam-pick"].addEventListener("click", handleCameraRandomPick);

  // ปิดหน้าต่างผู้โชคดี
  dom["btn-close-winner"].addEventListener("click", () => {
    dom["winner-modal"].classList.add("hidden");
    state.camLockedIndices = [];
  });

}

/* ============================================================================
   11. ระบบ PWA (ติดตั้งลงหน้าจอหลัก + รองรับการใช้งานออฟไลน์)
   ============================================================================ */
function isAppInstalledStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function showManualInstallGuide() {
  const ua = navigator.userAgent || "";
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const steps = isIOS
    ? [
        "เปิดเว็บนี้ด้วยเบราว์เซอร์ Safari",
        "แตะปุ่ม แชร์ (Share ⬆️) ที่แถบด้านล่างหรือด้านบน",
        "เลื่อนลงแล้วเลือก "เพิ่มไปยังหน้าจอโฮม" (Add to Home Screen)",
        "กด "เพิ่ม" (Add) เพื่อติดตั้งแอป Random classroom"
      ]
    : [
        "เปิดเมนูของเบราว์เซอร์ (จุด 3 จุด ⋮ มุมขวาบน หรือไอคอนติดตั้งบนแถบที่อยู่)",
        "เลือก "ติดตั้งแอป" (Install app) หรือ "เพิ่มลงในหน้าจอหลัก" (Add to Home screen)",
        "กดยืนยันติดตั้งเพื่อสร้างไอคอน Random classroom บนอุปกรณ์"
      ];

  dom["install-steps"].innerHTML = "";
  steps.forEach((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    dom["install-steps"].appendChild(li);
  });
  dom["install-modal"].classList.remove("hidden");
}

function initPWA() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((err) => {
        console.warn("Service Worker registration skipped:", err);
      });
    });
  }

  // ซ่อนปุ่มติดตั้งเมื่อเปิดใช้งานในโหมดแอปที่ติดตั้งแล้ว
  if (isAppInstalledStandalone()) {
    dom["btn-install-app"].classList.add("hidden");
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (!isAppInstalledStandalone()) {
      dom["btn-install-app"].classList.remove("hidden");
    }
  });

  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    dom["btn-install-app"].classList.add("hidden");
    dom["install-modal"].classList.add("hidden");
  });

  dom["btn-install-app"].addEventListener("click", async () => {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      try {
        const choice = await state.deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          dom["btn-install-app"].classList.add("hidden");
        }
      } catch (_) {}
      state.deferredInstallPrompt = null;
    } else {
      showManualInstallGuide();
    }
  });

  dom["btn-close-install"].addEventListener("click", () => {
    dom["install-modal"].classList.add("hidden");
  });

  window.addEventListener("offline", () => {
    updateDbStatusUI(false, "โหมดออฟไลน์ (ใช้งานข้อมูลในเครื่อง)");
  });

  window.addEventListener("online", () => {
    if (!state.db && typeof firebase !== "undefined") {
      initStorageAndFirebase();
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
  bindEvents();
  initStorageAndFirebase();
  initPWA();
});
