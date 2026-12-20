import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const section = document.querySelector("#lab");
const stage = section.querySelector(".tree-stage");
const mount = section.querySelector(".tree-render");
const status = section.querySelector(".tree-status");
const viewer = document.querySelector("#tree-viewer");
const video = viewer.querySelector("video");
const viewerTitle = viewer.querySelector("h2");
const viewerStatus = viewer.querySelector("[role=status]");
const player = viewer.querySelector(".tree-player");
const closeButton = viewer.querySelector(".tree-close");
const toggleButton = viewer.querySelector(".tree-toggle");
const seek = viewer.querySelector(".tree-seek");
const elapsed = viewer.querySelector(".tree-elapsed");
const duration = viewer.querySelector(".tree-duration");
const catalog = [...section.querySelectorAll(".tree-project")];
const markers = [...section.querySelectorAll(".tree-marker")];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const { lerp, clamp } = T.MathUtils;
const tau = Math.PI * 2;
const book = section.querySelector(".fruit-book");
const bookTrigger = book.querySelector("summary");
const breeze = { value: 0 };
let tree;
let returnFocus;
let currentProject = -1;
let scrubbing = false;

function formatTime(seconds) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map(value => String(value).padStart(2, "0")).join(":");
}

function updateProgress() {
  const total = video.duration;
  const ready = Number.isFinite(total) && total > 0 && !video.error;
  const time = ready ? clamp(scrubbing ? seek.valueAsNumber : video.currentTime, 0, total) : 0;
  seek.disabled = !ready;
  seek.max = ready ? total : 1;
  if (!scrubbing) seek.value = time;
  seek.style.setProperty("--played", (ready ? 100 * time / total : 0) + "%");
  elapsed.textContent = formatTime(time);
  duration.textContent = ready ? formatTime(total) : "--:--";
  seek.setAttribute("aria-valuetext", elapsed.textContent + " / " + duration.textContent);
}

function updateToggle() {
  const playing = !video.paused && !video.ended;
  toggleButton.toggleAttribute("data-playing", playing);
  toggleButton.setAttribute("aria-label", playing ? "暂停" : video.ended ? "重新播放" : "播放");
}

closeButton.addEventListener("click", () => viewer.close());
toggleButton.addEventListener("click", toggleVideo);
seek.addEventListener("input", () => {
  // Preview the time locally. Only fetch a new video range on release.
  scrubbing = true;
  updateProgress();
});
seek.addEventListener("change", () => {
  scrubbing = false;
  if (!seek.disabled) video.currentTime = seek.valueAsNumber;
  updateProgress();
});
function cancelScrub() {
  scrubbing = false;
  updateProgress();
}
seek.addEventListener("pointercancel", cancelScrub);
seek.addEventListener("blur", cancelScrub);
for (const name of ["timeupdate", "durationchange", "emptied", "error"]) {
  video.addEventListener(name, updateProgress);
}
for (const name of ["play", "pause", "ended", "emptied"]) {
  video.addEventListener(name, updateToggle);
}

function playVideo() {
  video.play().catch((error) => {
    if (viewer.open && error.name === "NotAllowedError") viewerStatus.textContent = "点击画面观看演示。";
  });
}

function toggleVideo() {
  if (video.paused || video.ended) playVideo();
  else video.pause();
}

const quality = viewer.querySelector(".tree-quality");
let wantedTime = 0, wantedPlayback = false;
video.addEventListener("play", () => { wantedPlayback = true; });
video.addEventListener("pause", () => { if (video.readyState && !video.error) wantedPlayback = false; });
function playRendition(high, at, resume, retryUrl) {
  wantedTime = at;
  wantedPlayback = resume;
  video.preload = "metadata";
  const regular = catalog[currentProject].dataset.video;
  const labels = ["流畅","原画"];
  quality.dataset.high = String(high);
  quality.textContent = labels[Number(high)];
  quality.title = "切换至" + labels[Number(!high)];
  quality.setAttribute("aria-label", "当前" + quality.textContent + "，" + quality.title);
  viewerStatus.textContent = "";
  treeSource(high ? regular.replace(".mp4", "-hq.mp4") : regular, at, retryUrl);
  if (resume) playVideo();
}
quality.addEventListener("click", () => {
  if (currentProject >= 0 && !quality.hidden) playRendition(quality.dataset.high !== "true", video.readyState ? video.currentTime : wantedTime, !video.paused);
});
viewer.addEventListener("close", () => { quality.hidden = true; });
const treeSource = window.portfolioMedia.watchdog(video, {
  active: () => viewer.open && currentProject >= 0,
  wanted: () => wantedPlayback,
  reload(at, play, address) {
    playRendition(Boolean(address) && quality.dataset.high === "true", at, play, address);
  },
  failed() { viewerStatus.textContent = "这段视频暂时无法播放，请稍后重试。"; }
});

const gameViewer = document.querySelector("#game-viewer");
const slot = gameViewer.querySelector(".game-slot");
const screenButton = gameViewer.querySelector(".game-screen");
const busy = () => viewer.open || gameViewer.open;
let ownsFullscreen = false;
let loadTimeout;
gameViewer.querySelector(".game-exit").onclick = () => gameViewer.close();
screenButton.hidden = !document.fullscreenEnabled;
screenButton.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else { await document.documentElement.requestFullscreen(); ownsFullscreen = true; }
    slot.querySelector("iframe")?.focus();
  } catch { screenButton.hidden = true; }
};
document.addEventListener("fullscreenchange", () => {
  screenButton.textContent = document.fullscreenElement ? "退出全屏" : "全屏";
  if (!document.fullscreenElement) ownsFullscreen = false;
});
function launchGame(project) {
  const frame = document.createElement("iframe");
  frame.title = project.dataset.title;
  gameViewer.style.setProperty("--fruit-color", project.dataset.fruit);
  gameViewer.querySelector("#game-title").textContent = frame.title;
  frame.src = project.dataset.game + "?v=route1";
  const hint = document.createElement("div");
  hint.setAttribute("role", "status");
  hint.textContent = "正在载入《" + frame.title + "》…";
  const ready = () => {
    if (!frame.isConnected || !hint.isConnected) return;
    clearTimeout(loadTimeout);
    hint.remove();
    frame.focus({preventScroll:true});
  };
  const retry = () => {
    if (!frame.isConnected || !hint.isConnected) return;
    const button = document.createElement("button");
    button.textContent = "加载超时，点击重试";
    button.onclick = () => launchGame(project);
    hint.replaceChildren(button);
  };
  frame.onload = () => frame.contentDocument?.querySelector("#game, #app") ? ready() : retry();
  clearTimeout(loadTimeout);
  loadTimeout = setTimeout(retry, 30000);
  slot.replaceChildren(frame, hint);
  if (!gameViewer.open) gameViewer.showModal();
  // A slow background image should not keep a playable menu behind the overlay.
  const check = () => {
    if (!frame.isConnected || !hint.isConnected || hint.querySelector("button")) return;
    if (frame.contentDocument?.querySelector("#game canvas, #relayStart:enabled")) ready();
    else setTimeout(check, 160);
  };
  check();
}
gameViewer.addEventListener("close", () => {
  clearTimeout(loadTimeout);
  slot.replaceChildren();
  if (ownsFullscreen && document.fullscreenElement) document.exitFullscreen().catch(()=>{});
  (returnFocus?.hidden ? bookTrigger : returnFocus)?.focus({preventScroll:true});
});

function openProject(index) {
  const project = catalog[index];
  if (busy()) return;
  if (project.dataset.game) return launchGame(project);
  currentProject = index;
  viewerTitle.textContent = project.dataset.title;
  viewerStatus.textContent = "";
  video.setAttribute("aria-label", project.dataset.title);
  player.style.removeProperty("--viewer-ratio");
  window.portfolioMedia.art(video, "poster", project.dataset.poster);
  quality.hidden = !project.dataset.video.includes("lab-autowin.mp4");
  const dataSaver = navigator.connection?.saveData || /^(slow-2g|2g|3g)$/.test(navigator.connection?.effectiveType);
  playRendition(!quality.hidden && !dataSaver, 0, false);
  wantedPlayback = true;
  updateProgress();
  updateToggle();
  viewer.showModal();
  playVideo();
}

// The catalogue also works before WebGL loads and when the fruit is behind the tree.
async function flyFromSelection(index, origin) {
  const fruit = document.createElement("span");
  fruit.className = "fruit-flight";
  fruit.setAttribute("aria-hidden", "true");
  fruit.style.setProperty("--fruit-color", catalog[index].dataset.fruit);
  const x = origin.left + origin.width / 2 - innerWidth / 2;
  const y = origin.top + origin.height / 2 - innerHeight / 2;
  stage.dataset.harvesting = "flight";
  document.body.append(fruit);
  try {
    await fruit.animate([
      { transform: `translate(${x}px, ${y}px) rotate(-30deg) scale(.08)` },
      { transform: `translate(${x * .42}px, ${y * .42 - 50}px) rotate(18deg) scale(.44)`, offset: .48 },
      { transform: "translate(0, 0) rotate(-5deg) scale(1.05)", offset: .89 },
      { transform: "none" },
    ], { duration: 740, easing: "cubic-bezier(.36,.06,.23,1)", fill: "both" }).finished;
  } catch (error) {
    if (error.name !== "AbortError") console.warn(error);
  } finally {
    fruit.remove();
    stage.removeAttribute("data-harvesting");
  }
  openProject(index);
}

