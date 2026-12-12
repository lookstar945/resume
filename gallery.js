// Leave initial previews on GitHub Pages so visitors never wait for a cross-origin probe.
window.portfolioMedia = (() => {
  const root = 'https://lookstar-resume-media.resume-media.workers.dev';
  let connected = false;
  const variants = new Set();
  const filename = url => url.split('?')[0].split('/').pop();
  const local = url => 'assets/' + filename(url);
  const remote = url => root + '/view/' + filename(url);
  const normal = url => connected ? remote(url) : local(url);
  const available = url => connected && variants.has(filename(url));
  const probe = new AbortController();
  const timer = setTimeout(() => probe.abort(), 6500);
  fetch(root + '/availability', { credentials: 'omit', signal: probe.signal })
    .then(response => response.ok ? response.json() : null)
    .then(names => {
      if (probe.signal.aborted || !Array.isArray(names)) return;
      for (const name of names) variants.add(name);
      connected = true;
      window.dispatchEvent(new Event('portfolio-ready'));
    }).catch(() => {}).finally(() => clearTimeout(timer));
  async function detail(url, init) {
    if (connected) {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      const timeout = setTimeout(cancel, 7000);
      init.signal.addEventListener('abort',cancel,{once:true});
      try {
        const r = await fetch(remote(url),{...init,signal:controller.signal});
        if (r.ok) return r;
      } catch (e) { if (init.signal.aborted) throw e; }
      finally { clearTimeout(timeout); init.signal.removeEventListener('abort',cancel); }
    }
    return fetch(local(url),init);
  }
  function watchdog(video, fallback) {
    let timeout, notice, lastByte;
    video.addEventListener('progress',()=>{lastByte=performance.now()});
    const host=video.closest('.tree-player');
    const clear = () => {
      clearTimeout(timeout);
      clearTimeout(notice);
      host?.removeAttribute('data-buffering');
    };
    const arm = () => {
      clear();
      if (host && video.getAttribute('src')) {
        notice=setTimeout(() => {
          if (video.readyState < 3 && (!video.paused || !video.readyState)) host.setAttribute('data-buffering','正在缓冲…');
        },1500);
      }
      if (video.src.startsWith(root+'/') && (!video.paused || video.readyState < 1)) {
        const address = video.src;
        lastByte=performance.now();
        const cutoff=video.dataset.manual==='true'?90000:18000;
        const check = () => {
          if (address === video.src && video.readyState < 3 && (!video.paused || video.readyState < 1)) {
            const remaining=cutoff-(performance.now()-lastByte);
            if(remaining>0)timeout=setTimeout(check,remaining+1);
            else fallback();
          }
        };
        timeout = setTimeout(check,cutoff);
      }
    };
    for (const event of ['loadstart','waiting','seeking','stalled']) video.addEventListener(event,arm);
    for (const event of ['canplay','playing','error','emptied','ended']) video.addEventListener(event,clear);
  }
  return {normal, local, remote, available, detail, watchdog, isRemote: url => url.startsWith(root+'/')};
})();


const stage = document.querySelector("#gallery-scene");
const viewport = document.querySelector("#gallery-viewport");
const overview = document.querySelector("#art-index");
const indexGrid = overview.querySelector(".index-grid");
const galleryToggle = document.querySelector("#gallery-toggle");
const galleryIndex = document.querySelector("#gallery-index");
const galleryCounter = document.querySelector(".gallery-counter");
const galleryStatus = document.querySelector("#gallery-status");
const viewer = document.querySelector("#art-viewer");
const viewerImage = document.querySelector("#viewer-image");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const pointerMotion = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
const viewOnlyMedia = ".index-grid img, .gallery-frame, #viewer-image, #cinema-player, .screening img, #tree-viewer video";
for (const type of ["contextmenu", "dragstart"]) {
  document.addEventListener(type, (event) => {
    if (event.target.closest(viewOnlyMedia)) event.preventDefault();
  });
}
const works = [...document.querySelector("#artwork-catalog").content.children].map((item) => ({
  ...item.dataset,
  description: item.textContent.trim(),
  thumb: item.dataset.file.split(".jpg")[0] + "-thumb.jpg",
  preview: item.dataset.file.replace(".jpg", "-small.jpg"),
}));

let current = 0;
let autoplay = !reducedMotion.matches;
let stageVisible = false;
let stageHovered = false;
let timer;
let gesture = null;
let ignoreClick = false;
let transition = null;
let animationFrame = 0;
let enlargedIndex = 0;
let viewerScale = 1;
let viewerX = 0;
let viewerY = 0;
const nativeButton = viewer.querySelector(".art-native");
const fingers = new Map();
let nativeWidth = 0;
let pinch = null;
let currentPanel = viewport.querySelector(".is-current");
let incomingPanel = viewport.querySelector(".is-incoming");
let currentWash = stage.querySelector(".gallery-background.is-current");
let incomingWash = stage.querySelector(".gallery-background.is-incoming");

const wrap = (index, length = works.length) => ((index % length) + length) % length;
const number = (index) => String(index).padStart(2, "0");
let cardAspect = 1.7;
const travelRatio = .62;
const orbitSlots = [-3, -2, -1, 0, 1, 2, 3];

function updateCounter() {
  galleryIndex.textContent = number(current + 1);
  galleryCounter.style.setProperty("--fraction", (current + 1) / works.length);
}
document.querySelector("#gallery-total").textContent = number(works.length);
updateCounter();

function updateAutoplay() {
  clearTimeout(timer);
  const label = autoplay ? "暂停轮播" : "开始轮播";
  galleryToggle.title = label;
  galleryToggle.setAttribute("aria-label", label);
  galleryToggle.toggleAttribute("data-paused", !autoplay);
  if (autoplay && stageVisible && !document.hidden && !viewer.open && !overview.open &&
      !gesture && !transition && !stageHovered && !stage.matches(":focus-within")) {
    timer = setTimeout(() => playNext(1, false), 6000);
  }
}
galleryToggle.addEventListener("click", () => {
  autoplay = !autoplay;
  updateAutoplay();
});
document.querySelector("#gallery-prev").addEventListener("click", () => playNext(-1));
document.querySelector("#gallery-next").addEventListener("click", () => playNext(1));

function createThumbnail(work, index) {
  const button = document.createElement("button");
  const img = document.createElement("img");
  img.crossOrigin = "anonymous";
  button.type = "button";
  button.dataset.index = index;
  img.loading = "lazy";
  img.decoding = "async";
  img.alt = work.description;
  img.src = work.thumb;
  img.draggable = false;
  button.append(img, number(index + 1));
  return button;
}

document.querySelector(".index-open").addEventListener("click", () => {
  if (!indexGrid.childElementCount) indexGrid.replaceChildren(...works.map(createThumbnail));
  indexGrid.querySelector("[aria-current]")?.removeAttribute("aria-current");
  const selected = indexGrid.children[current];
  selected.setAttribute("aria-current", "true");
  overview.showModal();
  selected.scrollIntoView({ block: "center", behavior: "instant" });
  updateAutoplay();
});
overview.querySelector(".index-bar button").addEventListener("click", () => overview.close());
overview.addEventListener("close", updateAutoplay);
indexGrid.addEventListener("click", (event) => {
  const item = event.target.closest("button");
  if (item) openWork(Number(item.dataset.index));
});

function createFrame(index, main) {
  const work = works[index];
  const frame = document.createElement("button");
  const img = document.createElement("img");
  img.crossOrigin = "anonymous";
  frame.className = main ? "gallery-frame is-main" : "gallery-frame";
  frame.type = "button";
  frame.dataset.frame = index;
  frame.style.setProperty("--frame-ratio", Number(work.width) / Number(work.height));
  frame.setAttribute("aria-label", (main ? "打开" : "聚焦") + "第 " + (index + 1) + " 张作品，" + work.description);
  img.decoding = "async";
  img.fetchPriority = main ? "high" : "low";
  img.src = main ? work.preview : work.thumb;
  img.width = Number(work.width);
  img.height = Number(work.height);
  img.alt = work.description;
  img.draggable = false;
  frame.append(img);
  return frame;
}

function renderPanel(panel, index, initialFrame) {
  const cards = orbitSlots.map((slot) => {
    const frame = slot === 0 && initialFrame ? initialFrame : createFrame(wrap(index + slot), slot === 0);
    frame.classList.add("orbit-card");
    frame.dataset.slot = slot;
    if (Math.abs(slot) > 2) {
      frame.inert = true;
      frame.setAttribute("aria-hidden", "true");
    }
    return frame;
  });
  panel.classList.add("is-orbit");
  panel.replaceChildren(...cards);
  positionOrbit(cards);
}

