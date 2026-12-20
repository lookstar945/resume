// Route every display request through the same pair of Cloudflare endpoints.
const routes = window.MediaRoutes;
const mediaWarning = document.getElementById("media-unavailable");
const firstImage = document.querySelector(".is-main img");
if (firstImage) {
  const showWarning = () => {
    if (!document.querySelector(".is-current .is-main img")?.naturalWidth) mediaWarning.hidden = false;
  };
  const timer = setTimeout(showWarning, 18000);
  firstImage.addEventListener("error", showWarning);
  document.addEventListener("load", event => {
    if (event.target.matches?.(".is-main img")) {
      clearTimeout(timer);
      mediaWarning.hidden = true;
    }
  }, true);
  routes.image(firstImage, firstImage.src);
  mediaWarning.querySelector("button").addEventListener("click", () => location.reload());
  mediaWarning.querySelector("a").addEventListener("click", () => { mediaWarning.hidden = true; });
}
for (const img of document.querySelectorAll("img[data-media]")) routes.image(img, img.dataset.media);

const download = document.querySelector(".resume-download");
routes.ready.then(() => { download.href = routes.url(download.href); });
download.addEventListener("click", async event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (download.hasAttribute("aria-busy")) return;
  download.setAttribute("aria-busy","true");
  download.firstChild.textContent = "下载中…";
  try {
    const pdf = await routes.blob(download.href, "application/pdf");
    const link = document.createElement("a");
    link.download = download.download;
    link.href = URL.createObjectURL(pdf);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    download.firstChild.textContent = "下载简历";
  } catch {
    download.firstChild.textContent = "重新下载";
  } finally { download.removeAttribute("aria-busy"); }
});

// Load CSS artwork and posters on demand. A late response must never replace
// the cover of a more recently selected film.
const artwork = new WeakMap();
function art(element, property, file) {
  const img = new Image();
  const entries = artwork.get(element) || {};
  artwork.set(element, entries);
  entries[property] = img;
  if (property === "poster" || property === "--signature") img.crossOrigin = "anonymous";
  if (property === "poster") element.removeAttribute("poster");
  img.onload = () => {
    if (entries[property] !== img) return;
    if (property === "poster") element.poster = img.src;
    else element.style.setProperty(property, 'url("' + img.src + '")');
    delete entries[property];
  };
  routes.image(img, file);
}

// Keep native video range streaming, including scrubbing and fullscreen.
// Retry a stalled rendition before reducing quality. Never retry after close.
function watchdog(video, {active, wanted, reload, failed}) {
  const host = video.closest(".tree-player");
  let timer, notice, position = 0, attempts = 0, start = 0, exhausted = false;
  let pending = false;
  function clear() {
    clearTimeout(timer);
    clearTimeout(notice);
    host?.removeAttribute("data-buffering");
  }
  function recover() {
    clear();
    if (exhausted || !active() || !video.hasAttribute("src") || video.ended) return;
    if (video.readyState && !video.error && !pending) position = video.currentTime;
    const resume = wanted();
    if (attempts < 2) {
      const next = routes.retry(video.src, attempts === 1);
      attempts++;
      reload(position, resume, next);
    } else if (video.src.includes("-hq.mp4")) {
      reload(position, resume, null);
    } else {
      exhausted = true;
      video.pause();
      failed();
    }
  }
  function arm() {
    clear();
    if (exhausted || !active() || !video.hasAttribute("src") || video.ended ||
        (video.paused && video.readyState && !video.seeking)) return;
    const last = video.currentTime;
    notice = setTimeout(() => {
      if (video.readyState < 3) host?.setAttribute("data-buffering", "正在缓冲…");
    }, 1500);
    timer = setTimeout(() => {
      if (document.hidden || (video.paused && video.readyState && !video.seeking)) return clear();
      if (video.currentTime !== last && !video.seeking) return arm();
      recover();
    }, attempts ? 16000 : 10000);
  }
  video.addEventListener("timeupdate", () => {
    if (video.error || !video.readyState || pending) return;
    position = video.currentTime;
    if (attempts && position > start + 4) attempts = 0;
  });
  video.addEventListener("seeking", () => {
    if (video.readyState && !pending) position = video.currentTime;
  });
  video.addEventListener("loadedmetadata", () => {
    pending = false;
    if (position > 0) video.currentTime = Math.min(position, video.duration);
  });
  video.addEventListener("playing", () => {
    if (attempts) routes.recovered(video.src);
    clear();
  });
  video.addEventListener("error", () => { if (video.error) recover(); });
  for (const name of ["loadstart","play","waiting","seeking","stalled"]) video.addEventListener(name, arm);
  for (const name of ["emptied","ended","pause","canplay"]) video.addEventListener(name, clear);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && video.readyState < 3) arm();
  });
  return (file, at, retryUrl) => {
    clear();
    if (!retryUrl) attempts = 0;
    exhausted = false;
    pending = true;
    position = start = at;
    video.src = retryUrl || routes.url(file);
  };
}
window.portfolioMedia = {watchdog, art};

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
  routes.image(img, work.thumb);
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

