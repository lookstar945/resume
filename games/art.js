// The two games share the site's route decision, but not their save data.
// Keep completed sprites only for the lifetime of the current game iframe.
window.GameArt = (() => {
  const files = new Map(), queue = [];
  const session = new AbortController();
  let running = 0;
  function run() {
    if (running >= 3 || !queue.length || session.signal.aborted) return;
    const {file, resolve, reject} = queue.shift();
    running++;
    window.MediaRoutes.blob(file, "image/webp", {signal:session.signal})
      .then(data => resolve(URL.createObjectURL(data)), reject)
      .finally(() => { running--; run(); });
  }
  function load(file) {
    if (file.startsWith("blob:")) return Promise.resolve(file);
    const key = new URL(file).pathname;
    if (!files.has(key)) {
      const task = new Promise((resolve, reject) => {
        queue.push({file, resolve, reject});
        run();
      });
      files.set(key, task);
      task.catch(() => files.delete(key));
    }
    return files.get(key);
  }
  function image(img, file) {
    img.dataset.loading = "";
    load(file).then(url => {
      delete img.dataset.loading;
      img.src = url;
    }, () => {
      delete img.dataset.loading;
      img.dispatchEvent(new Event("error"));
    });
  }
  window.addEventListener("pagehide", e => {
    if (!e.persisted) session.abort();
  });
  return {load, image};
})();