// Compress the orbit around a portrait so that its neighbours stay in reach.
function positionOrbit(cards, progress = 0) {
  const centre = cards[3];
  const next = cards[3 + Math.sign(progress)];
  const proportion = (card) => {
    const work = works[card.dataset.frame];
    return Math.min(1, work.width / work.height / cardAspect);
  };
  const focused = proportion(centre) + (proportion(next) - proportion(centre)) * Math.abs(progress);
  for (const card of cards) {
    const slot = Number(card.dataset.slot) - progress;
    const side = Math.sign(slot);
    const distance = Math.abs(slot);
    const step = 28 + 46 * focused + 13 * (proportion(card) - .5);
    card.style.setProperty("--seat-x", side * (step * Math.min(1, distance) + 49 * Math.max(0, distance - 1)) + "%");
    card.style.setProperty("--seat-y", (2 * distance) + "%");
    card.style.setProperty("--seat-z", -(205 * distance + 38 * distance ** 2));
    card.style.setProperty("--seat-angle", (-side * Math.min(50, 31 * distance)) + "deg");
    card.style.opacity = Math.max(0, 1 - distance * .43);
  }
}

function setWash(element, index) {
  element.style.setProperty("--gallery-wash", 'url("' + works[index].preview.replace("-small.jpg", "-wash.jpg") + '")');
}

// Start with the lightweight previews. Load the original only when it adds visible detail.
function refineMainImage() {
  const image = currentPanel.querySelector(".is-main img");
  const { file: source, width, height } = works[current];
  const pixels = Math.max(image.offsetWidth / width, image.offsetHeight / height) * Math.max(width, height);
  if (navigator.connection?.saveData || image.src.endsWith(source) || image.src.endsWith(window.portfolioMedia.normal(source)) ||
      pixels * window.devicePixelRatio <= 1920) return;
  const original = new Image();
  original.crossOrigin = "anonymous";
  original.src = window.portfolioMedia.normal(source);
  original.decode().then(() => {
    if (currentPanel.contains(image)) image.src = original.src;
  }).catch(() => {});
}

function prepareTransition(index, direction) {
  renderPanel(incomingPanel, index);
  setWash(incomingWash, index);
  const rotating = index === wrap(current + direction);
  transition = { index, direction, rotating, progress: 0, commit: false, announce: false };
  stage.dataset.travel = "";
}

function paintTransition(progress) {
  transition.progress = progress;
  const { direction, rotating } = transition;
  const depth = reducedMotion.matches ? 0 : 1;
  const offset = travelRatio * 100;
  const remaining = 1 - progress;
  const cameraDepth = Math.sin(progress * Math.PI) * depth;
  if (rotating) {
    positionOrbit(currentPanel.children, direction * progress * depth);
  } else {
    const depthUnit = " * clamp(.58px, .1vw, 1.15px)";
    currentPanel.style.transform = "translate3d(" + (-direction * progress * offset) + "%, 0, calc(" +
      (progress * depth * 210) + depthUnit + ")) rotateY(" + (direction * progress * depth * 39) + "deg)";
    incomingPanel.style.transform = "translate3d(" + (direction * remaining * (offset + 17 * depth)) + "%, 0, calc(" +
      (-remaining * depth * 740) + depthUnit + ")) rotateY(" + (-direction * remaining * depth * 43) + "deg)";
    currentPanel.style.opacity = 1 - progress ** 1.75;
    incomingPanel.style.opacity = Math.min(1, progress * 1.82);
  }
  stage.style.setProperty("--room-pan", (-direction * cameraDepth * 54) + "px");
  stage.style.setProperty("--room-z", (cameraDepth * 120) + "px");
  currentWash.style.transform = "translateX(" + (-direction * progress * depth * 6) + "%)";
  incomingWash.style.transform = "translateX(" + (direction * (1 - progress) * depth * 6) + "%)";
  incomingWash.style.opacity = progress;
}

function finishTransition() {
  if (!transition) return;
  cancelAnimationFrame(animationFrame);
  const { index, commit, announce } = transition;
  transition = null;

  if (commit) {
    const restoreFocus = currentPanel.contains(document.activeElement);
    current = index;
    updateCounter();
    currentPanel.classList.replace("is-current", "is-incoming");
    incomingPanel.classList.replace("is-incoming", "is-current");
    currentPanel.inert = true;
    currentPanel.setAttribute("aria-hidden", "true");
    incomingPanel.inert = false;
    incomingPanel.removeAttribute("aria-hidden");
    [currentPanel, incomingPanel] = [incomingPanel, currentPanel];
    [currentWash, incomingWash] = [incomingWash, currentWash];
    currentWash.classList.replace("is-incoming", "is-current");
    incomingWash.classList.replace("is-current", "is-incoming");
    refineMainImage();
    if (restoreFocus) currentPanel.querySelector(".is-main").focus({ preventScroll: true });
    if (announce) {
      galleryStatus.textContent = "第 " + (current + 1) + " 张，共 " + works.length + " 张。" + works[current].description;
    }
  }

  for (const element of [currentPanel, incomingPanel, currentWash, incomingWash]) {
    element.style.removeProperty("transform");
    element.style.removeProperty("opacity");
  }
  incomingPanel.replaceChildren();
  if (!commit) positionOrbit(currentPanel.children);
  delete stage.dataset.travel;
  stage.style.removeProperty("--room-pan");
  stage.style.removeProperty("--room-z");
  updateAutoplay();
}

function settleTransition(commit, announce) {
  const active = transition;
  active.commit = commit;
  active.announce = announce;
  const from = active.progress;
  const to = Number(commit);
  if (reducedMotion.matches || Math.abs(from - to) < .005) {
    finishTransition();
    return;
  }

  const start = performance.now();
  const duration = commit ? 260 + (1 - from) * 340 : 315;
  function tick(now) {
    const time = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - time) ** 3;
    paintTransition(from + (to - from) * eased);
    if (time < 1) animationFrame = requestAnimationFrame(tick);
    else finishTransition();
  }
  animationFrame = requestAnimationFrame(tick);
}

function navigate(index, direction, announce = true) {
  if (gesture?.dragging) return;
  delete stage.dataset.intro;
  finishTransition();
  const next = wrap(index);
  if (next === current) {
    updateAutoplay();
    return;
  }
  clearTimeout(timer);
  prepareTransition(next, direction);
  paintTransition(0);
  settleTransition(true, announce);
}

function playNext(step, announce = true) {
  const base = transition?.commit ? transition.index : current;
  navigate(base + step, Math.sign(step), announce);
}

function focusWork(index) {
  const base = transition?.commit ? transition.index : current;
  const forward = wrap(index - base);
  navigate(index, forward <= works.length / 2 ? 1 : -1);
}

stage.addEventListener("focusin", updateAutoplay);
stage.addEventListener("focusout", () => queueMicrotask(updateAutoplay));
stage.addEventListener("pointerenter", (event) => {
  if (event.pointerType !== "mouse") return;
  stageHovered = true;
  updateAutoplay();
});
stage.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  ignoreClick = false;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: viewport.clientWidth * travelRatio };
  finishTransition();
  updateAutoplay();
});
stage.addEventListener("pointermove", (event) => {
  if (gesture?.id === event.pointerId) {
    const x = event.clientX - gesture.x;
    const y = event.clientY - gesture.y;
    if (!gesture.dragging && Math.abs(x) >= 9 && Math.abs(x) > Math.abs(y) * 1.2) {
      gesture.dragging = true;
      ignoreClick = true;
      delete stage.dataset.intro;
      stage.dataset.dragging = "";
      stage.setPointerCapture(event.pointerId);
    }

    if (gesture.dragging) {
      const direction = x <= 0 ? 1 : -1;
      if (transition?.direction !== direction) prepareTransition(wrap(current + direction), direction);
      paintTransition(Math.min(.98, Math.abs(x) / gesture.distance));
      return;
    }
  }
  if (!pointerMotion.matches || event.pointerType !== "mouse") return;
  const rect = stage.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  stage.style.setProperty("--hero-x", (31 * (x - .5)) + "px");
  stage.style.setProperty("--hero-y", (23 * (y - .5)) + "px");
  stage.style.setProperty("--room-look-x", (23 * (.5 - x)) + "px");
  stage.style.setProperty("--room-y", (18 * (.5 - y)) + "px");
  stage.style.setProperty("--light-x", (x * 75 + 12.5) + "%");
  stage.style.setProperty("--light-y", (y * 75 + 12.5) + "%");
});