function createFrame(index, main, hidden) {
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
  if (!hidden) routes.image(img, main ? work.preview : work.thumb);
  img.width = Number(work.width);
  img.height = Number(work.height);
  img.alt = work.description;
  img.draggable = false;
  frame.append(img);
  return frame;
}

function renderPanel(panel, index, initialFrame) {
  const cards = orbitSlots.map((slot) => {
    const frame = slot === 0 && initialFrame ? initialFrame : createFrame(wrap(index + slot), slot === 0, Math.abs(slot) > 2);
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
  art(element, "--gallery-wash", works[index].preview.replace("-small.jpg", "-wash.jpg"));
}

// Give the first paint and the visible preview priority over the full-resolution decode.
const refining = new WeakSet();
function refineMainImage() {
  if (!stageVisible || transition || document.hidden || viewer.open || overview.open) return;
  const image = currentPanel.querySelector(".is-main img");
  if (refining.has(image)) return;
  const { file: source, width, height } = works[current];
  const pixels = Math.max(image.offsetWidth / width, image.offsetHeight / height) * Math.max(width, height);
  if (navigator.connection?.saveData || image.src === routes.url(source) ||
      pixels * window.devicePixelRatio <= 1920) return;
  refining.add(image);
  const upgrade = async () => {
    try {
      if (!stageVisible || transition || document.hidden || viewer.open || overview.open || !currentPanel.contains(image)) return;
      const original = new Image();
      original.crossOrigin = "anonymous";
      original.fetchPriority = "low";
      routes.image(original, source);
      await original.decode();
      if (stageVisible && currentPanel.contains(image)) image.src = original.src;
    } catch { /* Keep the preview if the full image is unavailable. */ }
    finally { refining.delete(image); }
  };
  image.decode().then(() => {
    if ("requestIdleCallback" in window) requestIdleCallback(upgrade, { timeout: 900 });
    else setTimeout(upgrade, 120);
  }).catch(() => refining.delete(image));
}

function prepareTransition(index, direction) {
  for (const card of currentPanel.querySelectorAll(".orbit-card img:not([src])")) {
    routes.image(card, works[card.parentElement.dataset.frame].thumb);
  }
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
  if (stageVisible) refineMainImage();
  updateAutoplay();
}, { threshold: .4 }).observe(stage);
for (const dialog of [viewer, overview]) dialog.addEventListener("close", refineMainImage);
document.addEventListener("visibilitychange", refineMainImage);
document.addEventListener("visibilitychange", updateAutoplay);
reducedMotion.addEventListener("change", (event) => {
  if (event.matches) autoplay = false;
  if (event.matches && !gesture?.dragging) finishTransition();
  updateAutoplay();
});
setWash(currentWash, current);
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
  labModule ??= import("./app.js?v=jiying1").catch((error) => {
    labModule = undefined;
    labSection.querySelector(".tree-status").textContent = "建木暂时无法加载，请在果实图鉴中重试。";
    console.warn("建木脚本加载失败", error);
    return null;
  });
  return labModule;
}
const labObserver = new IntersectionObserver(([entry]) => {
  if (entry.intersectionRatio < .06) return;
  labObserver.disconnect();
  loadLab();
}, { threshold: .06 });
labObserver.observe(labSection);
for (const link of document.querySelectorAll('a[href="#lab"]')) {
  link.addEventListener("click", loadLab);
}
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

