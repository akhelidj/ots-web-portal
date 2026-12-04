import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

/** Fade the launch splash (index.html) out once the app is on screen, then drop it. */
function hideSplash(): void {
  const splash = document.getElementById('splash');
  if (!splash) return;
  splash.classList.add('splash-done');
  const remove = () => splash.remove();
  splash.addEventListener('transitionend', remove, { once: true });
  // reduced-motion has no transition, so a timer guarantees removal either way
  setTimeout(remove, 600);
}

bootstrapApplication(App, appConfig)
  .then(() => hideSplash())
  .catch((err) => {
    hideSplash();
    console.error(err);
  });
