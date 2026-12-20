import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { installMobileViewport } from './app/core/ui/mobile-viewport';

installMobileViewport();

/** The launch splash stays up at least this long (measured from page start), so it reads as
 *  a deliberate screen and not a flash. Keep in step with the bar animation in index.html. */
const SPLASH_MIN_MS = 2600;

/** Fade the launch splash (index.html) out, then drop it. */
function fadeOutSplash(): void {
  const splash = document.getElementById('splash');
  if (!splash) return;
  splash.classList.add('splash-done');
  const remove = () => splash.remove();
  splash.addEventListener('transitionend', remove, { once: true });
  // reduced-motion has no transition, so a timer guarantees removal either way
  setTimeout(remove, 600);
}

/** Once the app is on screen, hold the splash for whatever is left of its minimum time. */
function hideSplash(): void {
  const wait = Math.max(0, SPLASH_MIN_MS - performance.now());
  setTimeout(fadeOutSplash, wait);
}

bootstrapApplication(App, appConfig)
  .then(() => hideSplash())
  .catch((err) => {
    hideSplash();
    console.error(err);
  });