function loadDetail(file, signal) {
  return routes.blob(file, "image/jpeg", {signal, progress: percent => { nativeButton.textContent = percent + "%"; }});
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
  routes.image(viewerImage, work.preview);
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
  thumbnail: button.querySelector("img").dataset.src,
  src: "https://lookstar945-media.pages.dev/view/cinema-" + button.dataset.film + ".mp4?v=hd3",
  poster: "https://lookstar945-media.pages.dev/view/cinema-" + button.dataset.film + ".jpg?v=posters3",
  duration: button.querySelector("small").textContent,
}));
let currentFilm = 0;
let cinemaVisible = false;
let cinemaWanted = !reducedMotion.matches;
let soundWanted = true;
let playAttempt = 0;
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
  art(deck, "--record-art", films[index].thumbnail);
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
function setFilmSource(at, play, retryUrl) {
  const src = films[currentFilm].src;
  const high = highQuality && !filmQuality.hidden;
  filmQuality.textContent = high ? "原画" : "流畅";
  filmQuality.title = high ? "切换至流畅播放" : "切换至原始码率";
  filmQuality.setAttribute("aria-label", "当前" + filmQuality.textContent + "，" + filmQuality.title);
  ++cinemaRevision;
  pendingPosition = at;
  player.preload = "metadata";
  filmSource(high ? src.replace(".mp4", "-hq.mp4") : src, at, retryUrl);
  if (play) playFilm();
}
filmQuality.addEventListener("click", () => {
  highQuality = !highQuality;
  setFilmSource(player.readyState ? player.currentTime : pendingPosition, !player.paused);
});
const filmSource = watchdog(player, {
  active: () => cinemaVisible || document.fullscreenElement === projector,
  wanted: () => cinemaWanted && !document.hidden,
  reload(at, play, address) {
    if (!address) highQuality = false;
    setFilmSource(at, play, address);
  },
  failed() {
    revealFilm();
    cinemaStatus.textContent = "影片暂时无法播放，可以选择另一部。";
  }
});
function loadFilm(index) {
  const film = films[index];
  const focused = reel.contains(document.activeElement);
  currentFilm = index;
  cinemaRevision++;
  cinemaStatus.textContent = "";
  shutterAnimation?.cancel();
  projector.toggleAttribute("data-changing", !reducedMotion.matches);
  art(player, "poster", film.poster);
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
  filmQuality.hidden = !highQualityFilms.has(screeningButtons[index].dataset.film);
  setFilmSource(0, false);
}