function endSwipe(event) {
  if (gesture?.id !== event.pointerId) return;
  const { x, dragging, distance } = gesture;
  gesture = null;
  delete stage.dataset.dragging;
  if (!dragging) {
    updateAutoplay();
    return;
  }
  const travel = event.clientX - x;
  const commit = event.type === "pointerup" && Math.abs(travel) >= Math.min(110, Math.max(48, distance * .17));
  if (commit && transition.direction !== (travel < 0 ? 1 : -1)) {
    const direction = travel < 0 ? 1 : -1;
    prepareTransition(wrap(current + direction), direction);
    paintTransition(Math.min(.98, Math.abs(travel) / distance));
  }
  if (!commit && event.type === "pointerup") paintTransition(Math.min(.98, Math.abs(travel) / distance));
  settleTransition(commit, true);
}

// A horizontal fling belongs to the carousel. Let vertical scrolling and pinch zoom pass through.
function claimHorizontalSwipe(element) {
  element.addEventListener("touchmove", (event) => {
    if (event.cancelable && event.touches.length === 1 && element.hasAttribute("data-dragging")) {
      event.preventDefault();
    }
  }, { passive: false });
}
claimHorizontalSwipe(stage);
stage.addEventListener("pointerup", endSwipe);
stage.addEventListener("pointercancel", endSwipe);
stage.addEventListener("lostpointercapture", (event) => {
  // Touch starts with implicit capture on the pressed image, which is transferred to the stage.
  if (event.target === stage) endSwipe(event);
});
stage.addEventListener("pointerleave", (event) => {
  for (const property of ["--hero-x", "--hero-y", "--light-x", "--light-y", "--room-look-x", "--room-y"]) {
    stage.style.removeProperty(property);
  }
  if (gesture?.id === event.pointerId && !gesture.dragging) endSwipe(event);
  if (event.pointerType === "mouse") {
    stageHovered = false;
    updateAutoplay();
  }
});
viewport.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  playNext(event.key === "ArrowRight" ? 1 : -1);
});
viewport.addEventListener("click", (event) => {
  const frame = event.target.closest("[data-frame]");
  if (!frame || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  if (ignoreClick && event.detail) return;
  const index = Number(frame.dataset.frame);
  if (frame.classList.contains("is-main")) openWork(index);
  else focusWork(index);
});
new IntersectionObserver(([entry]) => {
  stageVisible = entry.intersectionRatio >= .4;
  updateAutoplay();
}, { threshold: .4 }).observe(stage);
document.addEventListener("visibilitychange", updateAutoplay);
reducedMotion.addEventListener("change", (event) => {
  if (event.matches) autoplay = false;
  if (event.matches && !gesture?.dragging) finishTransition();
  updateAutoplay();
});
renderPanel(currentPanel, current, currentPanel.querySelector(".is-main"));
stage.dataset.intro = "";
new ResizeObserver(() => {
  const frame = currentPanel.querySelector(".is-main");
  cardAspect = frame.offsetWidth / Math.max(1, frame.offsetHeight);
  if (!transition) {
    positionOrbit(currentPanel.children);
    refineMainImage();
  }
}).observe(viewport);

const labSection = document.querySelector("#lab");
const fruitBook = labSection.querySelector(".fruit-book");
document.addEventListener("pointerdown", (event) => {
  if (fruitBook.open && !fruitBook.contains(event.target)) fruitBook.open = false;
});
document.addEventListener("focusin", (event) => {
  if (fruitBook.open && !fruitBook.contains(event.target)) fruitBook.open = false;
});
fruitBook.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && fruitBook.open) {
    event.preventDefault();
    fruitBook.open = false;
    fruitBook.querySelector("summary").focus({ preventScroll: true });
  }
});
let labModule;
function loadLab() {
  labModule ??= import("./app.js?v=r2-paper-31").catch((error) => {
    labModule = undefined;
    labSection.querySelector(".tree-status").textContent = "建木暂时无法加载，请在果实图鉴中重试。";
    console.warn("建木脚本加载失败", error);
    return null;
  });
  return labModule;
}
const labObserver = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  labObserver.disconnect();
  loadLab();
}, { rootMargin: "160px 0px" });
labObserver.observe(labSection);
labSection.querySelector(".tree-catalog").addEventListener("click", (event) => {
  const project = event.target.closest(".tree-project");
  if (project && !labSection.hasAttribute("data-controls-ready")) loadLab().then((module) => {
    if (module) project.click();
  });
});

function placeViewerImage(x, y) {
  const maxX = Math.max(0, (viewerImage.offsetWidth - viewer.clientWidth) / 2);
  const maxY = Math.max(0, (viewerImage.offsetHeight - viewer.clientHeight) / 2);
  viewerX = Math.max(-maxX, Math.min(maxX, x));
  viewerY = Math.max(-maxY, Math.min(maxY, y));
  viewerImage.style.transform = "translate3d(" + viewerX + "px," + viewerY + "px,0)";
}

function originalScale() {
  const { width, height } = works[enlargedIndex];
  const fit = Math.min(viewer.clientWidth - 24, (viewer.clientHeight - 24) * width / height);
  return nativeWidth ? nativeWidth / window.devicePixelRatio / fit : 1;
}

function zoomViewer(scale, x = viewer.clientWidth / 2, y = viewer.clientHeight / 2) {
  const native = originalScale();
  const nextScale = Math.max(Math.min(1, native), Math.min(Math.max(6, native), scale));
  const factor = nextScale / viewerScale;
  const anchorX = x - viewer.clientWidth / 2;
  const anchorY = y - viewer.clientHeight / 2;
  viewerScale = nextScale;
  // Resize the raster itself so zooming never magnifies a low-resolution compositor layer.
  viewerImage.style.setProperty("--magnification", nextScale);
  nativeButton.setAttribute("aria-pressed", String(!nativeButton.disabled && Math.abs(nextScale - native) < .0001));
  viewer.toggleAttribute("data-zoomed", nextScale > 1);
  viewer.querySelector(".art-zoom").setAttribute("aria-label", nextScale > 1 ? "还原图片" : "放大图片");
  placeViewerImage(anchorX + (viewerX - anchorX) * factor, anchorY + (viewerY - anchorY) * factor);
}

let detailRequest;
let detailURL;
function releaseDetail() {
  detailRequest?.abort();
  if (detailURL) URL.revokeObjectURL(detailURL);
  detailURL = null;
}

