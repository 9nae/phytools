"use strict";

const DISCORD_WEBHOOK_URL =
  window.PRACTICE_DISCORD_WEBHOOK_URL ||
  new URLSearchParams(window.location.search).get("webhook") ||
  window.localStorage.getItem("physicsPracticeWebhook") ||
  "";

const canvas = document.querySelector("#practiceCanvas");
const ctx = canvas.getContext("2d");
const toolButtons = [...document.querySelectorAll("[data-tool]")];
const newProblemBtn = document.querySelector("#newProblemBtn");
const problemChip = document.querySelector("#problemChip");
const leastCountText = document.querySelector("#leastCountText");
const scaleInfoText = document.querySelector("#scaleInfoText");
const zoomOutBtn = document.querySelector("#zoomOutBtn");
const zoomResetBtn = document.querySelector("#zoomResetBtn");
const zoomInBtn = document.querySelector("#zoomInBtn");
const submissionForm = document.querySelector("#submissionForm");
const studentNameInput = document.querySelector("#studentName");
const studentAnswerInput = document.querySelector("#studentAnswer");
const submitBtn = document.querySelector("#submitBtn");
const submitStatus = document.querySelector("#submitStatus");

const VERNIER_LEAST_COUNT = 0.02;
const VERNIER_MAX_MM = 120;
const VERNIER_SOURCE_SCALE_MM = 150;
const VERNIER_DIVISIONS = 50;
const MICROMETER_LEAST_COUNT = 0.01;
const MICROMETER_MAX_MM = 12;
const SOURCE_WORLD_WIDTH = 1500;
const SOURCE_SCALE_ORIGIN_X = 67;
const SOURCE_SCALE_ORIGIN_Y = 162;
const SOURCE_OFFSET_ORIGIN_X = 12;
const SOURCE_MAIN_SCALE_LENGTH = 600;
const SOURCE_GAUGE_HEIGHT = 357;
const SOURCE_VERNIER_SCALE_HEIGHT = 354;
const MICROMETER_WORLD_WIDTH = 1500;
const MICROMETER_SCALE_ORIGIN_X = 539;
const MICROMETER_SCALE_ORIGIN_Y = 100;
const MICROMETER_SPINDLE_ORIGIN_X = 200;
const MICROMETER_SPINDLE_ORIGIN_Y = 79;
const MICROMETER_THIMBLE_Y1 = 49;
const MICROMETER_THIMBLE_Y3 = 31;
const MICROMETER_THIMBLE_X2 = 40;
const MICROMETER_THIMBLE_X3 = 440;
const MICROMETER_MAIN_SCALE_LENGTH = 200;
const MICROMETER_MSD_COUNT = 30;
const VIEW_ZOOM_MIN = 0.6;
const VIEW_ZOOM_MAX = 3.5;
const VIEW_ZOOM_STEP = 1.16;

const sourceImagePaths = {
  blade: "assets/source/blade.png",
  base: "assets/source/vernier_base.png",
  vernier1: "assets/source/vernier1.png",
  vernier2: "assets/source/vernier2.png",
  vernier3: "assets/source/vernier3.png"
};

const micrometerImagePaths = {
  base: "assets/source/micrometer_base.png",
  spindle: "assets/source/spindle.png",
  thimble: "assets/source/thimble.png",
  texture: "assets/source/texture9.png"
};

function createImageSet(paths) {
  return Object.fromEntries(
    Object.entries(paths).map(([name, src]) => {
      const image = new Image();
      image.src = src;
      image.addEventListener("load", draw);
      return [name, image];
    })
  );
}

const sourceImages = createImageSet(sourceImagePaths);
const micrometerImages = createImageSet(micrometerImagePaths);
let micrometerTexturePattern = null;