async function playFilm() {
  if (!player.hasAttribute("src") || player.error) loadFilm(currentFilm);
  const revision = cinemaRevision;
  const attempt = ++playAttempt;
  cinemaStatus.textContent = "";
  player.muted = !soundWanted;
  try {
    await player.play();
  } catch (error) {
    if (revision !== cinemaRevision || attempt !== playAttempt || error.name === "AbortError") return;
    // A scroll alone may not grant permission for audible autoplay.
    if (error.name === "NotAllowedError" && !player.muted && cinemaWanted && !document.hidden) {
      player.muted = true;
      try {
        await player.play();
        return;
      } catch (retryError) {
        if (revision !== cinemaRevision || attempt !== playAttempt || retryError.name === "AbortError") return;
        error = retryError;
      }
    }
    revealFilm();
    if (error.name === "NotAllowedError") cinemaStatus.textContent = "点击播放键开始放映。";
  }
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
    playAttempt++;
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
  sound.toggleAttribute("data-blocked", player.muted && soundWanted);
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
    warmCinema();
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
function warmCinema() {
  posterObserver.disconnect();
  for (const button of screeningButtons) {
    const img = button.querySelector("img");
    if (!img.hasAttribute("src")) routes.image(img, img.dataset.src);
  }
  updateReelLabel(currentFilm);
  if (!player.poster) art(player, "poster", films[currentFilm].poster);
}

[playButton, playOverlay, player].forEach((element) => element.addEventListener("click", toggleFilm));
sound.addEventListener("click", () => {
  soundWanted = player.muted;
  player.muted = !soundWanted;
  if (soundWanted && cinemaWanted && player.paused) playFilm();
});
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

cinema.addEventListener("pointermove", (event) => {
  if (!pointerMotion.matches || event.pointerType !== "mouse" || event.buttons || document.fullscreenElement) return;
  const rect = cinema.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width - .5;
  const y = (event.clientY - rect.top) / rect.height - .5;
  cinema.style.setProperty("--cinema-look-x", x * 48 + "px");
  cinema.style.setProperty("--cinema-look-y", y * 26 + "px");
  cinema.style.setProperty("--cinema-tilt-x", -y * 4 + "deg");
  cinema.style.setProperty("--cinema-tilt-y", x * 6 + "deg");
});
function centerScreen() {
  for (const property of ["--cinema-look-x", "--cinema-look-y", "--cinema-tilt-x", "--cinema-tilt-y"]) {
    cinema.style.removeProperty(property);
  }
}
cinema.addEventListener("pointerleave", centerScreen);
pointerMotion.addEventListener("change", centerScreen);
document.addEventListener("fullscreenchange", centerScreen);
// A smooth jump from the gallery to Jianmu crosses the cinema briefly.
// Reserve bandwidth for the destination unless the visitor stops here.
let cinemaStart, cinemaWarm;
new IntersectionObserver(([entry]) => {
  clearTimeout(cinemaStart);
  cinemaVisible = entry.intersectionRatio >= .42;
  if (cinemaVisible && !player.hasAttribute("src")) cinemaStart = setTimeout(syncCinema, 320);
  else syncCinema();
}, { threshold: .42 }).observe(player.parentElement);
const posterObserver = new IntersectionObserver(([entry]) => {
  clearTimeout(cinemaWarm);
  if (entry.intersectionRatio >= .01) cinemaWarm = setTimeout(warmCinema, 300);
}, { threshold: .01 });
posterObserver.observe(cinema);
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
for (const title of [...aboutProjects.querySelectorAll("h3 > span:first-child"), ...projectTitles]) {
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
// Cut the live type into radial pieces so the pieces use the same font as the label.
const burstRim = [[0,0],[31,0],[57,0],[100,0],[100,38],[100,69],[100,100],
  [66,100],[40,100],[0,100],[0,64],[0,36]];
function burstType(letter, delay = 0) {
  if (reducedMotion.matches || letter.hasAttribute("data-burst")) return;
  const large = letter.parentElement === aboutTitle;
  const duration = large ? 980 : 530;
  const layer = document.createElement("span");
  layer.className = "type-fragments";
  layer.setAttribute("aria-hidden", "true");
  const options = { duration, delay, easing: "linear" };
  const seed = letter.dataset.glyph.codePointAt(0);
  const rayCount = large ? 22 : 10;
  for (let k = 0; k < rayCount; k++) {
    const ray = document.createElement("i");
    const angle = (k + .17 * Math.sin(seed + k)) * 360 / rayCount;
    const reach = (large ? 1 : .74) * (1.26 + .55 * Math.sin(k * 27 + seed));
    const rotate = "rotate(" + angle + "deg) ";
    ray.style.color = large ? ["#ffe9a7", "#ffa348", "#fff6db"][k % 3] : "#b34b24";
    layer.append(ray);
    ray.animate([
      { opacity: 0, transform: rotate + "translateX(.12em) scaleX(0)", offset: .08 },
      { opacity: 1, transform: rotate + "translateX(.46em) scaleX(1.5)", offset: .21, easing: "ease-out" },
      { opacity: .9, transform: rotate + "translateX(" + reach + "em) scaleX(.35)", offset: .45 },
      { opacity: 0, transform: rotate + "translateX(" + (reach + .2) + "em) scaleX(0)", offset: .65 },
      { opacity: 0 }
    ], { ...options, fill: "both" });
  }
  if (large) burstRim.forEach(([x, y], k) => {
    const [nx, ny] = burstRim[(k + 1) % burstRim.length];
    const part = document.createElement("i");
    part.dataset.chip = letter.dataset.glyph;
    part.style.clipPath = "polygon(47% 52%," + x + "% " + y + "%," + nx + "% " + ny + "%)";
    layer.append(part);
    const angle = Math.atan2(y + ny - 104, x + nx - 94);
    const force = .56 + .24 * Math.sin(k * 17 + seed);
    const dx = Math.cos(angle) * force + (letter === aboutTitle.firstElementChild ? .16 : 0);
    const dy = Math.sin(angle) * force * .56;
    const turn = 42 * Math.sin(seed + k * 19);
    part.animate([
      { opacity: 0, transform: "scale(.87)", offset: .06 },
      { opacity: 1, transform: "scale(.94)", offset: .105, easing: "cubic-bezier(.09,.72,.2,1)" },
      { opacity: 1, color: k % 3 ? "#fff2ce" : "#ffbb65",
        transform: "translate(" + dx + "em," + dy + "em) rotate(" + turn + "deg) scale(1.07)",
        offset: .31 + k * .005, easing: "cubic-bezier(.68,0,.8,.32)" },
      { opacity: 1, transform: "scale(1.07)", offset: .62 },
      { opacity: 0, transform: "scale(1.12)", offset: .68 },
      { opacity: 0 }
    ], { ...options, fill: "both" });
  });
  letter.append(layer);
  letter.dataset.burst = "";
  const pulse = letter.animate(large ? [
    { transform: "none" },
    { transform: "scale(1.09,.75)", offset: .075 },
    { color: "transparent", textShadow: "none", webkitTextStroke: "1px #ffd097a8", transform: "scale(.96)", offset: .11 },
    { color: "transparent", textShadow: "none", webkitTextStroke: "1px #ffd0978c", transform: "scale(1.07)", offset: .59 },
    { transform: "scale(1.19,.91)", offset: .65 },
    { transform: "scale(.95,1.14)", offset: .76 },
    { transform: "scale(1.04,.97)", offset: .87 },
    { transform: "none" }
  ] : [
    { transform: "none" }, { transform: "scale(1.2,.68)", offset: .11 },
    { transform: "translateY(-.24em) rotate(-10deg) scale(1.3)", color: "#b23d1b", offset: .34 },
    { transform: "translateY(.07em) scale(.94)", offset: .7 }, { transform: "none" }
  ], options);
  pulse.onfinish = pulse.oncancel = () => {
    layer.remove();
    delete letter.dataset.burst;
  };
}
function burstHeadline() {
  [...aboutTitle.children].forEach((letter, i) => burstType(letter, i * 80));
}
for (const letter of about.querySelectorAll("[data-glyph]")) {
  letter.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") burstType(letter);
  });
  if (!aboutTitle.contains(letter)) letter.addEventListener("pointerup", event => {
    if (event.pointerType === "touch") burstType(letter);
  });
}
aboutTitle.addEventListener("click", burstHeadline);
const aboutReveal = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.target === aboutMasthead && entry.intersectionRatio >= .75 && !entry.target.hasAttribute("data-fired")) {
      entry.target.dataset.fired = "";
      burstHeadline();
    }
    if (!entry.isIntersecting) delete entry.target.dataset.fired;
    if (entry.intersectionRatio >= .38) entry.target.setAttribute("data-visible", "");
    else if (!entry.isIntersecting) entry.target.removeAttribute("data-visible");
  }
}, { threshold: [0, .38, .75] });
aboutReveal.observe(aboutMasthead);
projectTitles.forEach((title) => aboutReveal.observe(title.closest("li")));