// Keep successfully received bytes across dropped connections. A server that
// ignores the Range header returns a complete 200 response, so start over.
async function loadDetail(file, signal) {
  const chunks = [];
  let received = 0;
  let total = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const headers = received ? { Range: "bytes=" + received + "-" } : {};
      const response = await window.portfolioMedia.detail(file, { headers, signal, priority: "high", credentials: "omit" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      if (response.status === 206) {
        const range = response.headers.get("Content-Range")?.match(/^bytes (\d+)-\d+\/(\d+)$/);
        if (!range || Number(range[1]) !== received) throw new Error("Unexpected image range");
        total = Number(range[2]);
      } else {
        received = chunks.length = 0;
        total = Number(response.headers.get("Content-Length"));
      }
      if (!response.body) return response.blob();
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (signal.aborted) throw signal.reason;
        received += value.byteLength;
        chunks.push(value);
        if (total) nativeButton.textContent = Math.min(99, Math.floor(received * 100 / total)) + "%";
      }
      if (total && received !== total) throw new Error("Incomplete image");
      return new Blob(chunks, { type: "image/jpeg" });
    } catch (error) {
      if (signal.aborted || attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
}

async function openWork(index) {
  releaseDetail();
  detailRequest = new AbortController();
  const { signal } = detailRequest;
  enlargedIndex = wrap(index);
  const requestedIndex = enlargedIndex;
  const work = works[enlargedIndex];
  viewer.querySelector(".art-position").textContent = number(enlargedIndex + 1) + " / " + works.length;
  viewerImage.alt = work.description;
  viewerImage.style.setProperty("--viewer-ratio", Number(work.width) / Number(work.height));
  nativeWidth = 0;
  nativeButton.disabled = true;
  nativeButton.textContent = "0%";
  nativeButton.title = "正在加载原图";
  nativeButton.setAttribute("aria-label", nativeButton.title);
  viewerImage.src = work.preview;
  if (!viewer.open) viewer.showModal();
  zoomViewer(1);
  updateAutoplay();
  const full = new Image();
  try {
    const blob = await loadDetail(work.file, signal);
    if (signal.aborted) return;
    detailURL = URL.createObjectURL(blob);
    full.src = detailURL;
    await full.decode();
    if (!signal.aborted && viewer.open && enlargedIndex === requestedIndex) {
      viewerImage.src = full.src;
      nativeWidth = full.naturalWidth;
      nativeButton.textContent = "1:1";
      nativeButton.title = "按原始像素查看";
      nativeButton.setAttribute("aria-label", nativeButton.title);
      nativeButton.disabled = false;
      nativeButton.setAttribute("aria-pressed", String(Math.abs(originalScale() - viewerScale) < .0001));
    }
  } catch {
    if (signal.aborted) return;
    nativeButton.disabled = false;
    nativeButton.textContent = "重试";
    nativeButton.title = "重新加载原图";
    nativeButton.setAttribute("aria-label", nativeButton.title);
  }
}

viewer.addEventListener("click", (event) => {
  if (event.target === viewer) viewer.close();
});
viewer.querySelector(".art-close").addEventListener("click", () => viewer.close());
viewer.querySelector(".art-prev").addEventListener("click", () => openWork(enlargedIndex - 1));
viewer.querySelector(".art-next").addEventListener("click", () => openWork(enlargedIndex + 1));
viewer.querySelector(".art-zoom").addEventListener("click", () => zoomViewer(viewerScale > 1 ? 1 : 2));
nativeButton.addEventListener("click", () => {
  if (!nativeWidth) return openWork(enlargedIndex);
  zoomViewer(nativeButton.getAttribute("aria-pressed") === "true" ? 1 : originalScale());
});
viewer.addEventListener("close", () => {
  if (viewer.open) return;
  releaseDetail();
  viewerImage.removeAttribute("src");
  fingers.clear();
  pinch = null;
  delete viewer.dataset.panning;
  if (overview.open) {
    indexGrid.querySelector("[aria-current]")?.removeAttribute("aria-current");
    indexGrid.children[enlargedIndex].setAttribute("aria-current", "true");
    indexGrid.children[enlargedIndex].focus();
  }
  if (enlargedIndex !== current) focusWork(enlargedIndex);
  updateAutoplay();
});
viewer.addEventListener("wheel", (event) => {
  event.preventDefault();
  const deltaMode = event.deltaMode;
  const units = deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : deltaMode === WheelEvent.DOM_DELTA_PAGE ? viewer.clientHeight : 1;
  const delta = Math.max(-180, Math.min(180, event.deltaY * units));
  if (delta) zoomViewer(viewerScale * Math.exp(-delta * .0025), event.clientX, event.clientY);
}, { passive: false });

viewer.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const panDirections = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const direction = panDirections[event.key];
  switch (event.key) {
    case "+":
    case "=": zoomViewer(viewerScale * 1.25); break;
    case "-": zoomViewer(viewerScale / 1.25); break;
    case "0": zoomViewer(1); break;
    default:
      if (!direction) return;
      if (viewerScale > 1) placeViewerImage(viewerX - direction[0] * 60, viewerY - direction[1] * 60);
      else if (direction[0]) openWork(enlargedIndex + direction[0]);
  }
  event.preventDefault();
});
function pinchState() {
  const [a, b] = fingers.values();
  return {
    distance: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}
viewerImage.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || fingers.size >= 2) return;
  fingers.set(event.pointerId, event);
  if (fingers.size === 2) pinch = pinchState();
  if (viewerScale > 1) viewer.dataset.panning = "";
  viewerImage.setPointerCapture(event.pointerId);
});
viewerImage.addEventListener("pointermove", (event) => {
  const prev = fingers.get(event.pointerId);
  if (!prev) return;
  fingers.set(event.pointerId, event);
  if (pinch) {
    const next = pinchState();
    zoomViewer(viewerScale * next.distance / pinch.distance, pinch.x, pinch.y);
    placeViewerImage(viewerX + next.x - pinch.x, viewerY + next.y - pinch.y);
    pinch = next;
  } else if (viewerScale > 1) {
    placeViewerImage(viewerX + event.clientX - prev.clientX, viewerY + event.clientY - prev.clientY);
  }
});
viewerImage.addEventListener("lostpointercapture", (event) => {
  fingers.delete(event.pointerId);
  pinch = null;
  if (!fingers.size) delete viewer.dataset.panning;
});
window.addEventListener("resize", () => {
  if (!viewer.open) return;
  if (nativeButton.getAttribute("aria-pressed") === "true") zoomViewer(originalScale());
  else placeViewerImage(viewerX, viewerY);
});
updateAutoplay();

const cinema = document.querySelector("#cinema");
const player = document.querySelector("#cinema-player");
const projector = document.querySelector("#cinema-projector");
const reel = document.querySelector("#cinema-filmstrip");
const deck = reel.closest(".cinema-reel");
const screeningButtons = [...reel.querySelectorAll(".screening")];
const playButton = document.querySelector("#cinema-play");
const playOverlay = document.querySelector("#cinema-overlay");
const shutter = document.querySelector("#cinema-shutter");
const seek = document.querySelector("#cinema-seek");
const sound = document.querySelector("#cinema-mute");
const fullscreen = document.querySelector("#cinema-fullscreen");
const cinemaTime = document.querySelector("#cinema-time");
const cinemaStatus = document.querySelector("#cinema-status");

const films = screeningButtons.map((button) => ({
  title: button.querySelector("strong").textContent,
  thumbnail: button.querySelector("img").getAttribute("src"),
  src: "assets/cinema-" + button.dataset.film + ".mp4?v=hd3",
  poster: "assets/cinema-" + button.dataset.film + ".jpg?v=posters3",
  duration: button.querySelector("small").textContent,
}));
let currentFilm = 0;
let cinemaVisible = false;
let cinemaWanted = !reducedMotion.matches;
let reelPointer = null;
let reelPreview = null;
let ignoreReelClick = false;
let shutterAnimation;
let cinemaRevision = 0;

function centerReel(index, animate) {
  const button = screeningButtons[index];
  const target = button.offsetLeft + (button.offsetWidth - reel.clientWidth) / 2;
  reel.scrollTo({ left: target, behavior: animate && !reducedMotion.matches ? "smooth" : "instant" });
}

function setReelPreview(button) {
  if (reelPreview === button) return;
  reelPreview?.removeAttribute("data-preview");
  reelPreview = button;
  reelPreview?.setAttribute("data-preview", "");
  updateReelLabel(button ? screeningButtons.indexOf(button) : currentFilm);
}

function updateReelLabel(index) {
  deck.style.setProperty("--record-art", `url("${films[index].thumbnail}")`);
}

function dragSelection(travel) {
  const stride = screeningButtons[1].offsetLeft - screeningButtons[0].offsetLeft;
  const steps = Math.round(travel / Math.max(1, stride));
  return screeningButtons[Math.min(films.length - 1, Math.max(0, currentFilm - steps))];
}

function revealFilm() {
  if (!projector.hasAttribute("data-changing")) return;
  projector.removeAttribute("data-changing");
  if (!reducedMotion.matches) {
    shutterAnimation = shutter.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 400,
      easing: "cubic-bezier(.2,.55,.2,1)",
    });
  }
}