function pickProject(index, fromBook = false) {
  if (busy() || (stage.hasAttribute("data-harvesting") && stage.dataset.harvesting !== "return")) return;
  const origin = (fromBook ? catalog[index].querySelector("i") : markers[index]).getBoundingClientRect();
  returnFocus = fromBook ? bookTrigger : markers[index];
  if (fromBook) {
    book.open = false;
    bookTrigger.focus({ preventScroll: true });
  }
  if (!tree?.pick(index, origin)) {
    if (reduced.matches) openProject(index);
    else flyFromSelection(index, origin);
  }
}

for (const [index, project] of catalog.entries()) {
  markers[index].style.setProperty("--bloom", index * .44 + "s");
  project.addEventListener("click", () => pickProject(index, true));
  markers[index].addEventListener("click", () => pickProject(index));
}
section.setAttribute("data-controls-ready", "");
viewer.addEventListener("click", (event) => {
  if (event.target === viewer) viewer.close();
  else if (event.target === video) toggleVideo();
});
viewer.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === " " || event.key === "Enter") {
    if (event.target.closest("button")) return;
    if (!event.repeat) toggleVideo();
  } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && Number.isFinite(video.duration)) {
    const seconds = event.key === "ArrowLeft" ? -5 : 5;
    video.currentTime = clamp(video.currentTime + seconds, 0, video.duration);
    updateProgress();
  } else {
    return;
  }
  event.preventDefault();
});
video.addEventListener("loadedmetadata", () => {
  if (video.videoHeight) player.style.setProperty("--viewer-ratio", video.videoWidth / video.videoHeight);
});
video.addEventListener("playing", () => { viewerStatus.textContent = ""; });
viewer.addEventListener("close", () => {
  if (viewer.open) return;
  scrubbing = false;
  video.pause();
  video.removeAttribute("src");
  video.load();
  const destination = !returnFocus?.hidden && returnFocus?.getClientRects().length ? returnFocus : bookTrigger;
  destination.focus({ preventScroll: true });
  currentProject = -1;
});