const state = {
  tool: "vernier",
  problem: null,
  vernierOpening: 32,
  micrometerOpening: 4,
  dragging: null,
  dragStart: null,
  dragOpening: 0,
  panStart: null,
  panStartView: null,
  pointers: new Map(),
  pinchStart: null,
  viewZoom: 1,
  viewX: 0,
  viewY: 0,
  metrics: null
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function snap(value, step) {
  return Number((Math.round(value / step) * step).toFixed(4));
}

function randomSnap(min, max, step) {
  return snap(min + Math.random() * (max - min), step);
}

function formatMm(value, digits = 2) {
  return `${Number(value).toFixed(digits)} mm`;
}

function mod(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

function getToolName(tool = state.tool) {
  return tool === "micrometer" ? "ไมโครมิเตอร์" : "เวอร์เนียร์คาลิปเปอร์";
}

function getPrecisionInfo(tool = state.tool) {
  if (tool === "micrometer") {
    return {
      leastCount: MICROMETER_LEAST_COUNT,
      leastCountText: formatMm(MICROMETER_LEAST_COUNT),
      scaleInfo: "CSD 50 ช่อง"
    };
  }

  return {
    leastCount: VERNIER_LEAST_COUNT,
    leastCountText: formatMm(VERNIER_LEAST_COUNT),
    scaleInfo: `VSD ${VERNIER_DIVISIONS} ช่อง`
  };
}

function updatePrecisionCard() {
  const info = getPrecisionInfo();
  leastCountText.textContent = info.leastCountText;
  scaleInfoText.textContent = info.scaleInfo;
}

function imageSetReady(images) {
  return Object.values(images).every((image) => image.complete && image.naturalWidth > 0);
}

function sourceImagesReady() {
  return imageSetReady(sourceImages);
}

function micrometerImagesReady() {
  return imageSetReady(micrometerImages);
}

function getVernierMsdPixels() {
  return SOURCE_MAIN_SCALE_LENGTH / VERNIER_SOURCE_SCALE_MM;
}

function getVernierVsdPixels() {
  return getVernierMsdPixels() * (1 - 1 / VERNIER_DIVISIONS);
}

function getVernierScaleLengthPixels() {
  if (!sourceImagesReady()) return 0;
  return Math.max(
    sourceImages.vernier1.naturalWidth + sourceImages.vernier3.naturalWidth,
    50 + getVernierVsdPixels() * VERNIER_DIVISIONS + 50
  );
}

function getMicrometerMsdPixels() {
  return MICROMETER_MAIN_SCALE_LENGTH / MICROMETER_MSD_COUNT;
}

function getCurrentOpening() {
  return state.tool === "micrometer" ? state.micrometerOpening : state.vernierOpening;
}

function constrainOpeningForObject(value, tool = state.tool) {
  const problem = state.problem;
  if (!problem || problem.tool !== tool) return value;

  return Math.max(value, problem.solution);
}

function setCurrentOpening(value) {
  if (state.tool === "micrometer") {
    const constrained = constrainOpeningForObject(value, "micrometer");
    state.micrometerOpening = snap(clamp(constrained, 0, MICROMETER_MAX_MM), MICROMETER_LEAST_COUNT);
  } else {
    const constrained = constrainOpeningForObject(value, "vernier");
    state.vernierOpening = snap(clamp(constrained, 0, VERNIER_MAX_MM), VERNIER_LEAST_COUNT);
  }
  draw();
}

function getVernierParts(value) {
  const rounded = snap(clamp(value, 0, VERNIER_MAX_MM), VERNIER_LEAST_COUNT);
  let main = Math.floor(rounded);
  let vernierLine = Math.round((rounded - main) / VERNIER_LEAST_COUNT);

  if (vernierLine >= VERNIER_DIVISIONS) {
    main += 1;
    vernierLine = 0;
  }

  const add = Number((vernierLine * VERNIER_LEAST_COUNT).toFixed(4));
  const total = Number((main + add).toFixed(4));
  return { main, vernierLine, add, total };
}

function getMicrometerParts(value) {
  const rounded = snap(clamp(value, 0, MICROMETER_MAX_MM), MICROMETER_LEAST_COUNT);
  let main = Math.floor(rounded / 0.5) * 0.5;
  let circularLine = Math.round((rounded - main) / MICROMETER_LEAST_COUNT);

  if (circularLine >= 50) {
    main += 0.5;
    circularLine = 0;
  }

  const add = Number((circularLine * MICROMETER_LEAST_COUNT).toFixed(4));
  const total = Number((main + add).toFixed(4));
  return { main, circularLine, add, total };
}

function buildSolutionText(problem = state.problem) {
  if (!problem) return "-";

  if (problem.tool === "micrometer") {
    const parts = getMicrometerParts(problem.solution);
    return `สเกลหลัก ${formatMm(parts.main)} + (${parts.circularLine} × ${formatMm(MICROMETER_LEAST_COUNT)}) = ${formatMm(parts.total)}`;
  }

  const parts = getVernierParts(problem.solution);
  return `สเกลหลัก ${formatMm(parts.main)} + (${parts.vernierLine} × ${formatMm(VERNIER_LEAST_COUNT)}) = ${formatMm(parts.total)}`;
}

function createProblem(tool = state.tool) {
  const id = `${tool.toUpperCase()}-${Date.now().toString(36).slice(-6)}`;
  let solution;

  if (tool === "micrometer") {
    solution = randomSnap(1.25, 9.75, MICROMETER_LEAST_COUNT);
    state.micrometerOpening = snap(
      clamp(solution + randomSnap(0.7, 2.1, MICROMETER_LEAST_COUNT), solution, MICROMETER_MAX_MM),
      MICROMETER_LEAST_COUNT
    );
  } else {
    solution = randomSnap(8, 96, VERNIER_LEAST_COUNT);
    state.vernierOpening = snap(
      clamp(solution + randomSnap(6, 18, VERNIER_LEAST_COUNT), solution, VERNIER_MAX_MM),
      VERNIER_LEAST_COUNT
    );
  }

  state.problem = {
    id,
    tool,
    solution,
    createdAt: new Date().toISOString()
  };
  state.viewZoom = 1;
  state.viewX = 0;
  state.viewY = 0;
  updateZoomButton();
  studentAnswerInput.value = "";
  setStatus(`โจทย์ ${id}: ปิด${getToolName(tool)}เข้าหาชิ้นงานจนชน แล้วกรอกคำตอบเป็น mm`, "idle");
  draw();
}

function setStatus(message, type = "idle") {
  submitStatus.textContent = message;
  submitStatus.classList.toggle("is-ok", type === "ok");
  submitStatus.classList.toggle("is-error", type === "error");
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top
  };
}

function getCanvasCenter() {
  return {
    x: canvas.clientWidth / 2,
    y: canvas.clientHeight / 2
  };
}

function getBasePlacement(width, height, worldWidth, worldHeight) {
  const baseScale = Math.min(width / worldWidth, height / worldHeight);
  return {
    baseScale,
    baseX: (width - worldWidth * baseScale) / 2,
    baseY: Math.max(18, (height - worldHeight * baseScale) / 2)
  };
}

function setViewZoom(nextZoom, anchor = getCanvasCenter()) {
  const oldZoom = state.viewZoom;
  const zoom = Number(clamp(nextZoom, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX).toFixed(3));
  if (zoom === oldZoom) return;

  state.viewX = anchor.x - ((anchor.x - state.viewX) * zoom) / oldZoom;
  state.viewY = anchor.y - ((anchor.y - state.viewY) * zoom) / oldZoom;
  state.viewZoom = zoom;
  updateZoomButton();
  draw();
}

function resetView() {
  state.viewZoom = 1;
  state.viewX = 0;
  state.viewY = 0;
  updateZoomButton();
  draw();
}

function updateZoomButton() {
  zoomResetBtn.textContent = `${Math.round(state.viewZoom * 100)}%`;
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function clear(width, height) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgb(0,64,84)";
  ctx.fillRect(0, 0, width, height);
}

function roundedRect(x, y, width, height, radius) {
  const r = Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function label(text, x, y, options = {}) {
  ctx.save();
  ctx.fillStyle = options.color || "#16212b";
  ctx.font = options.font || "800 13px Arial, Tahoma, sans-serif";
  ctx.textAlign = options.align || "center";
  ctx.textBaseline = options.baseline || "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawOpeningHint(width, height) {
  if (state.problem) return;

  const boxWidth = Math.min(420, width - 32);
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  roundedRect(width / 2 - boxWidth / 2, height / 2 - 50, boxWidth, 100, 8);
  ctx.fill();
  ctx.stroke();
  label("กดสุ่มโจทย์เพื่อเริ่มทำแบบฝึกหัด", width / 2, height / 2 - 10, {
    color: "#202326",
    font: "900 20px Tahoma, Arial, sans-serif"
  });
  label("ลากเครื่องมือหรือใช้ล้อเมาส์เพื่อปรับค่า จากนั้นกรอกคำตอบและส่งให้ครู", width / 2, height / 2 + 24, {
    color: "#4b5563",
    font: "800 13px Tahoma, Arial, sans-serif"
  });
  ctx.restore();
}

function drawSourceImage(image, metrics, x, y, sw = image.naturalWidth, sh = image.naturalHeight, sx = 0, sy = 0) {
  ctx.drawImage(
    image,
    sx,
    sy,
    sw,
    sh,
    metrics.sourceX + x * metrics.scale,
    metrics.sourceY + y * metrics.scale,
    sw * metrics.scale,
    sh * metrics.scale
  );
}

function drawVernierObject(metrics) {
  const target = state.problem?.tool === "vernier" ? state.problem.solution : null;
  if (target === null) return;

  const objectWidth = target * getVernierMsdPixels();
  const objectHeight = 74;
  const objectX = SOURCE_SCALE_ORIGIN_X;
  const objectY = SOURCE_GAUGE_HEIGHT - 50 - objectHeight / 2;

  ctx.save();
  ctx.translate(metrics.sourceX, metrics.sourceY);
  ctx.scale(metrics.scale, metrics.scale);
  const gradient = ctx.createLinearGradient(objectX, objectY, objectX + objectWidth, objectY);
  gradient.addColorStop(0, "#22c55e");
  gradient.addColorStop(1, "#fbbf24");
  ctx.fillStyle = gradient;
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 2;
  roundedRect(objectX, objectY, objectWidth, objectHeight, 5);
  ctx.fill();
  ctx.stroke();
  if (objectWidth > 86) {
    label("ชิ้นงาน", objectX + objectWidth / 2, objectY + objectHeight / 2, {
      color: "#173016",
      font: "900 15px Tahoma, Arial, sans-serif"
    });
  }
  ctx.restore();
}

function drawVernierScaleOverlay(metrics) {
  const msdPixels = getVernierMsdPixels();
  const vsdPixels = getVernierVsdPixels();
  const shift = state.vernierOpening * msdPixels;
  const originX = SOURCE_SCALE_ORIGIN_X + SOURCE_OFFSET_ORIGIN_X;
  const scaleY = SOURCE_SCALE_ORIGIN_Y;
  const vernierY = scaleY - 2;
  const vernierWidth = vsdPixels * VERNIER_DIVISIONS;

  ctx.save();
  ctx.translate(metrics.sourceX, metrics.sourceY);
  ctx.scale(metrics.scale, metrics.scale);
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  ctx.lineWidth = Math.max(1, 1.5 / metrics.scale);

  for (let mm = 0; mm <= VERNIER_SOURCE_SCALE_MM; mm += 1) {
    const x = originX + mm * msdPixels;
    const isCm = mm % 10 === 0;
    const isHalfCm = mm % 5 === 0;
    const tick = isCm ? 22 : isHalfCm ? 18 : 13;
    ctx.beginPath();
    ctx.moveTo(x, scaleY);
    ctx.lineTo(x, scaleY - tick);
    ctx.stroke();
    if (isCm) {
      label(String(mm / 10), x, scaleY - tick - 8, {
        color: "#000",
        font: "700 11px Arial, Tahoma, sans-serif"
      });
    }
  }

  label("cm", originX + VERNIER_SOURCE_SCALE_MM * msdPixels + 12, scaleY - 32, {
    align: "left",
    color: "#000",
    font: "700 11px Arial, Tahoma, sans-serif"
  });

  ctx.strokeStyle = "#1f2933";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(originX + shift, vernierY);
  ctx.lineTo(originX + shift + vernierWidth, vernierY);
  ctx.stroke();

  for (let i = 0; i <= VERNIER_DIVISIONS; i += 1) {
    const x = originX + shift + i * vsdPixels;
    const isTen = i % 5 === 0;
    const tick = isTen ? 18 : 9;
    ctx.strokeStyle = isTen ? "#111827" : "#64748b";
    ctx.lineWidth = isTen ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(x, vernierY);
    ctx.lineTo(x, vernierY + tick);
    ctx.stroke();
    if (isTen) {
      label(String(i / 5), x, vernierY + tick + 10, {
        color: "#111827",
        font: "700 11px Arial, Tahoma, sans-serif"
      });
    }
  }
  ctx.restore();
}

function drawVernier(width, height) {
  if (!sourceImagesReady()) {
    label("กำลังโหลดภาพเวอร์เนียร์...", width / 2, height / 2, {
      color: "#fbbf24",
      font: "900 24px Tahoma, Arial, sans-serif"
    });
    return;
  }

  const placement = getBasePlacement(width, height, SOURCE_WORLD_WIDTH, 500);
  const scale = placement.baseScale * state.viewZoom;
  const sourceX = placement.baseX + state.viewX;
  const sourceY = placement.baseY + state.viewY;
  const msdPixels = getVernierMsdPixels();
  const shift = state.vernierOpening * msdPixels;
  const vernierScaleLengthPixels = getVernierScaleLengthPixels();
  const vernierMiddleWidth =
    vernierScaleLengthPixels -
    sourceImages.vernier1.naturalWidth -
    sourceImages.vernier3.naturalWidth;
  const metrics = {
    type: "vernierAsset",
    scale,
    sourceX,
    sourceY,
    originX: sourceX + (SOURCE_SCALE_ORIGIN_X + SOURCE_OFFSET_ORIGIN_X) * scale,
    scaleY: sourceY + SOURCE_SCALE_ORIGIN_Y * scale,
    sliderX: sourceX + (SOURCE_SCALE_ORIGIN_X + SOURCE_OFFSET_ORIGIN_X + shift) * scale,
    msdPixels
  };

  state.metrics = metrics;

  drawSourceImage(sourceImages.blade, metrics, 915 + shift - sourceImages.blade.naturalWidth, 124);
  drawSourceImage(sourceImages.base, metrics, 0, 0);
  drawSourceImage(sourceImages.vernier1, metrics, shift, 1);

  ctx.drawImage(
    sourceImages.vernier2,
    0,
    0,
    sourceImages.vernier2.naturalWidth,
    sourceImages.vernier2.naturalHeight,
    sourceX + (shift + sourceImages.vernier1.naturalWidth) * scale,
    sourceY + scale,
    vernierMiddleWidth * scale,
    sourceImages.vernier2.naturalHeight * scale
  );

  drawSourceImage(
    sourceImages.vernier3,
    metrics,
    shift + sourceImages.vernier1.naturalWidth + vernierMiddleWidth,
    1
  );

  ctx.drawImage(sourceImages.base, 0, 0, 64, 102, sourceX, sourceY, 64 * scale, 102 * scale);
  drawVernierScaleOverlay(metrics);
  drawVernierObject(metrics);
}

function drawMicrometerObject(metrics) {
  const target = state.problem?.tool === "micrometer" ? state.problem.solution : null;
  if (target === null) return;

  const objectWidth = (target / 0.5) * getMicrometerMsdPixels();
  const objectHeight = 100;
  const objectX = MICROMETER_SPINDLE_ORIGIN_X;
  const objectY = MICROMETER_SCALE_ORIGIN_Y - objectHeight / 2;

  const gradient = ctx.createLinearGradient(objectX, objectY, objectX + objectWidth, objectY);
  gradient.addColorStop(0, "#22c55e");
  gradient.addColorStop(1, "#fbbf24");
  ctx.fillStyle = gradient;
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 2;
  ctx.fillRect(objectX + 1, objectY, objectWidth, objectHeight);
  ctx.strokeRect(objectX + 1, objectY, objectWidth, objectHeight);
  if (objectWidth > 74) {
    label("ชิ้นงาน", objectX + objectWidth / 2, objectY + objectHeight / 2, {
      color: "#173016",
      font: "900 14px Tahoma, Arial, sans-serif"
    });
  }
}

function drawMicrometerScaleOverlay(metrics) {
  const msdPixels = getMicrometerMsdPixels();
  const shift = metrics.shift;
  const parts = getMicrometerParts(state.micrometerOpening);
  const circularWithZero = parts.circularLine;

  ctx.save();
  ctx.translate(metrics.sourceX, metrics.sourceY);
  ctx.scale(metrics.scale, metrics.scale);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";

  ctx.drawImage(micrometerImages.spindle, MICROMETER_SPINDLE_ORIGIN_X + shift, MICROMETER_SPINDLE_ORIGIN_Y);
  ctx.drawImage(micrometerImages.base, 0, 0);

  ctx.save();
  ctx.translate(MICROMETER_SCALE_ORIGIN_X, MICROMETER_SCALE_ORIGIN_Y);
  for (let i = 0; i <= MICROMETER_MSD_COUNT; i += 1) {
    let tick = i % 5 === 0 ? 20 : 10;
    if (i % 2 === 1) tick = -10;
    ctx.beginPath();
    ctx.moveTo(i * msdPixels, 0);
    ctx.lineTo(i * msdPixels, -tick);
    ctx.stroke();
    if (i % 10 === 0) {
      label(String(i * 0.5), i * msdPixels, -tick - 8, {
        color: "#000",
        font: "700 12px Arial, Tahoma, sans-serif"
      });
    }
  }
  ctx.restore();

  ctx.drawImage(micrometerImages.thimble, MICROMETER_SCALE_ORIGIN_X + shift, MICROMETER_THIMBLE_Y3);

  if (!micrometerTexturePattern) {
    micrometerTexturePattern = ctx.createPattern(micrometerImages.texture, "repeat");
  }

  const n = 50 / 4;
  let radius = MICROMETER_SCALE_ORIGIN_Y - MICROMETER_THIMBLE_Y1;
  const offsetY = (Math.round(state.micrometerOpening / MICROMETER_LEAST_COUNT) * radius * Math.PI) / n / 2;

  ctx.save();
  ctx.fillStyle = micrometerTexturePattern;
  ctx.translate(
    MICROMETER_SCALE_ORIGIN_X + shift + MICROMETER_THIMBLE_X2 + 49,
    MICROMETER_SCALE_ORIGIN_Y + offsetY
  );
  radius = MICROMETER_SCALE_ORIGIN_Y - MICROMETER_THIMBLE_Y3;
  ctx.fillRect(0, -(radius + offsetY), MICROMETER_THIMBLE_X3 - MICROMETER_THIMBLE_X2 - 153, 2 * radius);
  ctx.restore();

  const gradient = ctx.createLinearGradient(
    MICROMETER_THIMBLE_X2,
    MICROMETER_THIMBLE_Y3,
    MICROMETER_THIMBLE_X2,
    MICROMETER_THIMBLE_Y3 + 2 * radius
  );
  gradient.addColorStop(0, "black");
  gradient.addColorStop(0.5, "rgb(184,203,184)");
  gradient.addColorStop(1, "black");

  ctx.globalAlpha = 0.6;
  ctx.fillStyle = gradient;
  ctx.fillRect(
    MICROMETER_SCALE_ORIGIN_X + shift + MICROMETER_THIMBLE_X2 + 49,
    MICROMETER_THIMBLE_Y3,
    MICROMETER_THIMBLE_X3 - MICROMETER_THIMBLE_X2 - 153,
    2 * radius
  );
  ctx.globalAlpha = 1;

  const x = MICROMETER_SCALE_ORIGIN_X + shift;
  const y = MICROMETER_SCALE_ORIGIN_Y;
  radius = MICROMETER_SCALE_ORIGIN_Y - MICROMETER_THIMBLE_Y1;
  const angleStep = Math.PI / 2 / n;
  ctx.beginPath();
  ctx.moveTo(x, MICROMETER_THIMBLE_Y1 - 1);
  ctx.lineTo(x, MICROMETER_THIMBLE_Y1 + 2 * radius + 1);
  ctx.stroke();

  for (let i = 0; i < n; i += 1) {
    const sin = Math.sin(i * angleStep);
    const dy = radius * sin;
    let dy2 = dy * (radius + 4) / radius;
    let divPos = mod(circularWithZero + i, 50);
    let tick = 18;

    if (divPos % 5 === 0) {
      tick = 30;
      dy2 = dy * (radius + 8) / radius;
      if (i < n - 2) {
        label(String(divPos), x + MICROMETER_THIMBLE_X2 + 14, y - dy2, {
          align: "left",
          color: "#000",
          font: "700 12px Arial, sans-serif"
        });
      }
    }
    ctx.beginPath();
    ctx.moveTo(x, y - dy);
    ctx.lineTo(x + tick, y - dy2);
    ctx.stroke();

    if (i === 0) continue;

    dy2 = dy * (radius + 4) / radius;
    divPos = mod(circularWithZero - i, 50);
    tick = 18;
    if (divPos % 5 === 0) {
      tick = 30;
      dy2 = dy * (radius + 8) / radius;
      if (i < n - 2) {
        label(String(divPos), x + MICROMETER_THIMBLE_X2 + 14, y + dy2, {
          align: "left",
          color: "#000",
          font: "700 12px Arial, sans-serif"
        });
      }
    }
    ctx.beginPath();
    ctx.moveTo(x, y + dy);
    ctx.lineTo(x + tick, y + dy2);
    ctx.stroke();
  }

  drawMicrometerObject(metrics);
  ctx.restore();
}

function drawMicrometer(width, height) {
  if (!micrometerImagesReady()) {
    label("กำลังโหลดภาพไมโครมิเตอร์...", width / 2, height / 2, {
      color: "#fbbf24",
      font: "900 24px Tahoma, Arial, sans-serif"
    });
    return;
  }

  const placement = getBasePlacement(width, height, MICROMETER_WORLD_WIDTH, 520);
  const scale = placement.baseScale * state.viewZoom;
  const sourceX = placement.baseX + state.viewX;
  const sourceY = placement.baseY + state.viewY;
  const msdPixels = getMicrometerMsdPixels();
  const shift = (state.micrometerOpening / 0.5) * msdPixels;
  state.metrics = {
    type: "micrometerAsset",
    scale,
    sourceX,
    sourceY,
    shift,
    msdPixels
  };

  drawMicrometerScaleOverlay(state.metrics);
}

function draw() {
  if (!ctx) return;

  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  clear(width, height);

  if (state.tool === "micrometer") {
    drawMicrometer(width, height);
  } else {
    drawVernier(width, height);
  }

  drawOpeningHint(width, height);
  updateProblemChip();
  updatePrecisionCard();
}

function updateProblemChip() {
  if (!state.problem) {
    problemChip.textContent = "กดสุ่มโจทย์เพื่อเริ่ม";
    return;
  }

  problemChip.textContent = `โจทย์ ${state.problem.id}: ปิด${getToolName(state.problem.tool)}เข้าหาชิ้นงานจนชนพอดี จากนั้นอ่านค่าและกรอกเป็นมิลลิเมตร`;
}

function isNearVernierSlider(point) {
  const m = state.metrics;
  if (!m || m.type !== "vernierAsset") return false;

  const worldY = (point.y - m.sourceY) / m.scale;
  return (
    Math.abs(point.x - m.sliderX) < 92 * m.scale &&
    worldY > SOURCE_SCALE_ORIGIN_Y - 100 &&
    worldY < SOURCE_VERNIER_SCALE_HEIGHT
  );
}

function isNearMicrometerAdjuster(point) {
  const m = state.metrics;
  if (!m || m.type !== "micrometerAsset") return false;
  const worldX = (point.x - m.sourceX) / m.scale;
  const worldY = (point.y - m.sourceY) / m.scale;
  const shift = m.shift;

  return (
    worldX > MICROMETER_SCALE_ORIGIN_X + shift + MICROMETER_THIMBLE_X2 &&
    worldX < MICROMETER_SCALE_ORIGIN_X + shift + MICROMETER_THIMBLE_X3 &&
    worldY > MICROMETER_THIMBLE_Y3 &&
    worldY < MICROMETER_THIMBLE_Y3 + 2 * (MICROMETER_SCALE_ORIGIN_Y - MICROMETER_THIMBLE_Y3)
  );
}

function pointerDown(event) {
  event.preventDefault();
  const point = getCanvasPoint(event);
  state.pointers.set(event.pointerId, point);
  canvas.setPointerCapture(event.pointerId);

  if (state.pointers.size === 2) {
    const points = [...state.pointers.values()];
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    state.dragging = "pinch";
    state.pinchStart = {
      distance,
      zoom: state.viewZoom,
      viewX: state.viewX,
      viewY: state.viewY,
      anchor: {
        x: (points[0].x + points[1].x) / 2,
        y: (points[0].y + points[1].y) / 2
      }
    };
    return;
  }

  if (state.tool === "vernier" && isNearVernierSlider(point)) {
    state.dragging = "vernier";
  } else if (state.tool === "micrometer" && isNearMicrometerAdjuster(point)) {
    state.dragging = "micrometer";
  } else {
    state.dragging = "pan";
    state.panStart = point;
    state.panStartView = { x: state.viewX, y: state.viewY };
  }

  state.dragStart = point;
  state.dragOpening = getCurrentOpening();
}

function pointerMove(event) {
  const existingPointer = state.pointers.has(event.pointerId);
  const point = getCanvasPoint(event);
  if (existingPointer) state.pointers.set(event.pointerId, point);

  if (state.dragging === "pinch" && state.pinchStart && state.pointers.size >= 2) {
    const points = [...state.pointers.values()].slice(0, 2);
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    const anchor = {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2
    };
    const nextZoom = clamp(state.pinchStart.zoom * (distance / Math.max(1, state.pinchStart.distance)), VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
    state.viewZoom = nextZoom;
    state.viewX = anchor.x - ((state.pinchStart.anchor.x - state.pinchStart.viewX) * nextZoom) / state.pinchStart.zoom;
    state.viewY = anchor.y - ((state.pinchStart.anchor.y - state.pinchStart.viewY) * nextZoom) / state.pinchStart.zoom;
    updateZoomButton();
    draw();
    return;
  }

  if (state.dragging === "pan" && state.panStart && state.panStartView) {
    state.viewX = state.panStartView.x + point.x - state.panStart.x;
    state.viewY = state.panStartView.y + point.y - state.panStart.y;
    draw();
    return;
  }

  if (!state.dragging || !state.dragStart || !state.metrics) return;

  if (state.dragging === "vernier") {
    const next = (point.x - state.metrics.originX) / (state.metrics.msdPixels * state.metrics.scale);
    state.vernierOpening = snap(clamp(constrainOpeningForObject(next, "vernier"), 0, VERNIER_MAX_MM), VERNIER_LEAST_COUNT);
  }

  if (state.dragging === "micrometer") {
    const dx = point.x - state.dragStart.x;
    const dy = point.y - state.dragStart.y;
    const next = state.dragOpening + (dx * 0.5) / (state.metrics.msdPixels * state.metrics.scale) - dy * 0.002;
    state.micrometerOpening = snap(clamp(constrainOpeningForObject(next, "micrometer"), 0, MICROMETER_MAX_MM), MICROMETER_LEAST_COUNT);
  }

  draw();
}

function pointerUp(event) {
  state.pointers.delete(event.pointerId);

  if (state.dragging === "pinch" && state.pointers.size === 1) {
    const point = [...state.pointers.values()][0];
    state.dragging = "pan";
    state.panStart = point;
    state.panStartView = { x: state.viewX, y: state.viewY };
    state.dragStart = point;
    state.pinchStart = null;
    return;
  }

  state.dragging = null;
  state.dragStart = null;
  state.panStart = null;
  state.panStartView = null;
  state.pinchStart = null;
  if (canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId);
  }
}

function adjustBy(delta) {
  const step = state.tool === "micrometer" ? MICROMETER_LEAST_COUNT : VERNIER_LEAST_COUNT;
  setCurrentOpening(getCurrentOpening() + delta * step);
}

function switchTool(tool) {
  state.tool = tool;
  state.dragging = null;
  state.pointers.clear();
  state.viewZoom = 1;
  state.viewX = 0;
  state.viewY = 0;
  updateZoomButton();
  toolButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tool === tool);
  });
  if (state.problem?.tool !== tool) {
    state.problem = null;
    setStatus("กดสุ่มโจทย์เพื่อเริ่มโจทย์ของเครื่องมือนี้", "idle");
  }
  draw();
}