const filmQuality = document.querySelector("#cinema-quality");
const highQualityFilms = new Set(["dragon-breath","crown-world","crown-id"]);
let highQuality = !navigator.connection?.saveData && !/^(slow-2g|2g|3g)$/.test(navigator.connection?.effectiveType);
let pendingPosition = 0;
function setFilmSource(at, play, localOnly = false) {
  const src = films[currentFilm].src;
  const high = highQuality && !filmQuality.hidden && !localOnly;
  filmQuality.textContent = high ? "原画" : "流畅";
  filmQuality.title = high ? "切换至流畅播放" : "切换至原始码率";
  filmQuality.setAttribute("aria-label", "当前" + filmQuality.textContent + "，" + filmQuality.title);
  const revision = ++cinemaRevision;
  pendingPosition = at;
  player.preload = "metadata";
  const transfer = window.portfolioMedia;
  player.src = high ? transfer.remote(src.replace(".mp4", "-hq.mp4")) : localOnly ? transfer.local(src) : transfer.normal(src);
  if (at > 0) player.addEventListener("loadedmetadata", () => {
    if (revision === cinemaRevision) player.currentTime = Math.min(player.duration, at);
  }, { once:true });
  if (play) playFilm();
}
filmQuality.addEventListener("click", () => {
  player.dataset.manual = "true";
  highQuality = !highQuality;
  setFilmSource(player.readyState ? player.currentTime : pendingPosition, !player.paused);
});
function updateFilmQuality() {
  filmQuality.hidden = !highQualityFilms.has(screeningButtons[currentFilm].dataset.film) || !window.portfolioMedia.available(films[currentFilm].src.replace(".mp4", "-hq.mp4"));
  if (!filmQuality.hidden && player.hasAttribute("src") && !player.src.includes("-hq.mp4")) {
    highQuality = false;
    filmQuality.textContent = "流畅";
    filmQuality.title = "切换至原始码率";
    filmQuality.setAttribute("aria-label","当前流畅，切换至原始码率");
  }
}
window.addEventListener("portfolio-ready",updateFilmQuality);
function fallbackFilm() {
  if (!window.portfolioMedia.isRemote(player.src)) return false;
  highQuality = false;
  setFilmSource(player.currentTime || pendingPosition, cinemaVisible && cinemaWanted && !document.hidden, true);
  return true;
}
window.portfolioMedia.watchdog(player, fallbackFilm);
function loadFilm(index) {
  const film = films[index];
  const focused = reel.contains(document.activeElement);
  currentFilm = index;
  cinemaRevision++;
  cinemaStatus.textContent = "";
  shutterAnimation?.cancel();
  projector.toggleAttribute("data-changing", !reducedMotion.matches);
  player.poster = film.poster;
  player.setAttribute("aria-label", film.title);
  if (!reelPointer?.dragging) updateReelLabel(index);
  cinemaTime.value = "0:00 / " + film.duration;
  screeningButtons.forEach((button, position) => {
    if (position === index) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
    button.tabIndex = position === index ? 0 : -1;
  });
  if (!reelPointer?.dragging) {
    if (focused) screeningButtons[index].focus({ preventScroll: true });
    centerReel(index, true);
  }
  player.dataset.manual = "false";
  filmQuality.hidden = !highQualityFilms.has(screeningButtons[index].dataset.film) || !window.portfolioMedia.available(film.src.replace(".mp4", "-hq.mp4"));
  setFilmSource(0, false);
}

function playFilm() {
  if (!player.hasAttribute("src") || player.error) loadFilm(currentFilm);
  const revision = cinemaRevision;
  cinemaStatus.textContent = "";
  player.play().catch((error) => {
    if (revision !== cinemaRevision || error.name === "AbortError") return;
    revealFilm();
    if (error.name === "NotAllowedError") cinemaStatus.textContent = "点击播放键开始放映。";
  });
}

function selectFilm(index) {
  cinemaWanted = true;
  if (index !== currentFilm || !player.hasAttribute("src") || player.error) loadFilm(index);
  else centerReel(index, true);
  if (cinemaVisible && !document.hidden) playFilm();
}

function moveFilm(step) {
  selectFilm(wrap(currentFilm + step, films.length));
}

function syncCinema() {
  if ((cinemaVisible || document.fullscreenElement === projector) && cinemaWanted && !document.hidden) playFilm();
  else {
    player.pause();
    revealFilm();
  }
}

function toggleFilm() {
  cinemaWanted = player.paused || player.ended;
  if (cinemaWanted) playFilm();
  else player.pause();
}

function updateFilmControls() {
  const active = !player.paused && !player.ended;
  deck.toggleAttribute("data-playing", active);
  playButton.toggleAttribute("data-playing", active);
  playButton.setAttribute("aria-label", active ? "暂停" : "播放");
  if (active && playOverlay === document.activeElement) playButton.focus({ preventScroll: true });
  playOverlay.hidden = active;
  sound.textContent = player.muted ? "开启声音" : "静音";
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  seek.disabled = !duration;
  seek.max = duration || 1;
  seek.value = duration ? player.currentTime : 0;
  seek.style.setProperty("--seek-position", (duration ? player.currentTime / duration * 100 : 0) + "%");
  deck.style.setProperty("--needle-travel", (duration ? player.currentTime / duration * 9 : 0) + "deg");
  const time = (seconds) => Math.floor(seconds / 60) + ":" + number(Math.floor(seconds % 60));
  cinemaTime.value = time(player.currentTime) + " / " + (duration ? time(Math.round(duration)) : films[currentFilm].duration);
  seek.setAttribute("aria-valuetext", cinemaTime.value);
}

screeningButtons.forEach((button, index) => button.addEventListener("click", (event) => {
  if (!ignoreReelClick || !event.detail) selectFilm(index);
}));
document.querySelector("#cinema-prev").addEventListener("click", () => moveFilm(-1));
document.querySelector("#cinema-next").addEventListener("click", () => moveFilm(1));
for (const link of document.querySelectorAll('a[href="#cinema"]')) {
  link.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (cinemaWanted && player.paused && !document.hidden) playFilm();
  });
}

reel.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") moveFilm(-1);
  else if (event.key === "ArrowRight") moveFilm(1);
  else if (event.key === "Home") selectFilm(0);
  else if (event.key === "End") selectFilm(films.length - 1);
  else return;
  event.preventDefault();
});
reel.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  ignoreReelClick = false;
  reelPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, left: reel.scrollLeft, dragging: false };
});
reel.addEventListener("pointermove", (event) => {
  if (reelPointer?.id !== event.pointerId) return;
  const travel = event.clientX - reelPointer.x;
  if (!reelPointer.dragging) {
    if (Math.abs(travel) < 8 || Math.abs(travel) <= Math.abs(event.clientY - reelPointer.y) * 1.15) return;
    reelPointer.dragging = true;
    ignoreReelClick = true;
    reel.dataset.dragging = "";
    deck.dataset.cueing = "";
    reel.setPointerCapture(event.pointerId);
  }
  reel.scrollLeft = reelPointer.left - travel;
  setReelPreview(dragSelection(travel));
});

function finishReelDrag(event) {
  if (reelPointer?.id !== event.pointerId) return;
  const { dragging } = reelPointer;
  reelPointer = null;
  if (!dragging) return;
  const next = screeningButtons.indexOf(reelPreview);
  setReelPreview(null);
  delete reel.dataset.dragging;
  delete deck.dataset.cueing;
  if (event.type === "pointerup" && next >= 0) selectFilm(next);
  else centerReel(currentFilm, true);
}

claimHorizontalSwipe(reel);
reel.addEventListener("pointerup", finishReelDrag);
reel.addEventListener("pointercancel", finishReelDrag);
reel.addEventListener("pointerleave", (event) => {
  if (!reelPointer?.dragging) finishReelDrag(event);
});
reel.addEventListener("lostpointercapture", (event) => {
  if (event.target === reel) finishReelDrag(event);
});
new ResizeObserver(() => {
  if (!reelPointer) centerReel(currentFilm, false);
}).observe(reel);
updateReelLabel(currentFilm);

[playButton, playOverlay, player].forEach((element) => element.addEventListener("click", toggleFilm));
sound.addEventListener("click", () => { player.muted = !player.muted; });
seek.addEventListener("input", () => { player.currentTime = Number(seek.value); });
fullscreen.hidden = !document.fullscreenEnabled && typeof player.webkitEnterFullscreen !== "function";
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === projector) await document.exitFullscreen();
    else if (document.fullscreenEnabled) await projector.requestFullscreen();
    else player.webkitEnterFullscreen();
  } catch {
    cinemaStatus.textContent = "暂时无法切换到全屏。";
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreen.setAttribute("aria-label", document.fullscreenElement === projector ? "退出全屏" : "全屏");
  syncCinema();
});
["play", "pause", "volumechange", "durationchange", "timeupdate", "emptied"].forEach((name) => {
  player.addEventListener(name, updateFilmControls);
});
player.addEventListener("loadeddata", revealFilm);
player.addEventListener("playing", revealFilm);
player.addEventListener("ended", () => moveFilm(1));
player.addEventListener("error", () => {
  if (player.error && fallbackFilm()) return;
  revealFilm();
  cinemaStatus.textContent = "影片暂时无法播放，可以选择另一部。";
});