// A short tap gives touch readers the same feedback without capturing their scroll.
function trackType(area, follow) {
  let timeout;
  function rest() {
    clearTimeout(timeout);
    delete area.dataset.reading;
  }
  function move(event) {
    if (reducedMotion.matches || !event.isPrimary) return;
    const box = area.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    area.style.setProperty("--read-x", x + "px");
    area.style.setProperty("--read-y", y + "px");
    follow?.(event, box);
    area.dataset.reading = "";
  }
  area.addEventListener("pointermove", event => {
    if (event.pointerType !== "touch" && !event.buttons) move(event);
  });
  area.addEventListener("pointerleave", event => {
    if (event.pointerType !== "touch") rest();
  });
  area.addEventListener("pointerup", event => {
    if (event.pointerType !== "touch" || event.target.closest("button")) return;
    clearTimeout(timeout);
    move(event);
    timeout = setTimeout(rest, 1250);
  });
  area.addEventListener("pointercancel", rest);
  reducedMotion.addEventListener("change", rest);
}

const headlineLetters = [...aboutTitle.children];
trackType(aboutMasthead, (event, box) => {
  const title = aboutTitle.getBoundingClientRect();
  const x = (event.clientX - title.left) / title.width * headlineLetters.length;
  const y = (event.clientY - title.top) / title.height - .5;
  aboutMasthead.style.setProperty("--pan", ((event.clientX - box.left) / box.width - .5) * 32 + "px");
  headlineLetters.forEach((letter, i) => {
    const dx = x - (i + .5);
    const lift = Math.exp(-.92 * dx * dx - .8 * y * y);
    letter.style.setProperty("--lift", lift);
    letter.style.setProperty("--bend", Math.tanh(dx) * (.15 + lift));
  });
});
aboutProjects.querySelectorAll("h3, li").forEach(area => trackType(area));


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
  badge.setAttribute("aria-label", (flipped ? "AIGC，视觉设计、动态影像和 vibe coding" : "陆思达的工牌") + "，点击翻面，拖动或用方向键摇摆");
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