function getWebhookUrl() {
  return DISCORD_WEBHOOK_URL.trim();
}

function canvasToBlob() {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("ไม่สามารถสร้างรูปภาพจาก canvas ได้"));
      }
    }, "image/png");
  });
}

async function submitToDiscord(event) {
  event.preventDefault();

  if (!state.problem) {
    setStatus("กรุณากดสุ่มโจทย์ก่อนส่งคำตอบ", "error");
    return;
  }

  const webhookUrl = getWebhookUrl();
  if (!webhookUrl) {
    setStatus("ยังไม่ได้ตั้งค่า Discord webhook ในไฟล์ practice-config.js", "error");
    return;
  }

  const studentName = studentNameInput.value.trim();
  const answer = Number(studentAnswerInput.value);
  if (!studentName || Number.isNaN(answer)) {
    setStatus("กรุณากรอกชื่อและคำตอบให้ครบ", "error");
    return;
  }

  submitBtn.disabled = true;
  setStatus("กำลังส่งคำตอบให้ครู...", "idle");

  try {
    const currentReading = getCurrentOpening();
    const difference = Math.abs(answer - state.problem.solution);
    const imageBlob = await canvasToBlob();
    const formData = new FormData();
    const payload = {
      username: "Physics Vernier Practice",
      content: `ส่งแบบฝึกหัดจาก ${studentName}`,
      embeds: [
        {
          title: `แบบฝึกหัด ${getToolName(state.problem.tool)}`,
          color: state.problem.tool === "micrometer" ? 0x7dd3fc : 0xf59e0b,
          fields: [
            { name: "ชื่อเด็ก", value: studentName || "-", inline: true },
            { name: "รหัสโจทย์", value: state.problem.id, inline: true },
            { name: "เครื่องมือ", value: getToolName(state.problem.tool), inline: true },
            { name: "ความละเอียด", value: `${getPrecisionInfo(state.problem.tool).leastCountText} (${getPrecisionInfo(state.problem.tool).scaleInfo})`, inline: true },
            { name: "คำตอบเด็ก", value: formatMm(answer), inline: true },
            { name: "ค่าที่เด็กตั้งบนเครื่องมือ", value: formatMm(currentReading), inline: true },
            { name: "เฉลย", value: formatMm(state.problem.solution), inline: true },
            { name: "ผลต่างจากเฉลย", value: formatMm(difference), inline: true },
            { name: "วิธีอ่าน", value: buildSolutionText(state.problem), inline: false }
          ],
          image: { url: "attachment://measurement.png" },
          timestamp: new Date().toISOString()
        }
      ]
    };

    formData.append("payload_json", JSON.stringify(payload));
    formData.append("files[0]", imageBlob, "measurement.png");

    const response = await fetch(webhookUrl, {
      method: "POST",
      body: formData
    });

    if (!response.ok) {
      throw new Error(`Discord ตอบกลับ ${response.status}`);
    }

    setStatus("ส่งแล้ว ครูจะเห็นภาพ คำตอบ และเฉลยใน Discord", "ok");
    studentAnswerInput.value = "";
  } catch (error) {
    setStatus(`ส่งไม่สำเร็จ: ${error.message}`, "error");
  } finally {
    submitBtn.disabled = false;
  }
}