cinema.addEventListener("pointermove", (event) => {
  if (!pointerMotion.matches || event.pointerType !== "mouse" || reelPointer?.dragging) return;
  const rect = cinema.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width - .5;
  const y = (event.clientY - rect.top) / rect.height - .5;
  cinema.style.setProperty("--cinema-look-x", x * 48 + "px");
  cinema.style.setProperty("--cinema-look-y", y * 26 + "px");
});
cinema.addEventListener("pointerleave", () => {
  for (const property of ["--cinema-look-x", "--cinema-look-y"]) {
    cinema.style.removeProperty(property);
  }
});
new IntersectionObserver(([entry]) => {
  cinemaVisible = entry.intersectionRatio >= .42;
  syncCinema();
}, { threshold: .42 }).observe(player.parentElement);
const posterObserver = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  if (!player.poster) player.poster = films[currentFilm].poster;
  posterObserver.disconnect();
}, { rootMargin: "140px 0px" });
posterObserver.observe(player);
window.addEventListener("load", () => {
  if (location.hash !== "#cinema" || cinemaVisible) return;
  const screen = player.parentElement.getBoundingClientRect();
  const onscreen = Math.min(screen.bottom, innerHeight) - Math.max(screen.top, 0);
  cinemaVisible = screen.height > 0 && onscreen >= screen.height * .42;
  syncCinema();
}, { once: true });
document.addEventListener("visibilitychange", syncCinema);
reducedMotion.addEventListener("change", (event) => {
  if (!event.matches) return;
  cinemaWanted = false;
  syncCinema();
});
const about = document.querySelector("#about");
const aboutProjects = about.querySelector(".about-projects");
const aboutMasthead = about.querySelector(".about-masthead");
const aboutTitle = about.querySelector("#about-title");
const projectTitles = [...aboutProjects.querySelectorAll("strong")];
for (const title of projectTitles) {
  const segments = title.textContent.match(/[\p{Script=Latin}\p{Number}]+|《.|.》|\s+|./gu) ?? [];
  let index = 0;
  title.replaceChildren(...segments.map((segment) => {
    if (!segment.trim()) return document.createTextNode(segment);
    const letter = document.createElement("span");
    letter.dataset.glyph = segment;
    letter.style.setProperty("--letter-index", index++);
    letter.textContent = segment;
    return letter;
  }));
}
const aboutReveal = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.intersectionRatio >= .38) entry.target.setAttribute("data-visible", "");
    else if (!entry.isIntersecting) entry.target.removeAttribute("data-visible");
  }
}, { threshold: [0, .38] });
aboutReveal.observe(aboutMasthead);
projectTitles.forEach((title) => aboutReveal.observe(title.closest("li")));

for (const title of [aboutTitle, ...projectTitles]) {
  const letters = [...title.querySelectorAll(":scope > [data-glyph]")];
  let previousLetter;
  for (const letter of letters) {
    const rays = document.createElement("i");
    rays.className = "about-type-rays";
    rays.setAttribute("aria-hidden", "true");
    letter.append(rays);
  }
  function burstAt(event) {
    if (!pointerMotion.matches || event.pointerType === "touch") return;
    const rect = title.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let nearest;
    let distance = Infinity;
    for (const letter of letters) {
      const dx = x - letter.offsetLeft - letter.offsetWidth / 2;
      const dy = y - letter.offsetTop - letter.offsetHeight / 2;
      const candidate = Math.abs(dx) + 2.4 * Math.abs(dy);
      if (candidate < distance) {
        nearest = letter;
        distance = candidate;
      }
    }
    if (!nearest || nearest === previousLetter) return;
    previousLetter = nearest;
    const centeredX = x - nearest.offsetLeft - nearest.offsetWidth / 2;
    nearest.style.setProperty("--impact-direction", centeredX < 0 ? 1 : -1);
    nearest.setAttribute("data-impact", "");
  }
  title.addEventListener("pointerenter", burstAt);
  title.addEventListener("pointermove", burstAt);
  title.addEventListener("pointerleave", () => { previousLetter = null; });
  const clearImpact = (event) => {
    if (event.animationName === "about-pointer-pop") event.target.removeAttribute("data-impact");
  };
  title.addEventListener("animationend", clearImpact);
  title.addEventListener("animationcancel", clearImpact);
}

const badge = aboutMasthead.querySelector(".about-badge");
const badgeSwing = aboutMasthead.querySelector(".about-badge-swing");
const badgePin = aboutMasthead.querySelector(".about-badge-pin");
let badgeAngle = 0;
let badgeVelocity = 0;
let badgeFrame = 0;
let badgeTime = 0;
let badgeDrag;
let badgeDragged = false;
let badgeMinimum = -1.14;
let badgeMaximum = 1.14;

function paintBadge() {
  badgeSwing.style.setProperty("--badge-angle", `${badgeAngle}rad`);
  badgeSwing.style.setProperty("--badge-turn", `${badgeAngle * -.27}rad`);
}

function measureBadge() {
  const stage = aboutMasthead.getBoundingClientRect();
  const pivot = badgePin.getBoundingClientRect();
  const pinX = pivot.left + pivot.width / 2;
  const reach = badge.offsetTop + badge.offsetHeight;
  const margin = badge.offsetWidth / 2 + 5;
  badgeMinimum = -Math.asin(Math.max(0, Math.min(.91, (stage.right - pinX - margin) / reach)));
  badgeMaximum = Math.asin(Math.max(0, Math.min(.91, (pinX - stage.left - margin) / reach)));
  badgeAngle = Math.max(badgeMinimum, Math.min(badgeMaximum, badgeAngle));
  paintBadge();
}

function swingBadge(now) {
  badgeFrame = 0;
  const elapsed = Math.min((now - badgeTime) / 1000, .032);
  badgeTime = now;
  badgeVelocity += (-32 * Math.sin(badgeAngle) - 5.5 * badgeVelocity) * elapsed;
  const proposedAngle = badgeAngle + badgeVelocity * elapsed;
  badgeAngle = Math.max(badgeMinimum, Math.min(badgeMaximum, proposedAngle));
  if (badgeAngle !== proposedAngle) badgeVelocity *= -.28;
  if (Math.abs(badgeAngle) < .003 && Math.abs(badgeVelocity) < .022) {
    badgeAngle = 0;
    badgeVelocity = 0;
  }
  paintBadge();
  if (badgeAngle || badgeVelocity) badgeFrame = requestAnimationFrame(swingBadge);
}

function releaseBadge(velocity = 0) {
  cancelAnimationFrame(badgeFrame);
  badgeFrame = 0;
  badgeVelocity = velocity;
  if (reducedMotion.matches) {
    badgeAngle = 0;
    badgeVelocity = 0;
    paintBadge();
    return;
  }
  badgeTime = performance.now();
  badgeFrame = requestAnimationFrame(swingBadge);
}

function pointerBadgeAngle(event) {
  const pivot = badgePin.getBoundingClientRect();
  return Math.atan2(pivot.left + pivot.width / 2 - event.clientX, event.clientY - pivot.top - pivot.height / 2);
}

badge.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0 || badgeDrag) return;
  badgeDragged = false;
  cancelAnimationFrame(badgeFrame);
  badgeFrame = 0;
  badgeVelocity = 0;
  badgeDrag = {
    pointerId: event.pointerId,
    offset: pointerBadgeAngle(event) - badgeAngle,
    x: event.clientX,
    y: event.clientY,
    time: performance.now(),
  };
  badge.setPointerCapture(event.pointerId);
});
badge.addEventListener("pointermove", (event) => {
  if (badgeDrag?.pointerId !== event.pointerId) return;
  if (!badgeDragged && Math.hypot(event.clientX - badgeDrag.x, event.clientY - badgeDrag.y) < 4) return;
  badgeDragged = true;
  badge.setAttribute("data-dragging", "");
  const now = performance.now();
  const nextAngle = Math.max(badgeMinimum, Math.min(badgeMaximum, pointerBadgeAngle(event) - badgeDrag.offset));
  const velocity = (nextAngle - badgeAngle) * 1000 / Math.max(12, now - badgeDrag.time);
  badgeVelocity = Math.max(-4.8, Math.min(4.8, badgeVelocity * .35 + velocity * .65));
  badgeAngle = nextAngle;
  badgeDrag.time = now;
  paintBadge();
});
badge.addEventListener("lostpointercapture", (event) => {
  if (badgeDrag?.pointerId !== event.pointerId) return;
  const velocity = badgeDragged && performance.now() - badgeDrag.time < 100 ? badgeVelocity : 0;
  badgeDrag = null;
  badge.removeAttribute("data-dragging");
  releaseBadge(velocity);
});
badge.addEventListener("click", (event) => {
  if (event.detail && badgeDragged) return;
  const flipped = badge.getAttribute("aria-pressed") !== "true";
  badge.setAttribute("aria-pressed", String(flipped));
  badge.setAttribute("aria-label", (flipped ? "AIGC，视觉设计、动态影像和创意开发" : "陆思达的工牌") + "，点击翻面，拖动或用方向键摇摆");
  releaseBadge(badgeAngle > 0 ? -1.45 : 1.45);
});
badge.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  if (!badgeDrag) releaseBadge(event.key === "ArrowLeft" ? 2.35 : -2.35);
});
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches && !badgeDrag) releaseBadge();
});
new ResizeObserver(measureBadge).observe(aboutMasthead);
badge.disabled = false;

