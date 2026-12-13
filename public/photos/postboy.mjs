// Optional decoration. The uploader never waits for media and never sends it any guest information.
const movie = document.querySelector('.magic video');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let sending = false;

function update() {
  if (!sending || document.hidden || reduced.matches || navigator.connection?.saveData) {
    movie.pause();
    movie.hidden = true;
    return;
  }
  if (!movie.src) movie.src = movie.dataset.src;
  movie.hidden = false;
  movie.play().catch(() => { if (movie.paused) movie.hidden = true; });
}

movie.addEventListener('error', () => { movie.hidden = true; });
document.getElementById('transfer').addEventListener('motion', event => {
  if (sending === event.detail) return;
  sending = event.detail;
  update();
});
document.addEventListener('visibilitychange', update);
reduced.addEventListener('change', update);