function seeded(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

async function loadTexture(loader, file) {
  const data = await window.MediaRoutes.blob(file, "image/jpeg");
  const objectUrl = URL.createObjectURL(data);
  try { return await loader.loadAsync(objectUrl); }
  finally { URL.revokeObjectURL(objectUrl); }
}

async function loadSurfaces() {
  const loader = new T.TextureLoader();
  async function texture(file, color = false) {
    const map = await loadTexture(loader, "https://lookstar945-media.pages.dev/view/lab-" + file + ".jpg");
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.anisotropy = 8;
    if (color) map.colorSpace = T.SRGBColorSpace;
    return map;
  }
  const [bark, barkNormal, height, floor, floorNormal] = await Promise.all([
    texture("bark", true), texture("bark-normal"), texture("bark-height"),
    texture("forest-floor", true), texture("forest-normal"),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const brush = canvas.getContext("2d", { willReadFrequently: true });
  brush.drawImage(height.image, 0, 0, 256, 256);
  const relief = brush.getImageData(0, 0, 256, 256).data;
  height.dispose();
  return { bark, barkNormal, relief, floor, floorNormal };
}

function terrainHeight(x, z) {
  const radius = Math.hypot(x, z);
  const bedrock = 1.53 * Math.exp(-(x * x * .83 + z * z * 1.18) / 176);
  const ridge = 1.24 * Math.sin(x * .101 + z * .133) * Math.cos(z * .101 - x * .087);
  const bank = 1.2 * Math.exp(-((radius - 29) ** 2) / 140) * Math.sin(x * .19 - z * .25);
  return -1.30 + bedrock + ridge + bank + .34 * Math.sin(x * .55 + z * .34) +
    .22 * Math.cos(z * .69 - x * .27) + .065 * Math.sin(x * 2.9 + z * 3.8);
}

function surfaceRelief(samples, u, v) {
  const x = (u - Math.floor(u)) * 256;
  const y = (v - Math.floor(v)) * 256;
  const left = Math.floor(x);
  const top = Math.floor(y);
  const right = (left + 1) % 256;
  const bottom = (top + 1) % 256;
  const a = lerp(samples[(top * 256 + left) * 4], samples[(top * 256 + right) * 4], x - left);
  const b = lerp(samples[(bottom * 256 + left) * 4], samples[(bottom * 256 + right) * 4], x - left);
  return lerp(a, b, y - top) / 255 - .5;
}

function carveLimb(path, widths, samples, seed, rings, sides) {
  const positions = [];
  const uv = [];
  const colors = [];
  const indices = [];
  const length = path.getLength();
  const frames = path.computeFrenetFrames(rings, false);
  const wood = new T.Color("#aa9278");
  const moss = new T.Color("#61714b");
  const point = vec();
  const color = new T.Color();
  for (let row = 0; row <= rings; row++) {
    const t = row / rings;
    const center = path.getPointAt(t);
    const side = frames.normals[row];
    const binormal = frames.binormals[row];
    const tier = Math.min(widths.length - 2, Math.floor(t * (widths.length - 1)));
    const span = t * (widths.length - 1) - tier;
    const radius = lerp(widths[tier], widths[tier + 1], span);
    for (let column = 0; column <= sides; column++) {
      const around = column / sides;
      const angle = around * tau;
      const knots = .13 * Math.sin(angle * 3 + t * 11 + seed) + .057 * Math.sin(angle * 7 - t * 12);
      const u = around * Math.max(1, Math.round(widths[0] * 1.13)) + knots + .15 * Math.sin(t * 7 + seed);
      const v = t * length / 4.6 + seed * .43 + .17 * Math.sin(angle * 3 + t * 9);
      const fluting = .092 * Math.cos(angle * 5 + t * 6 + seed) + .045 * Math.cos(angle * 9 - t * 10);
      const buttress = (.06 + .12 * Math.exp(-t * 8)) * Math.pow(.5 + .5 * Math.cos(angle * 5 + t * 7 + seed), 4);
      const seam = .063 * Math.pow(.5 + .5 * Math.sin(angle * 13 - t * 21 + knots * 7), 9);
      const grain = surfaceRelief(samples, u, v) * Math.min(1.15, radius * .38);
      const spiral = angle + Math.sin(t * 7 + seed) * .17 + Math.sin(angle * 3 + t * 8) * .05;
      const thickness = Math.max(.006, radius * (1 + fluting + buttress - seam) + grain);
      point.copy(center).addScaledVector(side, Math.cos(spiral) * thickness)
        .addScaledVector(binormal, -Math.sin(spiral) * thickness * (.92 + .09 * Math.sin(t * 5 + seed)));
      positions.push(point.x, point.y, point.z);
      uv.push(u, v);
      const patch = T.MathUtils.smoothstep(Math.sin(point.x * 1.1 + Math.cos(point.z * .9) + point.y * 1.7) +
        .53 * Math.cos((point.z + point.x) * 2 + point.y * 2.1), -.27, 1.15);
      color.copy(wood).lerp(moss, patch * (.18 + .65 * Math.exp(-Math.max(0, point.y) / 9)))
        .multiplyScalar(.88 + .19 * patch + .15 * grain);
      color.toArray(colors, colors.length);
      if (row < rings && column < sides) {
        const a = row * (sides + 1) + column;
        const b = a + sides + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  const joined = vec();
  for (let row = 0; row <= rings; row++) {
    const first = row * (sides + 1);
    const last = first + sides;
    joined.fromBufferAttribute(normals, first).add(vec().fromBufferAttribute(normals, last)).normalize();
    normals.setXYZ(first, joined.x, joined.y, joined.z);
    normals.setXYZ(last, joined.x, joined.y, joined.z);
  }
  return geometry;
}

const primaryLimbs = [
  { path: [[-1.3,5.4,.4],[-5.3,8.0,1.7],[-8.8,9.6,3.7],[-13.8,10.65,4.4],[-17.9,12.6,3.4]], width: 2.05, fruit: .63 },
  { path: [[1.65,6.8,.1],[4.45,9.4,2.55],[8.8,9.9,3.8],[13.75,12.4,4.3],[17.8,16.8,2.0]], width: 1.89, fruit: .63 },
  { path: [[-.6,9.7,1.35],[-3.3,13.8,3.6],[-6.6,14.3,6.3],[-9.5,16.2,6.15],[-13.3,18.9,4.6]], width: 1.46, fruit: .50 },
  { path: [[1.2,13.6,-.35],[4.1,15.8,1.45],[8.45,17.2,4.65],[11.55,19.1,3.4],[13.8,23.2,.9]], width: 1.33, fruit: .55 },
  { path: [[-.1,10.25,.86],[1.1,11.4,4.9],[1.55,13.1,8.5],[2.55,15.3,11.45],[4.8,17.7,12.1]], width: 1.13, fruit: .52 },
  { path: [[-.65,9.4,-1.9],[-3,12.3,-4.9],[-7.1,15.4,-8],[-10.4,17.3,-10.4]], width: 1.61 },
  { path: [[1.1,10.7,-.8],[3.2,14.0,-4.9],[7.7,16.7,-7.8],[10.7,20.4,-9.4]], width: 1.48 },
  { path: [[.1,14.2,-.1],[-2.1,18.0,-2.8],[-4.1,20.7,-5.6],[-8.1,22.9,-5.0]], width: 1.13 },
  { path: [[.3,16.5,.2],[3.3,20.1,-.7],[6.2,22.5,-2.5],[9.7,24.9,-.2]], width: .99 },
  { path: [[-.34,17.9,-.5],[-1.4,21.7,.9],[-2.3,24,2.5],[-4.7,26.2,1.2]], width: .86, fruit: .41, reach: 5.6 },
  { path: [[-.34,15.6,-1.7],[-1.8,18,-5.7],[-4.9,22.4,-6.9],[-5.8,26.3,-5.1],[-3.2,30,-4.0]], width: 1.27 },
  { path: [[.4,15.1,1.1],[2.5,20.9,2.9],[5.4,24.9,4.5],[6.8,27.0,5.7],[7.3,29.4,3.8]], width: 1.1 },
];

function growTree(scene, materials, mobile, sculpt) {
  const random = seeded(29553);
  const wood = [];
  const clusters = [];
  const anchors = [];
  const curve = (points) => new T.CatmullRomCurve3(points.map(([x, y, z]) => vec(x, y, z)));
  const add = (path, widths, rings, sides, structural = false) => {
    const seed = random() * 15;
    if (!sculpt || !structural) wood.push(carveLimb(path, widths, materials.relief, seed, rings, sides));
  };
  const trunk = curve([[0,-4,0],[.8,7,-.5],[1.3,20,-.65],[-1.5,38,.4],[-2.8,58,-1.8],[-.5,77,-4],[5.9,96,-5.7],[7.8,113,-8],[6.9,127,-8.3]]);
  add(trunk, [12.8,8.4,6.5,5.2,4,2.9,1.9,.9,.045], mobile ? 225 : 415, mobile ? 96 : 190, true);
  const fusedStem = curve([[-1.6,-2,1.2],[-5.7,8,1.9],[-6.3,20,1],[-6.1,34,-1.7],[-11.8,48,-2.8],[-19.8,62,-6.1],[-24.8,71,-8.2]]);
  add(fusedStem, [5.9,4.5,3.4,2.4,1.55,.65,.026], mobile ? 108 : 194, mobile ? 45 : 83, true);

  function growBoughs(limb, width, spread, count, start = .36) {
    for (let i = 0; i < count; i++) {
      const t = lerp(start, .95, (i + random() * .48) / count);
      const origin = limb.getPointAt(t);
      const axis = limb.getTangentAt(t);
      const cross = vec(-axis.z, 0, axis.x).normalize().multiplyScalar(i % 2 ? -1 : 1);
      const reach = spread * (.77 + random() * .49) * (1 - .46 * t);
      const end = origin.clone().addScaledVector(axis, reach * (.45 + random() * .22))
        .addScaledVector(cross, reach * (.55 + random() * .35)).add(vec(0, reach * (.19 + random() * .39), 0));
      const middle = origin.clone().lerp(end, .44).addScaledVector(cross, -.47);
      middle.y -= reach * (.043 + random() * .07);
      const branch = new T.CatmullRomCurve3([origin, middle, end]);
      const collar = width * (1 - t) * (.61 + random() * .29);
      add(branch, [collar, collar * .62, collar * .29, .009], mobile ? 22 : 40, mobile ? 9 : 16);
      clusters.push({ center: end, spread: spread * (.24 + random() * .17), full: true });
      for (let j = 0; j < 3; j++) {
        const attach = branch.getPointAt(.40 + j * .16);
        const tip = attach.clone().addScaledVector(axis, spread * (.18 + .19 * random()))
          .addScaledVector(cross, (j - .7) * spread * .19).add(vec(0, spread * (.1 + random() * .2), 0));
        const twig = new T.CatmullRomCurve3([attach, attach.clone().lerp(tip, .50).add(vec(0, -.37, 0)), tip]);
        const diameter = collar * (.33 - .043 * j);
        add(twig, [diameter, diameter * .51, .004], mobile ? 10 : 17, mobile ? 6 : 9);
        clusters.push({ center: tip, spread: spread * (.19 + random() * .12), full: false });
      }
    }
    clusters.push({ center: limb.getPointAt(.98), spread: spread * .4, full: true });
  }

  for (let i = 0; i < 15; i++) {
    const angle = i * 2.39996 + .59;
    const reach = 24 + 36 * random();
    const width = 1.1 + random() * (i % 3 === 0 ? 3.15 : 1.48);
    const points = [vec(Math.cos(angle) * 3.4, 6 + random() * 8, Math.sin(angle) * 3.4)];
    for (let segment = 1; segment <= 7; segment++) {
      const t = segment / 7;
      const distance = 2.3 + reach * t;
      const bend = angle + .37 * Math.sin(t * 4.6 + i);
      const x = distance * Math.cos(bend);
      const z = distance * Math.sin(bend);
      const relief = (i % 3 === 0 ? 6.2 : 2.8) * (1 - t) ** 1.8;
      points.push(vec(x, terrainHeight(x, z) + relief - t * .58, z));
    }
    const root = new T.CatmullRomCurve3(points);
    add(root, [width * 1.9, width * 1.23, width * .91, width * .65, width * .4, width * .19, .013],
      mobile ? 50 : 101, mobile ? 27 : 54, true);
    for (const side of [-1, 1]) {
      const junction = root.getPointAt(.51 + random() * .22);
      const split = root.getPointAt(.87 + random() * .08).add(vec(Math.sin(angle) * side * 8, 0, -Math.cos(angle) * side * 8));
      split.y = terrainHeight(split.x, split.z) - .23;
      const fork = new T.CatmullRomCurve3([junction, junction.clone().lerp(split, .48).add(vec(0, -.3, 0)), split]);
      add(fork, [width * .43, width * .23, width * .11, .009], mobile ? 25 : 45, mobile ? 11 : 20, true);
    }
  }

  const extraAnchors = [];
  primaryLimbs.forEach(({ path: points, width, fruit, reach = 0 }, index) => {
    const path = curve(points.map(([x, y, z], step) => [
      x * 1.63, y * 1.92 + Math.max(0, y - 15) ** 1.26 * .92 + step * .48, z * 1.38,
    ]));
    const diameter = width * 1.59;
    add(path, [diameter, diameter * .82, diameter * .54, diameter * .29, .014], mobile ? 61 : 117, mobile ? 34 : 55, true);
    if (fruit) {
      const anchor = path.getPointAt(fruit);
      // Hang below the foliage so the project markers stay visible from the entry view.
      anchors.push({ anchor: anchor.add(vec(0, -.4, diameter * .35 + .6)), reach });
    }
    // Follow the existing branches without changing the original six catalogue slots.
    if (index === 11) extraAnchors[0] = { anchor: path.getPointAt(.48).add(vec(0,-.4,1)), reach: 1.4 };
    if (index === 2) extraAnchors[1] = { anchor: path.getPointAt(.88).add(vec(0,-.4,1)), reach: 1.8 };
    if (index === 0) extraAnchors[3] = { anchor: path.getPointAt(.34).add(vec(0,-.4,1)), reach: 1.6 };
    if (index === 4) extraAnchors[2] = { anchor: path.getPointAt(.91).add(vec(0,-.4,.5)), reach: 1.2 };
    if (index === 1) extraAnchors[4] = { anchor: path.getPointAt(.33).add(vec(0,-.4,1)), reach: 1.9 };
    if (index === 3) extraAnchors[5] = { anchor: path.getPointAt(.84).add(vec(0,-.4,1)), reach: 1.7 };
    if (index === 2) extraAnchors[6] = { anchor: path.getPointAt(.21).add(vec(0,-.4,1)), reach: 2.3 };
    growBoughs(path, diameter, 13 + (index % 4) * 1.4, mobile ? 4 : 6, fruit ? .48 : .33);
  });

  growBoughs(fusedStem, 4.4, 14, mobile ? 5 : 7, .50);
  for (let i = 0; i < 25; i++) {
    const tier = i / 24;
    const height = 32 + tier * 90;
    const origin = trunk.getPointAt((height + 4) / 132);
    const angle = i * 2.39996 - .7 + random() * .28;
    const crown = Math.sin((.24 + tier * .76) * Math.PI);
    const reach = 7.5 + (31 + random() * 25) * crown;
    const lift = 5 + reach * (.09 + random() * .27);
    const offset = (r, turn, y) => origin.clone().add(vec(Math.cos(angle + turn) * r, y, Math.sin(angle + turn) * r));
    const sweep = (random() - .5) * .85;
    const limb = new T.CatmullRomCurve3([
      origin, offset(reach * .28, -.17, lift * .31), offset(reach * .61, sweep * .50, lift * .45),
      offset(reach * .84, sweep * .82, lift * .75), offset(reach, sweep, lift),
    ]);
    const diameter = (3.8 - tier * 3.2) * (.69 + .29 * random());
    add(limb, [diameter * 1.09, diameter * .85, diameter * .53, diameter * .25, .012], mobile ? 42 : 80, mobile ? 19 : 34, true);
    growBoughs(limb, diameter, 11.2 + crown * 6.5, mobile ? 4 : 6, .29);
  }

  const geometry = mergeGeometries(wood);
  for (const part of wood) part.dispose();
  const bark = new T.MeshStandardMaterial({
    map: materials.bark, normalMap: materials.barkNormal, vertexColors: true,
    normalScale: new T.Vector2(1.65, 1.65), roughness: .96, side: T.DoubleSide,
  });
  const tree = new T.Mesh(geometry, bark);
  tree.castShadow = true;
  tree.receiveShadow = true;
  scene.add(tree);
  growLeaves(scene, clusters, random, mobile);
  return anchors.concat(extraAnchors);
}

function growLeaves(scene, clusters, random, mobile) {
  const leafImage = document.createElement("canvas");
  leafImage.width = 64;
  leafImage.height = 128;
  const brush = leafImage.getContext("2d");
  const shade = brush.createLinearGradient(0, 0, 64, 0);
  shade.addColorStop(0, "#8d9268");
  shade.addColorStop(.33, "#dbd9a9");
  shade.addColorStop(.49, "#f4efc7");
  shade.addColorStop(.55, "#c5d295");
  shade.addColorStop(1, "#8d9c71");
  brush.fillStyle = shade;
  brush.fillRect(0, 0, 64, 128);
  brush.strokeStyle = "#e7eac28f";
  for (let i = 0; i < 9; i++) {
    const y = 115 - i * 10;
    brush.lineWidth = .95 - i * .055;
    brush.beginPath();
    brush.moveTo(8, y - 15);
    brush.quadraticCurveTo(22, y - 9, 32, y);
    brush.quadraticCurveTo(42, y - 10, 56, y - 17);
    brush.stroke();
  }
  brush.strokeStyle = "#f2efcdbe";
  brush.lineWidth = 1.6;
  brush.beginPath();
  brush.moveTo(33, 128);
  brush.quadraticCurveTo(30, 58, 32, 2);
  brush.stroke();
  const leafMap = new T.CanvasTexture(leafImage);
  leafMap.colorSpace = T.SRGBColorSpace;
  leafMap.anisotropy = 4;

  const leaf = new T.BufferGeometry();
  const points = [
    0,0,0, -.16,.31,.035, .012,.33,.13, .18,.32,.023,
    -.14,.64,-.015, .022,.66,.071, .14,.60,-.018, .052,1,-.065,
  ];
  const uv = [
    .5,0, .09,.31, .5,.33, .96,.32, .14,.64, .52,.66, .85,.60, .58,1,
  ];
  leaf.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  leaf.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  leaf.setIndex([0,1,2, 0,2,3, 1,4,5, 1,5,2, 2,5,6, 2,6,3, 4,7,5, 5,7,6]);
  leaf.computeVertexNormals();
  const material = new T.MeshStandardMaterial({
    map: leafMap, roughness: .71, side: T.DoubleSide, emissive: "#758148", emissiveIntensity: .15,
  });
  // Shift the tips only. Each cluster follows the wind at a different phase.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = breeze;
    shader.vertexShader = "uniform float breeze;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      float wave = dot(instanceMatrix[3].xyz, vec3(.41, .26, .33));
      float tip = position.y * position.y;
      transformed.x += .18 * sin(wave + breeze * 1.75) * tip;
      transformed.z += .13 * cos(wave + breeze * 2.11) * tip;
    `);
  };
  const baseCount = mobile ? 59 : 74;
  const canopy = new T.InstancedMesh(leaf, material,
    clusters.reduce((total, branch) => total + baseCount * (branch.full ? 3 : 1), 0));
  const sample = new T.Object3D();
  const shaded = new T.Color("#304d21");
  const lit = new T.Color("#a4be66");
  const shadeColor = new T.Color();
  let instance = 0;
  for (const { center, spread, full } of clusters) {
    const rotation = random() * tau;
    const lean = .46 + random() * .34;
    const tint = random() * .32;
    const count = baseCount * (full ? 3 : 1);
    for (let i = 0; i < count; i++) {
      const angle = random() * tau;
      const y = random() * 2 - 1;
      const r = Math.cbrt(random()) * spread;
      const edge = Math.sqrt(1 - y * y) * r;
      const x = Math.sin(angle) * edge;
      const z = Math.cos(angle) * edge * lean;
      sample.position.copy(center);
      sample.position.x += x * Math.cos(rotation) + z * Math.sin(rotation);
      sample.position.y += y * r * .52 + (x / spread) ** 2 * spread * .19;
      sample.position.z += z * Math.cos(rotation) - x * Math.sin(rotation);
      sample.rotation.set((random() - .5) * 2.2 + .86, angle + rotation, (random() - .5) * 4.4);
      const length = (.48 + random() ** .7 * .84) * Math.sqrt(spread * .33);
      sample.scale.set(length * (.8 + random() * .32), length, length);
      sample.updateMatrix();
      canopy.setMatrixAt(instance, sample.matrix);
      shadeColor.copy(shaded).lerp(lit, tint + .21 * (y + 1) + .24 * random());
      canopy.setColorAt(instance++, shadeColor);
    }
  }
  canopy.receiveShadow = true;
  canopy.castShadow = !mobile;
  scene.add(canopy);

  const falling = new T.InstancedMesh(leaf, new T.MeshBasicMaterial({
    map: leafMap, color: "#ffce7b", side: T.DoubleSide,
  }), mobile ? 6 : 14);
  const drift = seeded(568);
  const origins = Array.from({ length: falling.count }, () => ({
    x: (drift() - .5) * 57, z: 11 + drift() * 15, phase: drift() * tau,
    velocity: 1.1 + drift(), offset: drift() * 52,
  }));
  const sprig = new T.Object3D();
  falling.frustumCulled = false;
  falling.onBeforeRender = () => {
    for (const [i, seed] of origins.entries()) {
      const t = breeze.value * seed.velocity;
      const angle = seed.phase + t;
      sprig.position.set(seed.x + 2.3 * Math.sin(angle), 48 - (seed.offset + t) % 52, seed.z + Math.cos(angle * .47));
      sprig.rotation.set(Math.cos(angle), angle * .7, .86 * Math.sin(angle * 1.25));
      sprig.scale.setScalar(.4 + .14 * Math.sin(seed.phase));
      sprig.updateMatrix();
      falling.setMatrixAt(i, sprig.matrix);
    }
    falling.instanceMatrix.needsUpdate = true;
  };
  scene.add(falling);
}

function addRockBanks(scene, materials, random, mobile) {
  const rock = new T.IcosahedronGeometry(1, 6);
  const positions = rock.attributes.position;
  const shades = [];
  const stone = new T.Color("#877d68");
  const moss = new T.Color("#53663c");
  const shade = new T.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const coarse = Math.sin(x * 10 + y * 4) * Math.cos(z * 8 - y * 3);
    const ridge = Math.sin(y * 25 + x * 9 + z * 4) * .046;
    const roughness = 1 + .13 * coarse + ridge;
    positions.setXYZ(i, x * roughness + y * .13, y * roughness + Math.sin(z * 9) * .052, z * roughness);
    const coverage = T.MathUtils.smoothstep(y + .51 * coarse, -.10, .82);
    shade.copy(stone).lerp(moss, coverage).multiplyScalar(.78 + .23 * (1 + coarse));
    shade.toArray(shades, shades.length);
  }
  rock.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  rock.computeVertexNormals();
  const rockMap = materials.floor.clone();
  rockMap.repeat.set(1.8, 1.25);
  const rockNormal = materials.floorNormal.clone();
  rockNormal.repeat.copy(rockMap.repeat);
  const material = new T.MeshStandardMaterial({
    map: rockMap, normalMap: rockNormal, normalScale: new T.Vector2(.84, .84),
    vertexColors: true, roughness: .98,
  });
  const banks = [
    [-13.8, 14.2, 2.0], [13.7, 15.2, 2.55], [-9.9, 4.2, 1.7], [5.55, 2.1, 1.0],
    [13.2, -13, 2.75], [-15.2, -12.0, 2.45], [-22.5, -27, 4.0], [23, -25.2, 3.6],
    [-31, -43, 3.9], [26.5, -37.2, 4.05], [-19.5, 27.4, 3.6], [20.1, 25.5, 3.9],
  ];
  const count = mobile ? 5 : 9;
  const rocks = new T.InstancedMesh(rock, material, banks.length * count);
  const sample = new T.Object3D();
  for (const [bankIndex, [x, z, size]] of banks.entries()) {
    for (let i = 0; i < count; i++) {
      const angle = random() * tau;
      const spread = i === 0 ? 0 : Math.sqrt(random()) * 4.8;
      const rx = x + Math.cos(angle) * spread;
      const rz = z + Math.sin(angle) * spread;
      const scale = i === 0 ? size : size * (.15 + random() * .48);
      sample.position.set(rx, terrainHeight(rx, rz) + scale * .09, rz);
      sample.rotation.set((random() - .5) * .75, angle, (random() - .5) * .66);
      sample.scale.set(scale * (1.2 + random() * .52), scale * (.44 + random() * .32), scale * (.72 + random() * .42));
      sample.updateMatrix();
      rocks.setMatrixAt(bankIndex * count + i, sample.matrix);
    }
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  scene.add(rocks);
}

const cloudNoise = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
               mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
  }
  float fbm(vec2 p) {
    return .57 * noise(p) + .25 * noise(p * 2.11) + .115 * noise(p * 4.27) + .055 * noise(p * 8.47);
  }
`;

function addAtmosphere(scene, source) {
  const sky = new T.Mesh(new T.SphereGeometry(480, 40, 24), new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { breeze, source: { value: source } },
    vertexShader: `
      varying vec3 vSky;
      void main() {
        vSky = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vSky;
      uniform float breeze;
      uniform vec3 source;
      ${cloudNoise}
      void main() {
        vec3 dir = normalize(vSky - cameraPosition);
        float height = smoothstep(-.04, .78, dir.y);
        vec3 light = normalize(source - cameraPosition);
        float alignment = max(0., dot(dir, light));
        float glow = pow(alignment, 24.);
        vec3 sky = mix(vec3(.049, .065, .083), vec3(.014, .021, .034), height);
        sky += vec3(1.43, .87, .36) * glow;
        vec2 p = dir.xz * 4.7 / max(.19, dir.y + .43);
        p.x += breeze * .013;
        float clouds = fbm(p + vec2(fbm(p * .8), fbm(p * .65 - 2.)) * 1.7);
        float fine = fbm(p * 2.1 + .14);
        float density = smoothstep(.36, .66, clouds * .71 + fine * .29);
        float rim = max(0., 1. - abs(density - .45) * 2.6);
        vec3 cloud = mix(vec3(.027, .032, .047), vec3(1.38, .79, .31), glow * (.45 + rim * .46));
        sky = mix(sky, cloud, density * .92 * smoothstep(-.10, .36, dir.y));
        sky += vec3(6.0, 4.25, 2.21) * pow(alignment, 410.);
        gl_FragColor = vec4(sky, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  sky.renderOrder = -2;
  scene.add(sky);

  const mist = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: {
      tint: { value: new T.Color("#9d896f") },
      density: { value: .42 },
      variation: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 tint;
      uniform float breeze;
      uniform float variation;
      uniform float density;
      ${cloudNoise}
      void main() {
        vec2 warp = (vUv - .5) * vec2(5.7, 2.1);
        warp.x += breeze * .029;
        float detail = fbm(warp + variation + vec2(fbm(warp * 1.25), 0.) * 1.6);
        float shape = 1. - length((vUv - .5) * vec2(2., 2.5));
        float alpha = smoothstep(-.08, .47, shape + (detail - .56) * .8) * smoothstep(0., .14, shape);
        gl_FragColor = vec4(tint * (.67 + detail * .73), alpha * density * (.54 + detail * .65));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const clouds = [
    [-47, 9, -84, 145, 17, .62], [42, 12, -92, 145, 21, .57], [-7, 3, -40, 125, 12, .46],
    [-18, 31, -54, 82, 15, .51], [22, 46, -39, 90, 18, .54], [5, 56, -49, 123, 22, .50],
    [-45, 58, -9, 78, 15, .22], [44, 42, -4, 84, 15, .18], [-36, 6, 29, 60, 10, .22],
    [-37, 87, -26, 127, 18, .38], [42, 99, -48, 149, 24, .44], [14, 113, 20, 97, 18, .23],
    [50, 7, 48, 74, 11, .24], [57, 18, 65, 104, 18, .24], [-61, 9, 81, 102, 20, .31],
  ];
  clouds.forEach(([x, y, z, width, height, density], index) => {
    const material = mist.clone();
    material.uniforms.breeze = breeze;
    material.uniforms.density.value = density;
    material.uniforms.variation.value = index * 2.9;
    const cloud = new T.Mesh(new T.PlaneGeometry(width, height), material);
    cloud.position.set(x, y, z);
    cloud.rotation.y = index % 2 ? -.15 : .22;
    scene.add(cloud);
  });
  mist.dispose();

  const random = seeded(29171);
  const dustPositions = [];
  const dustSizes = [];
  for (let i = 0; i < 330; i++) {
    const y = 4 + random() ** 1.8 * 76;
    dustPositions.push((random() - .50) * 67, y, 11 + random() * 66 - y * .4);
    dustSizes.push(1 + random() ** 3 * 2.9);
  }
  const dust = new T.BufferGeometry();
  dust.setAttribute("position", new T.Float32BufferAttribute(dustPositions, 3));
  dust.setAttribute("size", new T.Float32BufferAttribute(dustSizes, 1));
  scene.add(new T.Points(dust, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { breeze },
    vertexShader: `
      uniform float breeze;
      attribute float size;
      varying float fade;
      void main() {
        float phase = position.y + breeze * (.34 + size * .09);
        vec3 drift = vec3(1.56 * sin(phase), 1.8 * cos(phase * .68), sin(phase * .51));
        vec4 p = modelViewMatrix * vec4(position + drift, 1.);
        fade = exp(-abs(position.x) * .034) * min(1., 130. / max(1., -p.z));
        gl_PointSize = clamp(size * 115. / max(1., -p.z), 1., 4.);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      varying float fade;
      void main() {
        float edge = 1. - smoothstep(.07,.48,length(gl_PointCoord - .5));
        gl_FragColor = vec4(1., .69, .30, edge * fade * .42);
      }
    `,
  })));
}

function addMountains(scene, mobile) {
  const random = seeded(14813);
  const ranges = [
    { radius: 240, count: 19, elevation: 34, mass: 50, color: "#34464b" },
    { radius: 191, count: 14, elevation: 26, mass: 34, color: "#283738" },
    { radius: 154, count: 10, elevation: 15, mass: 19, color: "#263333" },
  ];
  for (const { radius, count, elevation, mass, color } of ranges) {
    const ridges = [];
    for (let peak = 0; peak < count; peak++) {
      const angle = peak / count * tau + radius * .04;
      const distance = radius + (random() - .5) * 25;
      const height = elevation * (.55 + random() * .95);
      const width = mass * (.65 + random() * .7);
      const depth = width * (.55 + random() * .42);
      const mountain = new T.PlaneGeometry(2, 2, mobile ? 24 : 40, mobile ? 20 : 34).rotateX(-Math.PI / 2);
      const points = mountain.attributes.position;
      const slope = .7 + random() * .55;
      const shift = random() * 7;
      for (let i = 0; i < points.count; i++) {
        const x = points.getX(i);
        const z = points.getZ(i);
        const a = Math.atan2(z, x);
        const r = Math.hypot(x, z) * (1.11 + .19 * Math.sin(a * 4 + shift) + .095 * Math.sin(a * 9));
        const cliff = Math.max(0, 1 - r ** .78) ** slope;
        const striation = .78 + .12 * Math.sin(x * 12 + z * 5 + shift) + .09 * Math.cos(a * 6 + r * 14);
        points.setXYZ(i, x * width, -3 + height * cliff * striation, z * depth);
      }
      mountain.rotateY(angle);
      mountain.translate(Math.cos(angle) * distance, 0, Math.sin(angle) * distance);
      mountain.computeVertexNormals();
      ridges.push(mountain);
    }
    const ridge = new T.Mesh(mergeGeometries(ridges), new T.MeshStandardMaterial({ color, roughness: 1, flatShading: false }));
    ridges.forEach((part) => part.dispose());
    scene.add(ridge);
  }
}

function naturalSetting(scene, materials, mobile) {
  const random = seeded(43251);
  const sun = new T.SpotLight("#ffcc82", 96000, 410, .86, .53, 2);
  sun.position.set(-9, 126, -94);
  sun.target.position.set(1, 27, 29);
  addAtmosphere(scene, sun.position);
  addMountains(scene, mobile);
  scene.fog = new T.FogExp2("#424352", .0045);
  scene.add(new T.HemisphereLight("#a3a9c8", "#5a3f35", .45));
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.normalBias = .10;
  sun.shadow.bias = -.00028;
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  scene.add(sun, sun.target);
  const rim = new T.DirectionalLight("#e8af73", .68);
  rim.position.set(-44, 32, -30);
  scene.add(rim);
  const bounce = new T.DirectionalLight("#c1acc1", .38);
  bounce.position.set(36, 32, 64);
  scene.add(bounce);
  const groundLight = new T.SpotLight("#ffcd8f", 4350, 102, .60, .64, 2);
  groundLight.position.set(-3, 35, 45);
  groundLight.target.position.set(8, 2, 53);
  const rootLight = new T.PointLight("#ffc480", 100, 45, 2);
  rootLight.position.set(-7, 8, 19);
  scene.add(groundLight, groundLight.target, rootLight);
  const floor = new T.PlaneGeometry(430, 430, mobile ? 134 : 196, mobile ? 134 : 196).rotateX(-Math.PI / 2);
  const vertices = floor.attributes.position;
  const colors = [];
  const dark = new T.Color("#4c5351");
  const light = new T.Color("#8e8c78");
  const color = new T.Color();
  const floorUV = floor.attributes.uv;
  const extent = 215;
  const concentrate = (value) => Math.sign(value) * extent * (.14 * Math.abs(value) + .86 * Math.abs(value) ** 2.45);
  for (let i = 0; i < vertices.count; i++) {
    const x = concentrate(vertices.getX(i) / extent);
    const z = concentrate(vertices.getZ(i) / extent);
    vertices.setXYZ(i, x, terrainHeight(x, z), z);
    floorUV.setXY(i, x / 240 + .5, z / 240 + .5);
    const texture = .48 + .26 * Math.sin(x * .32 + z * .22) * Math.cos(z * .62) + .17 * Math.cos(z * .44 - x * .71);
    color.copy(dark).lerp(light, texture);
    color.toArray(colors, colors.length);
  }
  floor.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  floor.computeVertexNormals();
  materials.floor.repeat.setScalar(57);
  materials.floorNormal.repeat.setScalar(57);
  const ground = new T.Mesh(floor, new T.MeshStandardMaterial({
    map: materials.floor, normalMap: materials.floorNormal, normalScale: new T.Vector2(1.2, 1.2),
    vertexColors: true, roughness: 1,
  }));
  ground.receiveShadow = true;
  scene.add(ground);

  const sample = new T.Object3D();
  const rocks = new T.InstancedMesh(new T.IcosahedronGeometry(1, 2),
    new T.MeshStandardMaterial({ roughness: .99 }), mobile ? 105 : 210);
  const grass = new T.InstancedMesh(new T.PlaneGeometry(.20,.95,1,2).translate(0,.475,0),
    new T.MeshStandardMaterial({ roughness: .91, side: T.DoubleSide }), mobile ? 540 : 1300);
  function scatter(mesh, min, max, bare, green) {
    for (let i = 0; i < mesh.count; i++) {
      const a = random() * tau;
      const r = lerp(min, max, Math.sqrt(random()));
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const scale = .16 + random() ** 3 * .83;
      sample.position.set(x, terrainHeight(x, z) - .055, z);
      sample.rotation.set(random() * .75, random() * tau, random() * .65);
      sample.scale.set(scale * (1 + random()), scale * .82, scale * (1 + random()));
      sample.updateMatrix();
      mesh.setMatrixAt(i, sample.matrix);
      mesh.setColorAt(i, color.copy(bare).lerp(green, random()));
    }
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  scatter(rocks, 4.2, 39, new T.Color("#3e4032"), new T.Color("#838567"));
  scatter(grass, 5.5, 45, new T.Color("#34443e"), new T.Color("#546451"));
  addRockBanks(scene, materials, random, mobile);
  return sun;
}

function makeFruit(scene, anchor, color, reach) {
  const stem = new T.Mesh(
    new T.TubeGeometry(new T.CatmullRomCurve3([anchor, anchor.clone().add(vec(.13,-.38,reach * .62)), anchor.clone().add(vec(0,-1.18,.42 + reach))]), 20, .043, 8, false),
    new T.MeshStandardMaterial({ color: "#877347", roughness: .85 }),
  );
  scene.add(stem);
  const body = new T.Group();
  const skin = new T.SphereGeometry(.49, 48, 40);
  const positions = skin.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const theta = Math.atan2(z, x);
    const rib = 1 + Math.sin(theta * 8 + y * 4) * .062 * (1 - (y / .49) ** 2);
    positions.setXYZ(i, x * rib * (.98 + y * .43), y * 1.26, z * rib * (.98 + y * .43));
  }
  skin.computeVertexNormals();
  const peel = new T.Mesh(skin, new T.MeshPhysicalMaterial({
    color, roughness: .41, clearcoat: .49, clearcoatRoughness: .25,
    emissive: color, emissiveIntensity: .21,
  }));
  peel.castShadow = true;
  body.add(peel);
  const base = anchor.clone().add(vec(0, -1.69, .43 + reach));
  body.position.copy(base);
  scene.add(body);
  return { body, peel, base };
}

function createOrbit(tree, texture) {
  const scene = new T.Scene();
  scene.background = new T.Color("#020305");
  const radius = 370;
  const sphere = new T.SphereGeometry(radius, 112, 80);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  const surface = new T.Mesh(sphere, new T.MeshStandardMaterial({ map: texture, roughness: .93 }));
  surface.position.y = -radius - .36;
  surface.rotation.set(.52, -1.14, .15);
  scene.add(surface);

  const shell = new T.Mesh(new T.SphereGeometry(radius * 1.021, 94, 64), new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `
      varying vec3 surfacePoint;
      varying vec3 surfaceNormal;
      void main() {
        surfacePoint = (modelMatrix * vec4(position, 1.)).xyz;
        surfaceNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * vec4(surfacePoint, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 surfacePoint;
      varying vec3 surfaceNormal;
      void main() {
        vec3 eye = normalize(cameraPosition - surfacePoint);
        vec3 normal = normalize(surfaceNormal);
        float rim = pow(1. - max(0., dot(eye, normal)), 5.);
        float day = smoothstep(-.24, .67, dot(normal, normalize(vec3(-.48,.79,.44))));
        vec3 glow = mix(vec3(.061,.138,.31), vec3(.24,.56,1.), day);
        gl_FragColor = vec4(glow, rim * (.21 + .57 * day));
        #include <colorspace_fragment>
      }
    `,
  }));
  shell.position.copy(surface.position);
  shell.renderOrder = 3;
  scene.add(shell);
  scene.add(tree.clone(true));
  const sunlight = new T.DirectionalLight("#ffe0b0", 3.1);
  sunlight.position.set(-510, 820, 465);
  scene.add(sunlight, new T.HemisphereLight("#91a7c1", "#211d25", .48));

  const random = seeded(81285);
  const starPositions = [];
  for (let i = 0; i < 950; i++) {
    const y = random() * 2 - 1;
    const angle = random() * tau;
    const edge = Math.sqrt(1 - y * y) * 2800;
    starPositions.push(Math.cos(angle) * edge, y * 2800, Math.sin(angle) * edge);
  }
  const starGeometry = new T.BufferGeometry();
  starGeometry.setAttribute("position", new T.Float32BufferAttribute(starPositions, 3));
  scene.add(new T.Points(starGeometry, new T.PointsMaterial({
    color: "#b6bac5", opacity: .55, transparent: true, size: 1.2, sizeAttenuation: false, depthWrite: false,
  })));
  return scene;
}

function createVolumetricRenderer(renderer, scene, orbit, camera, sun, mobile) {
  const hdr = renderer.extensions.has("EXT_color_buffer_float");
  const image = new T.WebGLRenderTarget(1, 1, {
    type: hdr ? T.HalfFloatType : T.UnsignedByteType,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const scatter = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const orbitImage = new T.WebGLRenderTarget(1, 1, { type: image.texture.type });
  const screen = new T.Scene();
  const lens = new T.Camera();
  const vertexShader = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0., 1.);
    }
  `;
  const cameraInverse = new T.Matrix4();
  const fogPass = new T.ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    uniforms: {
      sceneDepth: { value: image.depthTexture },
      shadowDepth: { value: null },
      shadowTransform: { value: sun.shadow.matrix },
      cameraInverse: { value: cameraInverse },
      eye: { value: camera.position },
      source: { value: sun.position },
    },
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D sceneDepth;
      uniform highp sampler2DShadow shadowDepth;
      uniform mat4 shadowTransform;
      uniform mat4 cameraInverse;
      uniform vec3 eye;
      uniform vec3 source;
      ${cloudNoise}
      const int steps = ${mobile ? 24 : 38};
      void main() {
        float depth = texture2D(sceneDepth, vUv).r;
        vec4 world = cameraInverse * vec4(vUv * 2. - 1., depth * 2. - 1., 1.);
        vec3 segment = world.xyz / world.w - eye;
        vec3 direction = normalize(segment);
        float limit = min(275., length(segment));
        float stride = limit / float(steps);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        float sum = 0.;
        for (int i = 0; i < steps; i++) {
          float travel = (float(i) + jitter) * stride;
          vec3 p = eye + direction * travel;
          vec4 projected = shadowTransform * vec4(p, 1.);
          vec3 uv = projected.xyz / projected.w;
          if (projected.w <= 0. || min(uv.x, uv.y) <= 0. || max(uv.x, uv.y) >= 1. || uv.z >= 1.) continue;
          float lit = texture(shadowDepth, vec3(uv.xy, uv.z - .00022));
          vec3 toSource = source - p;
          float angle = max(0., dot(normalize(toSource), direction));
          float phase = .21 + .79 * pow(angle, 4.);
          float illumination = 10100. / (dot(toSource, toSource) + 4600.);
          float radius = length(vec2((p.x + 3.) * 1.05, (p.z - 3.) * .54));
          float layer = .28 + .49 * exp(-max(0.,p.y) / 30.) + .54 * exp(-pow((p.y-70.) / 38., 2.));
          float grain = .45 + .92 * noise(p.xz * .062 + p.y * vec2(.08, -.037));
          float fog = layer * grain * exp(-radius * .020) * smoothstep(-2., 1., p.y);
          vec2 opening = source.xz + (p.xz - source.xz) * 62. / max(8., source.y - p.y);
          float slit = pow(max(0., cos(opening.x * .49 + .75 * sin(opening.y * .11))), 9.);
          float fan = slit * exp(-pow((opening.y + 12.) / 41., 2.)) * exp(-pow(opening.x / 35., 2.));
          fan *= (1. - smoothstep(28., 83., p.y)) * smoothstep(-.7, 6., p.y);
          float transmission = lit * .58 + fan * (.72 + lit * 1.46);
          sum += transmission * fog * phase * illumination * exp(-travel * .0026);
        }
        gl_FragColor = vec4(clamp(sum * stride * .025, 0., 1.), 0., 0., 1.);
      }
    `,
  });
  const composite = new T.ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    uniforms: {
      picture: { value: image.texture },
      orbitPicture: { value: orbitImage.texture },
      orbitAmount: { value: 0 },
      shafts: { value: scatter.texture },
      texel: { value: new T.Vector2() },
      useHdr: { value: hdr ? 1 : 0 },
    },
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D picture;
      uniform sampler2D orbitPicture;
      uniform float orbitAmount;
      uniform sampler2D shafts;
      uniform vec2 texel;
      uniform float breeze;
      uniform float useHdr;
      void main() {
        vec3 color = texture2D(picture, vUv).rgb;
        float light = texture2D(shafts, vUv).r * .50;
        light += texture2D(shafts, vUv + texel * vec2(1., 0.)).r * .125;
        light += texture2D(shafts, vUv + texel * vec2(-1., 0.)).r * .125;
        light += texture2D(shafts, vUv + texel * vec2(0., 1.)).r * .125;
        light += texture2D(shafts, vUv + texel * vec2(0., -1.)).r * .125;
        vec2 edge = (vUv - .5) * vec2(1., .81);
        float vignette = 1. - .63 * smoothstep(.22, .64, length(edge));
        float sunbeam = sin(vUv.x * 11. - vUv.y * 6. + .48 * breeze);
        light *= 1. + .13 * sunbeam;
        color *= 1. + .025 * sunbeam * smoothstep(.07, .6, light);
        color += vec3(1.00, .68, .31) * light * mix(.76, 1.16, useHdr);
        vec3 result = color * vignette;
        if (orbitAmount > 0.) {
          result = mix(result, texture2D(orbitPicture, vUv).rgb, orbitAmount);
        }
        gl_FragColor = vec4(result, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  composite.uniforms.breeze = breeze;
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), composite);
  quad.frustumCulled = false;
  screen.add(quad);
  const resolution = new T.Vector2();
  return {
    resize() {
      renderer.getDrawingBufferSize(resolution);
      image.setSize(resolution.x, resolution.y);
      orbitImage.setSize(resolution.x, resolution.y);
      const scale = mobile ? .42 : .48;
      const width = Math.max(1, Math.round(resolution.x * scale));
      const height = Math.max(1, Math.round(resolution.y * scale));
      scatter.setSize(width, height);
      composite.uniforms.texel.value.set(1 / width, 1 / height);
    },
    render(orbitAmount) {
      if (orbitAmount >= 1) {
        renderer.render(orbit, camera);
        return;
      }
      renderer.setRenderTarget(image);
      renderer.render(scene, camera);
      cameraInverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      fogPass.uniforms.shadowDepth.value = sun.shadow.map.depthTexture;
      quad.material = fogPass;
      renderer.setRenderTarget(scatter);
      renderer.render(screen, lens);
      if (orbitAmount > 0) {
        renderer.setRenderTarget(orbitImage);
        renderer.render(orbit, camera);
      }
      composite.uniforms.orbitAmount.value = orbitAmount;
      quad.material = composite;
      renderer.setRenderTarget(null);
      renderer.render(screen, lens);
    },
  };
}

// Yield between scene-building steps. If the visitor has moved on, wait until the
// tree is visible again before creating a GPU context or uploading its textures.
async function nextSceneStep() {
  if (globalThis.scheduler?.yield) await scheduler.yield();
  else await new Promise(resolve => setTimeout(resolve, 0));
  if (sceneWanted()) return;
  await new Promise(resolve => { resumeBuild = resolve; });
}

async function startTree() {
  const mobile = matchMedia("(pointer: coarse)").matches;
  const [materials, earth, gltf] = await Promise.all([
    loadSurfaces(),
    loadTexture(new T.TextureLoader(), "https://lookstar945-media.pages.dev/view/jianmu-earth.jpg"),
    window.MediaRoutes.blob("https://lookstar945-media.pages.dev/view/jianmu-blender.glb?v=light", "model/gltf-binary")
      .then(file => file.arrayBuffer()).then(data => new GLTFLoader().parseAsync(data, "")).catch((error) => {
      console.warn("建木 Blender 模型加载失败，改用程序生成模型。", error);
      return null;
    }),
  ]);
  await nextSceneStep();
  const scene = new T.Scene();
  const sun = naturalSetting(scene, materials, mobile);
  await nextSceneStep();
  const treeModel = new T.Group();
  if (gltf) {
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    treeModel.add(gltf.scene);
  }
  const anchors = growTree(treeModel, materials, mobile, gltf?.scene);
  const fruits = anchors.map(({ anchor, reach }, index) => makeFruit(scene, anchor, catalog[index].dataset.fruit, reach));
  const fruitLight = new T.PointLight(0xffcc77, 0, 9, 1.6);
  scene.add(treeModel, fruitLight);
  await nextSceneStep();
  const renderer = new T.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.6 : 1.5));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  await nextSceneStep();
  const orbit = createOrbit(treeModel, earth);
  const camera = new T.PerspectiveCamera(56, 1, .35, 5600);
  const lighting = createVolumetricRenderer(renderer, scene, orbit, camera, sun, mobile);
  const nearest = Math.log(28);
  const farthest = Math.log(1140);
  const home = { azimuth: .22, pitch: 0, zoom: Math.log(55) };
  const target = { ...home };
  const view = { ...home };
  const canvas = renderer.domElement;
  const projected = vec();
  const travel = vec();
  const lookAt = vec(-1.4, 31, 0);
  let orbitAmount = 0;
  let showFruit = true;
  let size;
  let visible = false;
  let animation = 0;
  let dirty = true;
  let lastTime = 0;
  let harvest = null;
  let picked = null;
  let entering = !reduced.matches;
  let lastDraw = 0;
  let ambientInterval = mobile ? 66 : 45;
  let ambientTimer;
  function stopIntro() {
    entering = false;
    dirty = true;
    requestFrame();
  }
  stage.addEventListener("pointerdown", stopIntro, { once: true });
  stage.addEventListener("keydown", stopIntro, { once: true });
  let pointer = null;

  function resize() {
    const next = mount.getBoundingClientRect();
    if (!next.width || !next.height) return;
    size = next;
    camera.aspect = size.width / size.height;
    camera.fov = camera.aspect < .86 ? 68 : 56;
    camera.updateProjectionMatrix();
    renderer.setSize(size.width, size.height, false);
    lighting.resize();
    dirty = true;
    requestFrame();
  }

  function updateView() {
    const scale = Math.exp(view.zoom);
    const arrival = entering ? Math.max(0, 1 - breeze.value / 2.4) ** 3 : 0;
    // Frame the outermost two fruits on a tall phone without moving the orbit transition.
    const portrait = clamp(.80 / camera.aspect, 1, 2.2);
    const distance = scale * lerp(portrait, 1, T.MathUtils.smoothstep(scale, 60, 160)) * (1 + .13 * arrival);
    const rising = T.MathUtils.smoothstep(view.zoom, Math.log(62), Math.log(262));
    orbitAmount = T.MathUtils.smoothstep(view.zoom, Math.log(225), Math.log(385));
    const beyondClouds = T.MathUtils.smoothstep(view.zoom, Math.log(235), farthest);
    const x = Math.sin(view.azimuth) * distance;
    const z = Math.cos(view.azimuth) * distance;
    const eyeHeight = 5.6 + 3.4 * arrival + 83 * rising + 285 * beyondClouds;
    camera.position.set(x, Math.max(terrainHeight(x, z) + 3.2, eyeHeight), z);
    lookAt.x = lerp(camera.aspect < .86 ? 2.2 : -4.8, 0, rising);
    const localAim = lerp(28, 65, rising);
    lookAt.y = lerp(localAim, -300, beyondClouds) + view.pitch * lerp(58, 380, beyondClouds);
    camera.lookAt(lookAt);
    camera.updateMatrixWorld();
    showFruit = scale < 116;
    stage.dataset.view = orbitAmount > .54 ? "orbit" : scale >= 117 ? "canopy" : "ground";
  }

  function positionMarkers() {
    for (const [index, fruit] of fruits.entries()) {
      const marker = markers[index];
      projected.copy(fruit.body.position).project(camera);
      const x = (projected.x * .5 + .5) * size.width;
      const y = (.5 - projected.y * .5) * size.height;
      const facing = (fruit.base.x * camera.position.x + fruit.base.z * camera.position.z) > -44;
      marker.hidden = !showFruit || !facing || projected.z >= 1 || x < 23 || x > size.width - 23 || y < 23 || y > size.height - 46;
      marker.style.translate = x + "px " + y + "px";
    }
  }

  function requestFrame() {
    clearTimeout(ambientTimer);
    if (!animation && size && (visible || harvest) && !document.hidden && !busy()) animation = requestAnimationFrame(render);
  }

  function render(time) {
    animation = 0;
    if ((!visible && !harvest) || document.hidden || busy()) return;
    // Leave the last close-up on screen for a paint before the modal covers it.
    if (harvest?.arrived) {
      picked = { index: harvest.index, fruit: harvest.fruit };
      harvest = null;
      openProject(picked.index);
      return;
    }
    const dt = lastTime ? Math.min(.095, (time - lastTime) / 1000) : 0;
    lastTime = time;
    if (!reduced.matches) breeze.value += dt;
    if (entering && (breeze.value >= 2.4 || reduced.matches)) stopIntro();
    let moving = dirty || entering;
    for (const key of Object.keys(view)) {
      if (Math.abs(view[key] - target[key]) < .0006) continue;
      view[key] = lerp(view[key], target[key], reduced.matches ? 1 : 1 - Math.exp(-15 * dt));
      moving = true;
    }
    if (moving) updateView();
    if (harvest) {
      const { fruit, returning, index } = harvest;
      // Count rendered frames. A slow shader compile or a background tab must not skip the flight.
      harvest.elapsed += clamp(time - (harvest.last ?? time), 0, 80);
      harvest.last = time;
      const progress = reduced.matches ? 1 : Math.min(1, harvest.elapsed / (returning ? 510 : 740));
      const travelTime = returning ? 1 - progress : progress;
      const eased = 1 - (1 - travelTime) ** 3;
      travel.subVectors(lookAt, camera.position).setLength(8.4).add(camera.position);
      fruit.body.position.copy(fruit.base).lerp(travel, eased);
      fruit.body.position.y += Math.sin(travelTime * Math.PI) * 1.4;
      fruit.body.rotation.y = travelTime * 3.5;
      fruit.body.scale.setScalar(1 + 1.15 * eased);
      if (progress === 1) {
        if (returning) {
          harvest = null;
          stage.removeAttribute("data-harvesting");
          if (returnFocus === markers[index]) markers[index].focus({ preventScroll: true });
        } else {
          harvest.arrived = true;
        }
      }
      moving = true;
    }
    if (moving) positionMarkers();
    const ambient = !reduced.matches && visible && orbitAmount < 1;
    if (moving || (ambient && time - lastDraw >= ambientInterval)) {
      const t = breeze.value;
      fruits.forEach(({ peel, lit }, index) => {
        const wake = entering ? T.MathUtils.smoothstep(t, index * .23, index * .23 + .95) : 1;
        peel.material.emissiveIntensity = lit ? 1.45 : .29 + wake * (.42 + .17 * Math.sin(t * 1.4 + index * 2.1));
      });
      const before = performance.now();
      lighting.render(orbitAmount);
      lastDraw = time;
      ambientInterval = clamp(.9 * ambientInterval + .1 * (performance.now() - before) * 2, mobile ? 65 : 42, 155);
    }
    dirty = false;
    if (moving) requestFrame();
    else if (ambient) ambientTimer = setTimeout(requestFrame, Math.max(0, ambientInterval - (performance.now() - lastDraw) - 6));
  }

  function putBack() {
    if (!picked) return;
    stage.dataset.harvesting = "return";
    harvest = { ...picked, returning: true, elapsed: 0 };
    picked = null;
    requestFrame();
  }
  function pick(index, origin) {
    if (harvest) {
      const body = harvest.fruit.body;
      body.position.copy(harvest.fruit.base);
      body.rotation.y = 0;
      body.scale.setScalar(1);
      harvest = null;
      stage.removeAttribute("data-harvesting");
      dirty = true;
    }
    const fruit = fruits[index];
    const rect = stage.getBoundingClientRect();
    const center = rect.top + rect.height / 2;
    if (reduced.matches || !visible || markers[index].hidden || center < rect.height * .16 ||
        center > innerHeight - rect.height * .16) return false;
    entering = false;
    Object.assign(target, view);
    harvest = { index, fruit, origin, returning: false, elapsed: 0 };
    stage.dataset.harvesting = "tree";
    requestFrame();
    return true;
  }

  function rotate(dx, dy) {
    target.azimuth -= dx * .0058;
    target.pitch = clamp(target.pitch + dy * .004, -.32, .85);
    requestFrame();
  }
  function zoom(factor) {
    target.zoom = clamp(target.zoom + Math.log(factor), nearest, farthest);
    requestFrame();
  }

  canvas.setAttribute("aria-hidden", "true");
  mount.append(canvas);
  mount.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, active: false };
    mount.setPointerCapture(event.pointerId);
  });
  mount.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!pointer.active && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) < 6) return;
    pointer.active = true;
    stage.dataset.dragging = "";
    rotate(dx, dy);
  });
  mount.addEventListener("lostpointercapture", () => {
    pointer = null;
    stage.removeAttribute("data-dragging");
  });
  mount.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") rotate(-32, 0);
    else if (event.key === "ArrowRight") rotate(32, 0);
    else if (event.key === "ArrowUp") rotate(0, 25);
    else if (event.key === "ArrowDown") rotate(0, -25);
    else if (event.key === "+" || event.key === "=") zoom(.83);
    else if (event.key === "-") zoom(1.2);
    else return;
    event.preventDefault();
  });
  stage.addEventListener("wheel", (event) => {
    if (document.activeElement !== mount || event.ctrlKey) return;
    event.preventDefault();
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
    zoom(Math.exp(clamp(event.deltaY * multiplier * .0025, -.34, .34)));
  }, { passive: false });
  section.querySelector("#tree-zoom-in").addEventListener("click", () => zoom(.79));
  section.querySelector("#tree-zoom-out").addEventListener("click", () => zoom(1.25));
  section.querySelector("#tree-reset").addEventListener("click", () => {
    Object.assign(target, home, { azimuth: home.azimuth + Math.round((view.azimuth - home.azimuth) / tau) * tau });
    Object.assign(view, target);
    dirty = true;
    requestFrame();
  });
  markers.forEach((marker, index) => {
    const highlight = (active) => {
      const fruit = fruits[index];
      fruit.lit = active;
      fruitLight.intensity = active ? 32 : 0;
      fruitLight.color.copy(fruit.peel.material.color);
      fruitLight.position.copy(fruit.base);
      dirty = true;
      requestFrame();
    };
    marker.addEventListener("pointerenter", () => highlight(true));
    marker.addEventListener("pointerleave", () => highlight(false));
    marker.addEventListener("focus", () => highlight(true));
    marker.addEventListener("blur", () => highlight(false));
  });
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio > .02;
    if (visible) {
      lastTime = 0;
      dirty = true;
      requestFrame();
    }
    else clearTimeout(ambientTimer);
  }, { threshold: [0, .02] });
  observer.observe(stage);
  new ResizeObserver(resize).observe(mount);
  document.addEventListener("visibilitychange", requestFrame);
  for (const dialog of [viewer, gameViewer]) dialog.addEventListener("close", () => {
    if (tree) putBack();
    lastTime = 0;
    requestFrame();
  });
  reduced.addEventListener("change", requestFrame);
  canvas.addEventListener("webglcontextlost", () => {
    cancelAnimationFrame(animation);
    observer.disconnect();
    visible = false;
    tree = null;
    if (harvest && !harvest.returning) flyFromSelection(harvest.index, harvest.origin);
    else if (stage.dataset.harvesting !== "flight") stage.removeAttribute("data-harvesting");
    harvest = null;
    picked = null;
    mount.removeAttribute("tabindex");
    stage.removeAttribute("data-live");
    for (const marker of markers) marker.hidden = true;
    canvas.remove();
    status.textContent = "三维视图已中断，可从果实图鉴打开视频。";
  }, { once: true });
  resize();
  updateView();
  lighting.render(orbitAmount);
  positionMarkers();
  mount.tabIndex = 0;
  stage.dataset.live = "";
  status.textContent = "";
  return { pick };
}

const cinemaScreen = document.querySelector("#cinema-player");
let inView = false;
let screening = false;
let started = false;
let resumeBuild;
function sceneWanted() {
  return inView && !screening && !document.hidden && !busy();
}
function checkScene() {
  if (!sceneWanted()) return;
  if (started) {
    resumeBuild?.();
    resumeBuild = null;
    return;
  }
  started = true;
  startTree().then((scene) => { tree = scene; }).catch((error) => {
    console.warn("建木场景加载失败", error);
    status.textContent = "当前浏览器无法加载三维视图，可从果实图鉴打开作品。";
  }).finally(() => {
    starter.disconnect();
    document.removeEventListener("visibilitychange", checkScene);
    viewer.removeEventListener("close", checkScene);
    gameViewer.removeEventListener("close", checkScene);
  });
}
const starter = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.target === stage) inView = entry.intersectionRatio >= .14;
    else screening = entry.intersectionRatio >= .42;
  }
  checkScene();
}, { threshold: [.14, .42] });
starter.observe(stage);
starter.observe(cinemaScreen);
document.addEventListener("visibilitychange", checkScene);
viewer.addEventListener("close", checkScene);
gameViewer.addEventListener("close", checkScene);