art(document.documentElement, "--signature", "https://lookstar945-media.pages.dev/view/signature-pattern.png");
const letterbox = document.querySelector(".letterbox");
const contactObserver = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  art(entry.target, "--letterbox", "https://lookstar945-media.pages.dev/view/letterbox.jpg");
  entry.target.dataset.ready = "";
  contactObserver.disconnect();
}, { rootMargin: "240px 0px" });
contactObserver.observe(letterbox.closest(".contact-scene"));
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
function createTick(_, index) {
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
}
let rulerTicks;

let chapterStarts = [];
const dockTolerance = 3;
let railWidth = 0;
let chapterSize = 0;
const chapterLetters = rulerLinks.map(link => {
  const name = link.textContent;
  link.setAttribute("aria-label", name);
  const letters = Array.from(name, glyph => {
    const letter = document.createElement("span");
    letter.textContent = glyph;
    letter.setAttribute("aria-hidden", "true");
    return letter;
  });
  link.replaceChildren(...letters);
  // Use proportional spacing for Latin labels, including the word break.
  let width = 0;
  const glyphs = letters.reverse().map(letter => {
    const char = letter.textContent;
    const advance = /[a-z ]/.test(char) ? (/[i l]/.test(char) ? .33 : .64) : 1;
    const center = width + advance / 2;
    width += advance;
    return { letter, center };
  });
  return { glyphs, width };
});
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

// Each title travels between two horizontal lists. The last glyph rounds each bend first.
function renderChapters(scrolled) {
  const height = viewportHeight - headerOffset;
  const labelSize = Math.min(16, chapterSize * .64);
  const gap = labelSize + 6;
  const still = reducedMotion.matches;
  const arrivals = chapterStarts.map((start, i) => {
    if (i <= currentChapter) return 1;
    if (still) return 0;
    const end = Math.min(start, scrollDistance);
    const span = Math.min(height, end - chapterStarts[i - 1]);
    return clampRuler(1 - (end - scrolled) / Math.max(span, 1));
  });
  rulerLinks.forEach((link, index) => {
    const chapter = chapterLetters[index];
    const progress = arrivals[index];
    const retire = clampRuler(((arrivals[index + 1] || 0) - .73) / .25);
    if (chapter.progress === progress && chapter.retire === retire && chapter.map === mapAmount) return;
    Object.assign(chapter, { progress, retire, map: mapAmount });
    const small = Math.min(labelSize, 80 / chapter.width);
    const top = 26 + index * gap + (1 - retire) * 23;
    const bottom = height - 34 - (rulerLinks.length - 1 - index) * gap;
    const targetSize = mixRuler(Math.min(chapterSize, 112 / chapter.width), small, retire);
    const mapY = trackTop - headerOffset + clampRuler((chapterStarts[index] + headerOffset) / scrollHeight) * trackHeight;
    const distance = progress * height;
    const bend = Math.min(90, height * .15);
    const stagger = Math.min(23, height * .035);
    const exitAt = height - bend - stagger * (chapter.width - 1) - 21;
    const points = chapter.glyphs.map(({letter, center}) => {
      const order = Math.max(0, center - .5);
      const rise = clampRuler((distance - order * stagger) / bend);
      const land = clampRuler((distance - exitAt - order * stagger) / bend);
      const axis = railWidth * .3;
      const midY = mixRuler(bottom - 50, top - 12, progress) + order * (small + 1);
      let x = mixRuler(-center * small, axis, rise);
      let y = mixRuler(bottom, midY, rise ** 1.4);
      x = mixRuler(x, -center * targetSize, 1 - (1 - land) ** 2);
      y = mixRuler(y, top, land ** 2.5);
      const angle = -90 * rise * (1 - land) * (1 - mapAmount);
      const size = mixRuler(mixRuler(small, targetSize, land), small, mapAmount);
      const brightness = mixRuler(.57, 1, land * (1 - retire));
      return { letter, angle, size, alpha: mixRuler(brightness, .88, mapAmount),
        x: mixRuler(x, -center * small, mapAmount), y: mixRuler(y, mapY, mapAmount) };
    });
    // Keep a single, focusable hit area around the actual moving characters.
    const right = Math.max(...points.map(p => p.x + p.size / 2));
    const left = Math.min(...points.map(p => p.x - p.size / 2));
    const upper = Math.min(...points.map(p => p.y - p.size / 2)) - 3;
    const lower = Math.max(...points.map(p => p.y + p.size / 2)) + 3;
    link.style.width = (right - left) + "px";
    link.toggleAttribute("data-docked", progress === 1);
    link.style.height = (lower - upper) + "px";
    link.style.transform = "translate3d(" + right + "px," + upper + "px,0)";
    for (const p of points) {
      p.letter.style.transform = "translate3d(" + (p.x - right) + "px," + (p.y - upper) +
        "px,0) rotate(" + p.angle + "deg) scale(" + (p.size / chapterSize) + ")";
      p.letter.style.opacity = p.alpha;
    }
  });
}

