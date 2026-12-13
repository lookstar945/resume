// Both paths serve the same display copy. Never mirror artwork in site storage.
window.MediaRoutes = (() => {
  try {
    if (parent !== window && parent.MediaRoutes) return parent.MediaRoutes;
  } catch { /* Standalone game or unrelated parent. */ }

  const hosts = [
    "https://lookstar945-media.pages.dev",
    "https://lookstar-resume-media.resume-media.workers.dev"
  ];
  const key = "resume:media-route:v1";
  let primary = hosts[0], lastCheck = 0;
  const blockedUntil = new Map();
  const healthy = host => (blockedUntil.get(host) || 0) < Date.now();
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    const age = Date.now() - saved?.time;
    if (hosts.includes(saved?.host) && age >= 0 && age < 6 * 3600000) {
      primary = saved.host;
      lastCheck = saved.time;
    }
  } catch { /* Private browsing can disable storage. */ }

  function prefer(host) {
    if (!healthy(host)) return;
    primary = host;
    try { localStorage.setItem(key, JSON.stringify({host, time: Date.now()})); } catch {}
  }
  function url(file, host = primary) {
    const u = new URL(file, location.href);
    return hosts.includes(u.origin) && u.pathname.startsWith("/view/")
      ? host + u.pathname + u.search : u.href;
  }
  function retry(file, forceAlternate = false) {
    const u = new URL(file);
    if (!hosts.includes(u.origin)) return file;
    const other = hosts.find(host => host !== u.origin);
    blockedUntil.set(u.origin, Date.now() + 60000);
    if (healthy(other) || forceAlternate) {
      if (primary === u.origin && healthy(other)) primary = other;
      return url(file, other);
    }
    // A transient interruption on the only reachable route.
    u.searchParams.set("retry", String(Date.now()));
    return u.href;
  }
  function recovered(file) {
    const host = new URL(file).origin;
    if (!hosts.includes(host)) return;
    blockedUntil.delete(host);
    prefer(host);
  }

  // A HEAD checks real media access without downloading two copies of any artwork.
  async function probe(host) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(host + "/view/lab-prompt.jpg", {
        method:"HEAD", cache:"no-store", credentials:"omit", signal:controller.signal
      });
      if (!res.ok || res.headers.get("content-type") !== "image/jpeg" ||
          !(Number(res.headers.get("content-length")) > 0)) throw Error("Unavailable");
      return host;
    } catch (error) {
      blockedUntil.set(host, Date.now() + 60000);
      throw error;
    } finally { clearTimeout(timer); }
  }
  const ready = Date.now() - lastCheck < 600000
    ? Promise.resolve(primary)
    : Promise.any(hosts.map(probe)).then(host => { prefer(host); return primary; }, () => null);

  const pending = new WeakMap();
  const lazy = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting) continue;
      lazy.unobserve(target);
      pending.get(target)?.start();
    }
  }, {rootMargin:"500px"});

  function image(img, file) {
    pending.get(img)?.cancel();
    let attempt = 0, timer, address;
    function cancel() {
      clearTimeout(timer);
      lazy.unobserve(img);
      img.removeEventListener("load", loaded);
      img.removeEventListener("error", failed, true);
      pending.delete(img);
    }
    function loaded() {
      if (attempt && img.src === address) recovered(address);
      cancel();
    }
    function failed(event) {
      if (img.src !== address || attempt >= 1) return cancel();
      event?.stopImmediatePropagation();
      clearTimeout(timer);
      attempt++;
      address = retry(address);
      img.src = address;
    }
    function start() {
      address = url(file);
      img.addEventListener("load", loaded);
      img.addEventListener("error", failed, true);
      if (img.src !== address) img.src = address;
      else if (img.complete) return img.naturalWidth ? loaded() : failed();
      // Don't interrupt a slow download when the other path is already known down.
      const canSwitch = () => pending.get(img)?.start === start && !attempt &&
        !img.complete && img.src === address && hosts.some(h => h !== new URL(address).origin && healthy(h));
      ready.then(winner => {
        if (winner && winner !== new URL(address).origin && !healthy(new URL(address).origin) && canSwitch()) failed();
      });
      timer = setTimeout(() => { if (canSwitch()) failed(); }, 9500);
    }
    pending.set(img, {start, cancel});
    if (img.loading === "lazy") lazy.observe(img);
    else start();
  }

  // Abort on inactivity, not the total duration of a large download. Keep
  // partial data only when the next response identifies the same byte stream.
  async function blob(file, type, {signal, progress} = {}) {
    let address = url(file), received = 0, etag;
    const chunks = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) throw signal.reason;
      signal?.addEventListener("abort", abort, {once:true});
      let timer, res;
      function tick() {
        clearTimeout(timer);
        timer = setTimeout(abort, attempt ? 18000 : 9500);
      }
      try {
        tick();
        const headers = received && etag ? {Range:"bytes=" + received + "-", "If-Range":etag} : {};
        res = await fetch(address, {headers, signal:controller.signal, credentials:"omit"});
        if (!res.ok || res.headers.get("Content-Type")?.split(";")[0] !== type) throw Error("Bad media response " + res.status);
        let total;
        if (res.status === 206) {
          const range = res.headers.get("Content-Range")?.match(/^bytes (\d+)-\d+\/(\d+)$/);
          if (!range || Number(range[1]) !== received || etag !== res.headers.get("ETag")) throw Error("Unexpected media range");
          total = Number(range[2]);
        } else {
          received = chunks.length = 0;
          etag = res.headers.get("ETag");
          total = Number(res.headers.get("Content-Length"));
        }
        const reader = res.body.getReader();
        while (true) {
          tick();
          const {done, value} = await reader.read();
          if (done) break;
          received += value.byteLength;
          chunks.push(value);
          if (total) progress?.(Math.min(99, Math.floor(received * 100 / total)));
        }
        if (!received || (total && total !== received)) throw Error("Incomplete media");
        if (attempt) recovered(address);
        return new Blob(chunks, {type});
      } catch (error) {
        abort();
        if (signal?.aborted || attempt === 2 || (res?.status >= 400 && res.status < 500)) throw error;
        address = retry(address, attempt === 1);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      }
    }
  }
  return {url, retry, recovered, image, blob, ready};
})();