const letterbox = document.querySelector(".letterbox");
const letterboxTrigger = letterbox.querySelector("summary");
const contactLetters = letterbox.querySelector(".contact-letters");
const letters = [...contactLetters.querySelectorAll(".contact-letter")];
const feedback = letterbox.querySelector(".contact-copy-status");
let feedbackTimer;
let copyRequest = 0;
let lettersOpen = false;
let letterAnimations = [];
function resetCopy() {
  clearTimeout(feedbackTimer);
  letterbox.querySelector("[data-copied]")?.removeAttribute("data-copied");
  feedback.textContent = "";
}
function syncLetters() {
  if (letterbox.open === lettersOpen) return;
  lettersOpen = letterbox.open;
  const previous = letterAnimations;
  letterAnimations = [];
  for (const animation of previous) animation.cancel();
  contactLetters.inert = false;
  if (!lettersOpen) {
    copyRequest++;
    resetCopy();
    return;
  }

  const scene = letterbox.closest(".contact-scene").getBoundingClientRect();
  const slot = letterboxTrigger.getBoundingClientRect();
  const slotX = slot.left + slot.width / 2;
  const slotY = slot.top;
  const destinations = letters.map((letter) => letter.getBoundingClientRect());
  const gentle = reducedMotion.matches;
  contactLetters.inert = true;
  const animations = letters.flatMap((letter, index) => {
    const { left, top, width, height } = destinations[index];
    const x = slotX - left - width / 2;
    const y = slotY - top - height / 2;
    const rise = Math.min(90, scene.width * .10);
    const tilt = index ? 14 : -16;
    const flight = gentle ? [{ opacity: 0 }, { opacity: 1 }] : [
      { opacity: 0, transform: `translate(${x}px, ${y}px) scale(.37, .085)` },
      { opacity: 1, transform: `translate(${x * .84}px, ${y * .84 - rise * .53}px) rotate(${tilt / 2}deg) scale(.6)`, offset: .24 },
      { opacity: 1, transform: `translate(${x * .37}px, ${y * .37 - rise}px) rotate(${tilt}deg) scale(.94)`, offset: .58 },
      { opacity: 1, transform: "none" },
    ];
    const openAt = gentle ? 170 : 730;
    return [
      letter.animate(flight, { duration: gentle ? 130 : 610, delay: index * (gentle ? 35 : 105), fill: "both", easing: "cubic-bezier(.23,.6,.3,1)" }),
      letter.querySelector(".envelope-flap").animate(
        gentle ? [{ opacity: .55 }, { opacity: 1 }] : [{ transform: "perspective(380px) rotateX(-165deg)" }, { transform: "none" }],
        { duration: gentle ? 70 : 230, delay: openAt + index * 45, fill: "both", easing: "ease-out" },
      ),
      letter.querySelector(".contact-slip").animate(
        gentle ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(30%) scale(.93)" }, { opacity: 1, transform: "none" }],
        { duration: gentle ? 105 : 235, delay: openAt + (gentle ? 40 : 150) + index * 45, fill: "both", easing: "ease-out" },
      ),
    ];
  });
  letterAnimations = animations;
  Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (letterAnimations !== animations) return;
    letterAnimations = [];
    contactLetters.inert = false;
    for (const animation of animations) animation.cancel();
  });
}
letterboxTrigger.addEventListener("click", (event) => {
  event.preventDefault();
  letterbox.open = !letterbox.open;
  syncLetters();
});
letterbox.addEventListener("toggle", syncLetters);
if (letterbox.open) syncLetters();
letters.forEach((button) => {
  button.addEventListener("click", async () => {
    const request = ++copyRequest;
    const value = button.querySelector(".contact-value").textContent.trim();
    resetCopy();
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      if (request !== copyRequest || !letterbox.open) return;
      const field = document.createElement("textarea");
      field.value = value;
      field.style.cssText = "position:fixed;opacity:0";
      field.readOnly = true;
      document.body.append(field);
      field.select();
      try { copied = document.execCommand("copy"); }
      catch { copied = false; }
      finally { field.remove(); button.focus({ preventScroll: true }); }
    }
    if (request !== copyRequest || !letterbox.open) return;
    button.toggleAttribute("data-copied", copied);
    feedback.textContent = copied ? "已复制" + button.querySelector("strong").textContent : "复制未成功，可选中文字手动复制";
    feedbackTimer = setTimeout(resetCopy, 2500);
  });
});


const ruler = document.querySelector(".page-ruler");
const rulerRail = ruler.querySelector(".ruler-rail");
const rulerTrack = ruler.querySelector(".ruler-track");
const rulerNeedle = ruler.querySelector(".ruler-needle");
const rulerGhost = ruler.querySelector(".ruler-ghost");
const rulerReadout = ruler.querySelector(".ruler-readout");
const rulerPreview = ruler.querySelector(".ruler-preview");
const rulerWindow = ruler.querySelector(".ruler-window");
const rulerLinks = [...ruler.querySelectorAll(".ruler-chapters a")];
const headerLinks = [...document.querySelectorAll('.site-header nav a[href^="#"]')];
const rulerSections = rulerLinks.map((link) => document.querySelector(link.hash));
const scroller = document.scrollingElement;
const nativeScrollProgress = CSS.supports("animation-timeline: scroll(root block)");
const rulerTicks = Array.from({ length: 101 }, (_, index) => {
  const tick = document.createElement("span");
  tick.className = "ruler-tick";
  tick.style.setProperty("--tick-index", index);
  if (index % 5 === 0) {
    const label = document.createElement("b");
    label.textContent = index;
    tick.dataset.major = "";
    tick.append(label);
  }
  return tick;
});
ruler.querySelector(".ruler-ticks").replaceChildren(...rulerTicks);

let chapterStarts = [];
let chapterWidths = [];
let scrollDistance = 0;
let scrollHeight = 0;
let viewportHeight = 0;
let trackHeight = 0;
let trackTop = 0;
let headerOffset = 0;
let currentChapter = -1;
let currentPercent = -1;
let rulerFrame;
let previousScroll = 0;
let previousTime = 0;
let scrollVelocity = 0;
let mapAmount = 0;
let mapOpen = false;
let mapTimer;
let drag = null;

function clampRuler(value) {
  return Math.max(0, Math.min(1, value));
}

function mixRuler(from, to, progress) {
  return from + (to - from) * progress;
}

function renderChapters(scrolled) {
  const firstRow = 42;
  const rowGap = 24;
  const lastRow = viewportHeight - headerOffset - 30;
  rulerLinks.forEach((link, index) => {
    const isActive = index === currentChapter;
    const sectionY = chapterStarts[index] - scrolled;
    const rowY = firstRow + index * rowGap;
    const future = index > currentChapter;
    const nextPinned = index === currentChapter + 1 ? rowY + rowGap : rowY;
    const remaining = chapterWidths.slice(index).reduce((height, width) => height + width * .56 + 8, 0);
    const riseStart = Math.max(nextPinned, lastRow - remaining + 18);
    const unfold = future ? clampRuler((rowY + 155 - sectionY) / 155) : 1;
    const rotationOffset = reducedMotion.matches ? 0 : chapterWidths[index] * .28;
    const alongRail = Math.min(riseStart, Math.max(nextPinned, sectionY - rotationOffset));
    const labelY = mixRuler(alongRail, rowY, unfold);
    const turn = reducedMotion.matches ? 0 : -90 * (1 - unfold) * (1 - mapAmount);
    const fraction = clampRuler(chapterStarts[index] / Math.max(1, scrollDistance));
    const mapY = trackTop - headerOffset + fraction * trackHeight;
    const size = mixRuler(isActive ? 1 : mixRuler(.56, .64, unfold), .57, mapAmount);
    const towardRail = Math.abs(turn) / 90 * 17;
    link.style.transform = `translate3d(${towardRail}px, ${mixRuler(labelY, mapY, mapAmount)}px, 0) rotate(${turn}deg) scale(${size})`;
    link.style.opacity = isActive ? 1 : mixRuler(.62, .86, mapAmount);
  });
}