toolButtons.forEach((button) => {
  button.addEventListener("click", () => switchTool(button.dataset.tool));
});

newProblemBtn.addEventListener("click", () => createProblem(state.tool));
submissionForm.addEventListener("submit", submitToDiscord);
zoomOutBtn.addEventListener("click", () => setViewZoom(state.viewZoom / VIEW_ZOOM_STEP));
zoomInBtn.addEventListener("click", () => setViewZoom(state.viewZoom * VIEW_ZOOM_STEP));
zoomResetBtn.addEventListener("click", resetView);

canvas.addEventListener("pointerdown", pointerDown);
canvas.addEventListener("pointermove", pointerMove);
canvas.addEventListener("pointerup", pointerUp);
canvas.addEventListener("pointercancel", pointerUp);
canvas.addEventListener("wheel", (event) => {
  if (event.ctrlKey || event.metaKey) {
    setViewZoom(state.viewZoom * (event.deltaY > 0 ? 1 / VIEW_ZOOM_STEP : VIEW_ZOOM_STEP), getCanvasPoint(event));
    event.preventDefault();
    return;
  }

  adjustBy(event.deltaY > 0 ? -1 : 1);
  event.preventDefault();
}, { passive: false });

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
    adjustBy(-1);
    event.preventDefault();
  }
  if (event.key === "ArrowRight" || event.key === "ArrowUp") {
    adjustBy(1);
    event.preventDefault();
  }
});

window.addEventListener("resize", resizeCanvas);

resizeCanvas();
updateZoomButton();