function updateRuler(now) {
  rulerFrame = undefined;
  if (!chapterStarts.length) return;
  const scrolled = Math.max(0, scroller.scrollTop);
  const progress = scrollDistance ? clampRuler(scrolled / scrollDistance) : 0;
  const active = scrolled <= 1 ? 0 : progress >= .999 ? rulerSections.length - 1 :
    Math.max(0, chapterStarts.findLastIndex((start) => start <= scrolled + dockTolerance));
  if (active !== currentChapter) {
    for (const link of [...rulerLinks, ...headerLinks]) {
      if (link.hash === rulerLinks[active].hash) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
    currentChapter = active;
  }
  if (!nativeScrollProgress) scroller.style.setProperty("--page-progress", progress);
  if (!trackHeight) return;
  if (!rulerTicks) {
    rulerTicks = Array.from({ length: 101 }, createTick);
    ruler.querySelector(".ruler-ticks").replaceChildren(...rulerTicks);
    ruler.dataset.intro = "";
    setTimeout(() => { delete ruler.dataset.intro; }, 1100);
  }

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
    rulerReadout.textContent = String(percent).padStart(3, "0") + "%";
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
    if (y < -30 || y > trackHeight + 30) {
      if (!tick.hidden) tick.hidden = true;
      return;
    }
    if (tick.hidden) tick.hidden = false;
    tick.style.transform = "translateY(" + y + "px)";
    const nearNeedle = clampRuler(1 - Math.abs(y - needleY) / 104);
    tick.style.setProperty("--tick-stretch", 1 + .6 * nearNeedle * clampRuler(Math.abs(scrollVelocity) / 2));
  });
  renderChapters(scrolled);
  if (!ruler.hasAttribute("data-ready")) ruler.dataset.ready = "";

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
  railWidth = trackRect.width;
  if (trackHeight) chapterSize = parseFloat(getComputedStyle(rulerLinks[0]).fontSize);
  for (const chapter of chapterLetters) chapter.progress = null;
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

rulerRail.addEventListener("pointerenter", event => {
  if (event.pointerType === "mouse") showRulerMap(true);
});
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
    showRulerMap(false);
    rulerSections[index].focus({ preventScroll: true });
    scrollFromRuler(chapterStarts[index], true);
  });
});
window.addEventListener("scroll", scheduleRuler, { passive: true });
reducedMotion.addEventListener("change", measureRuler);
const rulerResize = new ResizeObserver(measureRuler);
rulerResize.observe(rulerTrack);
rulerResize.observe(document.documentElement);
rulerResize.observe(document.querySelector("#portfolio"));
rulerSections.forEach((section) => rulerResize.observe(section));