function updateRuler(now) {
  rulerFrame = undefined;
  const scrolled = Math.max(0, scroller.scrollTop);
  const progress = scrollDistance ? clampRuler(scrolled / scrollDistance) : 0;
  const active = scrolled <= 1 ? 0 : progress >= .999 ? rulerSections.length - 1 :
    Math.max(0, chapterStarts.findLastIndex((start) => start <= scrolled + Math.max(3, (viewportHeight - headerOffset) * .35)));
  if (active !== currentChapter) {
    for (const link of [...rulerLinks, ...headerLinks]) {
      if (link.hash === rulerLinks[active].hash) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
    currentChapter = active;
  }
  if (!nativeScrollProgress) scroller.style.setProperty("--page-progress", progress);
  if (!trackHeight) return;

  const elapsed = Math.min(50, Math.max(8, now - previousTime));
  const velocity = (scrolled - previousScroll) / elapsed;
  previousScroll = scrolled;
  previousTime = now;
  const keyboardMap = ruler.matches(":has(:focus-visible)");
  const requestedMap = mapOpen || drag || keyboardMap ? 1 : 0;
  if (reducedMotion.matches || keyboardMap) {
    mapAmount = requestedMap;
    scrollVelocity = 0;
  } else {
    scrollVelocity = mixRuler(scrollVelocity, velocity, 1 - Math.exp(-elapsed / 70));
    mapAmount = mixRuler(mapAmount, requestedMap, 1 - Math.exp(-elapsed / 92));
  }
  if (Math.abs(mapAmount - requestedMap) < .004) mapAmount = requestedMap;
  ruler.dataset.map = mapAmount >= .97 ? "open" : mapAmount ? "moving" : "closed";

  const needleY = progress * trackHeight;
  const percent = Math.round(progress * 100);
  if (percent !== currentPercent) {
    rulerRail.setAttribute("aria-valuenow", percent);
    rulerReadout.textContent = percent + "%";
    currentPercent = percent;
  }
  rulerNeedle.style.transform = "translateY(" + needleY + "px)";
  rulerNeedle.style.opacity = clampRuler(progress / .03);
  rulerNeedle.toggleAttribute("data-at-end", needleY > trackHeight - 24);

  const viewportTop = scrolled / scrollHeight * trackHeight;
  const viewportSize = viewportHeight / scrollHeight * trackHeight;
  rulerWindow.style.transform = "translateY(" + viewportTop + "px)";
  rulerWindow.style.height = viewportSize + "px";
  rulerWindow.style.opacity = mapAmount;

  const normalOffset = scrolled + progress * (viewportHeight - trackHeight);
  rulerTicks.forEach((tick, index) => {
    const mapped = index * trackHeight / 100;
    const local = index * scrollHeight / 100 - normalOffset;
    const y = mixRuler(local, mapped, mapAmount);
    tick.style.transform = "translateY(" + y + "px)";
    const nearNeedle = clampRuler(1 - Math.abs(y - needleY) / 104);
    tick.style.setProperty("--tick-stretch", 1 + .6 * nearNeedle * clampRuler(Math.abs(scrollVelocity) / 2));
  });
  renderChapters(scrolled);

  if (mapAmount !== requestedMap || Math.abs(scrollVelocity) > .025) scheduleRuler();
}

function scheduleRuler() {
  if (rulerFrame === undefined) rulerFrame = requestAnimationFrame(updateRuler);
}

function measureRuler() {
  const trackRect = rulerTrack.getBoundingClientRect();
  headerOffset = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
  trackHeight = trackRect.height;
  trackTop = trackRect.top;
  viewportHeight = scroller.clientHeight;
  scrollHeight = scroller.scrollHeight;
  scrollDistance = Math.max(0, scrollHeight - viewportHeight);
  chapterStarts = rulerSections.map((section) => section.getBoundingClientRect().top + scroller.scrollTop - headerOffset);
  chapterWidths = rulerLinks.map((link) => link.offsetWidth);
  scheduleRuler();
}

function previewRuler(clientY) {
  const fraction = clampRuler((clientY - trackTop) / trackHeight);
  const y = fraction * trackHeight;
  ruler.dataset.preview = "";
  rulerGhost.style.transform = "translateY(" + y + "px)";
  rulerGhost.toggleAttribute("data-at-end", y > trackHeight - 24);
  rulerPreview.textContent = Math.round(fraction * 100) + "%";
  return fraction;
}

function showRulerMap(open) {
  clearTimeout(mapTimer);
  mapTimer = setTimeout(() => {
    mapOpen = open;
    scheduleRuler();
  }, 150);
}

function scrollFromRuler(top, smooth = false) {
  const y = Math.max(0, Math.min(scrollDistance, top));
  window.scrollTo({ top: y, behavior: smooth && !reducedMotion.matches ? "smooth" : "instant" });
}

rulerRail.addEventListener("pointerenter", () => showRulerMap(true));
rulerRail.addEventListener("pointerleave", () => {
  if (!drag) delete ruler.dataset.preview;
});
ruler.addEventListener("pointerleave", () => {
  if (drag) return;
  showRulerMap(false);
});
ruler.addEventListener("focusin", scheduleRuler);
ruler.addEventListener("focusout", scheduleRuler);
rulerRail.addEventListener("pointermove", (event) => {
  const fraction = previewRuler(event.clientY);
  if (!drag || drag.pointerId !== event.pointerId) return;
  drag.moved ||= Math.abs(event.clientY - drag.y) > 4;
  if (drag.moved) scrollFromRuler(fraction * scrollDistance);
});
rulerRail.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || drag) return;
  drag = { pointerId: event.pointerId, y: event.clientY, moved: false };
  rulerRail.setPointerCapture(event.pointerId);
  ruler.dataset.dragging = "";
  previewRuler(event.clientY);
  scheduleRuler();
});
function endRulerDrag(event) {
  if (!drag || drag.pointerId !== event.pointerId) return;
  const moved = drag.moved;
  drag = null;
  delete ruler.dataset.dragging;
  if (event.type === "pointerup") scrollFromRuler(previewRuler(event.clientY) * scrollDistance, !moved);
  if (event.type !== "pointerup" || !rulerRail.matches(":hover")) {
    delete ruler.dataset.preview;
    showRulerMap(false);
  }
  scheduleRuler();
}
rulerRail.addEventListener("pointerup", endRulerDrag);
rulerRail.addEventListener("pointercancel", endRulerDrag);
rulerRail.addEventListener("lostpointercapture", endRulerDrag);
rulerRail.addEventListener("keydown", (event) => {
  const top = scroller.scrollTop;
  const moves = {
    ArrowUp: top - 40,
    ArrowDown: top + 40,
    PageUp: top - viewportHeight * .9,
    PageDown: top + viewportHeight * .9,
    Home: 0,
    End: scrollDistance,
  };
  if (!Object.hasOwn(moves, event.key)) return;
  event.preventDefault();
  scrollFromRuler(moves[event.key], true);
});

rulerLinks.forEach((link, index) => {
  link.addEventListener("click", (event) => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, "", link.hash);
    rulerSections[index].focus({ preventScroll: true });
    scrollFromRuler(chapterStarts[index], true);
  });
});
window.addEventListener("scroll", scheduleRuler, { passive: true });
window.addEventListener("resize", measureRuler);
reducedMotion.addEventListener("change", scheduleRuler);
const rulerResize = new ResizeObserver(measureRuler);
rulerResize.observe(document.querySelector("#portfolio"));
rulerSections.forEach((section) => rulerResize.observe(section));
measureRuler();
ruler.dataset.ready = "";
ruler.dataset.intro = "";
setTimeout(() => { delete ruler.dataset.intro; }, 1100);


